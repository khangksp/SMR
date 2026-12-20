"""Gửi push notification tới app mobile qua Firebase Cloud Messaging.

Cấu hình: FIREBASE_CREDENTIALS_FILE (đường dẫn file service account JSON tải từ Firebase Console
→ Project settings → Service accounts). Thiếu file → mọi lời gọi send_* chỉ ghi log rồi bỏ qua, hệ
thống vẫn chạy bình thường (dev không cần Firebase).

Không import model/service ở đây (helper thuần) — danh sách token và việc dọn token hỏng do
services/push.py đảm nhận.
"""

import os
import threading

from app.helpers.logger import setup_logger
from config import Config

logger = setup_logger()

_lock = threading.Lock()
_app = None
_unavailable_reason = None


def _get_app():
    """Khởi tạo firebase_admin 1 lần (lazy) — trả None nếu chưa cấu hình / không import được."""
    global _app, _unavailable_reason
    if _app is not None or _unavailable_reason is not None:
        return _app
    with _lock:
        if _app is not None or _unavailable_reason is not None:
            return _app
        path = Config.FIREBASE_CREDENTIALS_FILE
        if not path:
            _unavailable_reason = "FIREBASE_CREDENTIALS_FILE chưa cấu hình"
        elif not os.path.isfile(path):
            _unavailable_reason = f"Không tìm thấy file credentials: {path}"
        else:
            try:
                import firebase_admin
                from firebase_admin import credentials

                _app = firebase_admin.initialize_app(credentials.Certificate(path))
            except Exception as e:  # pragma: no cover - phụ thuộc môi trường
                _unavailable_reason = f"Khởi tạo firebase_admin thất bại: {e}"
        if _unavailable_reason:
            logger.warning(f"Push notification TẮT — {_unavailable_reason}.")
    return _app


def is_available():
    return _get_app() is not None


def send_to_tokens(tokens, title, body, data=None):
    """Gửi 1 thông báo tới danh sách token. Trả về danh sách token KHÔNG CÒN HỢP LỆ (đã gỡ app,
    token hết hạn...) để caller xoá khỏi DB. Không raise — lỗi chỉ ghi log."""
    tokens = [t for t in tokens if t]
    if not tokens or not is_available():
        return []

    from firebase_admin import messaging

    invalid = []
    # FCM giới hạn 500 token / multicast
    for i in range(0, len(tokens), 500):
        chunk = tokens[i : i + 500]
        try:
            message = messaging.MulticastMessage(
                tokens=chunk,
                notification=messaging.Notification(title=title, body=body),
                data={k: str(v) for k, v in (data or {}).items()},
                android=messaging.AndroidConfig(priority="high"),
                apns=messaging.APNSConfig(payload=messaging.APNSPayload(aps=messaging.Aps(sound="default"))),
            )
            response = messaging.send_each_for_multicast(message)
        except Exception as e:
            logger.error(f"Gửi push thất bại ({len(chunk)} token): {e}")
            continue
        logger.info(f"Push '{title}': {response.success_count}/{len(chunk)} thiết bị nhận.")
        for token, result in zip(chunk, response.responses):
            if result.success:
                continue
            exc = result.exception
            name = type(exc).__name__ if exc else ""
            if name in ("UnregisteredError", "SenderIdMismatchError") or "registration-token-not-registered" in str(exc):
                invalid.append(token)
            else:
                logger.warning(f"Push tới token {token[:12]}... lỗi: {exc}")
    return invalid
