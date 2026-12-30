"""Mã hoá Web Push đúng chuẩn (RFC 8291) và chữ ký VAPID đúng (RFC 8292) — helpers/WebPushHelper.py."""

import json

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature

from app.helpers import WebPushHelper as W


def test_rfc8291_example():
    d = W.b64u_decode
    as_priv = ec.derive_private_key(int.from_bytes(d("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"), "big"), ec.SECP256R1())
    ua_pub = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
    out = W.encrypt(b"When I grow up, I want to be a watermelon", ua_pub, "BTBZMqHH6r4Tts7J_aSIgg",
                    _salt=d("DGv6ra1nlYgDCS1FRnbzlw"), _server_key=as_priv)
    assert W.b64u(out) == (
        "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3j"
        "l7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
    )


def test_vapid_signature_verifies():
    key = W.load_private_key(W.generate_vapid_private_pem())
    header = W.vapid_authorization("https://fcm.googleapis.com/fcm/send/abc", key, "https://smr.example.com")
    token = header.split("t=")[1].split(",")[0]
    h, b, s = token.split(".")
    raw = W.b64u_decode(s)
    pub = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), W.b64u_decode(header.split("k=")[1]))
    pub.verify(encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big")),
               f"{h}.{b}".encode(), ec.ECDSA(hashes.SHA256()))
    assert json.loads(W.b64u_decode(b))["aud"] == "https://fcm.googleapis.com"


def test_only_browser_push_services_are_allowed():
    assert W.endpoint_allowed("https://wns2-par02p.notify.windows.com/w/?token=x")
    assert W.endpoint_allowed("https://updates.push.services.mozilla.com/wpush/v2/x")
    for bad in ("http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.com/x", "https://a@fcm.googleapis.com/x",
                "https://fcm.googleapis.com:8443/x", "https://10.0.0.1/x"):
        assert not W.endpoint_allowed(bad)
