"""Gửi Web Push (thông báo đẩy của trình duyệt: Chrome, Edge, Firefox trên máy tính và Android) — chuẩn RFC 8030,
mã hoá nội dung theo RFC 8291 (aes128gcm), tự xưng danh máy chủ bằng VAPID (RFC 8292).

Không cần Firebase hay tài khoản dịch vụ nào: trình duyệt tự chọn dịch vụ đẩy của hãng (Google, Microsoft, Mozilla,
Apple) và đưa cho mình một địa chỉ `endpoint` + 2 khoá. Mình mã hoá nội dung bằng khoá đó rồi POST tới endpoint.

Helper thuần: chỉ dùng `cryptography` (có sẵn qua firebase-admin / pyjwt[crypto]) và `requests`, không đụng Flask
hay CSDL — danh sách thiết bị và việc dọn thiết bị hỏng do services/securityPush.py lo.
"""

import base64
import json
import os
import struct
import time
from urllib.parse import urlsplit

from cryptography.hazmat.primitives import hashes, hmac, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

# Chỉ gửi tới dịch vụ đẩy của các hãng trình duyệt — địa chỉ endpoint do trình duyệt đưa, không để ai mượn máy chủ
# gọi tới địa chỉ tuỳ ý (SSRF).
ALLOWED_HOST_SUFFIXES = (
    "fcm.googleapis.com",  # Chrome, Edge trên Android, Opera, Brave…
    "push.services.mozilla.com",  # Firefox
    "notify.windows.com",  # Edge trên Windows (WNS)
    "push.apple.com",  # Safari (macOS, iPhone khi thêm vào màn hình chính)
)

RECORD_SIZE = 4096
MAX_PAYLOAD = 3000  # dịch vụ đẩy nhận tối đa ~4 KB sau mã hoá


def b64u(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def b64u_decode(s: str) -> bytes:
    s = (s or "").strip()
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def endpoint_allowed(endpoint: str) -> bool:
    try:
        parts = urlsplit(endpoint or "")
    except ValueError:
        return False
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or not host or parts.username or parts.password or parts.port not in (None, 443):
        return False
    return any(host == s or host.endswith("." + s) for s in ALLOWED_HOST_SUFFIXES)


# ---------------------------------------------------------------- khoá VAPID


def generate_vapid_private_pem() -> str:
    key = ec.generate_private_key(ec.SECP256R1())
    return key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    ).decode("ascii")


def load_private_key(pem: str):
    key = serialization.load_pem_private_key(pem.encode("ascii"), password=None)
    if not isinstance(key, ec.EllipticCurvePrivateKey) or key.curve.name != "secp256r1":
        raise ValueError("Khoá VAPID phải là khoá EC P-256.")
    return key


def public_key_b64(private_key) -> str:
    """Khoá công khai dạng trình duyệt cần (applicationServerKey): 65 byte không nén, base64url."""
    raw = private_key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return b64u(raw)


def vapid_authorization(endpoint: str, private_key, subject: str, ttl=12 * 3600) -> str:
    """Header Authorization: vapid t=<JWT ES256>, k=<khoá công khai>."""
    parts = urlsplit(endpoint)
    header = b64u(json.dumps({"typ": "JWT", "alg": "ES256"}, separators=(",", ":")).encode())
    claims = {"aud": f"{parts.scheme}://{parts.netloc}", "exp": int(time.time()) + int(ttl), "sub": subject}
    body = b64u(json.dumps(claims, separators=(",", ":")).encode())
    signing_input = f"{header}.{body}".encode("ascii")
    r, s = decode_dss_signature(private_key.sign(signing_input, ec.ECDSA(hashes.SHA256())))
    sig = r.to_bytes(32, "big") + s.to_bytes(32, "big")
    return f"vapid t={header}.{body}.{b64u(sig)}, k={public_key_b64(private_key)}"


# ---------------------------------------------------------------- mã hoá nội dung (RFC 8291)


def _hmac(key: bytes, data: bytes) -> bytes:
    h = hmac.HMAC(key, hashes.SHA256())
    h.update(data)
    return h.finalize()


def _hkdf_one_block(salt: bytes, ikm: bytes, info: bytes, length: int) -> bytes:
    prk = _hmac(salt, ikm)
    return _hmac(prk, info + b"\x01")[:length]


def encrypt(payload: bytes, p256dh: str, auth: str, *, _salt=None, _server_key=None) -> bytes:
    """Mã hoá `payload` cho một thiết bị (khoá p256dh + auth của thiết bị đó). Trả về thân yêu cầu aes128gcm."""
    ua_public = b64u_decode(p256dh)
    auth_secret = b64u_decode(auth)
    if len(ua_public) != 65 or ua_public[0] != 4 or len(auth_secret) < 16:
        raise ValueError("Khoá của thiết bị không hợp lệ.")
    ua_key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_public)
    server_key = _server_key or ec.generate_private_key(ec.SECP256R1())
    as_public = server_key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    shared = server_key.exchange(ec.ECDH(), ua_key)
    ikm = _hkdf_one_block(auth_secret, shared, b"WebPush: info\x00" + ua_public + as_public, 32)
    salt = _salt or os.urandom(16)
    cek = _hkdf_one_block(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)
    nonce = _hkdf_one_block(salt, ikm, b"Content-Encoding: nonce\x00", 12)
    cipher = AESGCM(cek).encrypt(nonce, payload + b"\x02", None)  # 0x02: bản ghi cuối cùng
    return salt + struct.pack("!IB", RECORD_SIZE, len(as_public)) + as_public + cipher


def decrypt(body: bytes, ua_private_key, auth: str) -> bytes:
    """Giải mã phía thiết bị — chỉ dùng cho test (máy chủ không bao giờ cần)."""
    salt, rs, idlen = body[:16], *struct.unpack("!IB", body[16:21])
    as_public = body[21 : 21 + idlen]
    cipher = body[21 + idlen :]
    ua_public = ua_private_key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    as_key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), as_public)
    shared = ua_private_key.exchange(ec.ECDH(), as_key)
    ikm = _hkdf_one_block(b64u_decode(auth), shared, b"WebPush: info\x00" + ua_public + as_public, 32)
    cek = _hkdf_one_block(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)
    nonce = _hkdf_one_block(salt, ikm, b"Content-Encoding: nonce\x00", 12)
    plain = AESGCM(cek).decrypt(nonce, cipher, None)
    assert rs == RECORD_SIZE and plain.endswith(b"\x02")
    return plain[:-1]


# ---------------------------------------------------------------- gửi


def send(endpoint, p256dh, auth, payload: dict, private_key, subject, ttl=86400, urgency="high", topic=None,
         timeout=10, post=None):
    """Gửi một thông báo tới một thiết bị. Trả về "ok" | "gone" (thiết bị đã gỡ / hết hạn — nên xoá) | "error".
    Không raise. `post` để test thay requests.post."""
    if not endpoint_allowed(endpoint):
        return "gone"
    try:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")[:MAX_PAYLOAD]
        body = encrypt(data, p256dh, auth)
        headers = {
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            "TTL": str(int(ttl)),
            "Urgency": urgency,
            "Authorization": vapid_authorization(endpoint, private_key, subject),
        }
        if topic:  # cùng topic: dịch vụ đẩy chỉ giữ bản mới nhất nếu thiết bị đang tắt
            headers["Topic"] = topic[:32]
        if post is None:
            import requests

            post = requests.post
        resp = post(endpoint, data=body, headers=headers, timeout=timeout)
        code = getattr(resp, "status_code", 0)
    except ValueError:
        return "gone"  # khoá thiết bị hỏng → không bao giờ gửi được
    except Exception:
        return "error"
    if code in (200, 201, 202):
        return "ok"
    if code in (404, 410):
        return "gone"
    return "error"
