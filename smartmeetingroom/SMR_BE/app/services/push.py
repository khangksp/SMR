"""Đăng ký device token + gửi push tới người dùng (đọc token từ DB, dọn token hỏng).

Gửi push chạy ở background task (socketio.start_background_task) để không làm chậm request HTTP —
FCM có thể mất vài trăm ms tới vài giây. Vì thế mọi thao tác DB trong task đều mở app_context riêng.
"""

from datetime import datetime, timezone

from flask import current_app
from sqlalchemy.exc import IntegrityError

from app.extensions import socketio
from app.helpers import FCMHelper
from app.helpers.logger import setup_logger
from app.models import db
from app.models.DeviceToken import DeviceToken

logger = setup_logger()

PLATFORMS = ("android", "ios")


def register_device_token(user_id, data):
    """Upsert token cho user hiện tại. Token đã tồn tại (kể cả của user khác — thiết bị đổi tài
    khoản) thì chuyển sang user này và cập nhật last_seen_at."""
    token = (data.get("token") or "").strip()
    platform = (data.get("platform") or "").strip().lower()
    if not token:
        raise ValueError("token là bắt buộc.")
    if platform not in PLATFORMS:
        raise ValueError("platform phải là 'android' hoặc 'ios'.")

    def _upsert():
        device = DeviceToken.query.filter_by(token=token).first()
        now = datetime.now(timezone.utc)
        if device:
            device.user_id = user_id
            device.platform = platform
            device.last_seen_at = now
        else:
            device = DeviceToken(user_id=user_id, token=token, platform=platform, last_seen_at=now)
            db.session.add(device)
        db.session.commit()
        return device

    try:
        return _upsert()
    except IntegrityError:
        # App gửi 2 lần cùng lúc (mở app + đổi token): lần kia vừa chèn xong token này → cập nhật bản đó
        db.session.rollback()
        try:
            return _upsert()
        except Exception as e:
            db.session.rollback()
            raise Exception(f"Đã xảy ra lỗi khi đăng ký thiết bị: {str(e)}")
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi đăng ký thiết bị: {str(e)}")


def unregister_device_token(user_id, token):
    """Gỡ token (logout / gỡ app). Idempotent — token không tồn tại cũng coi như thành công."""
    token = (token or "").strip()
    if not token:
        raise ValueError("token là bắt buộc.")
    try:
        DeviceToken.query.filter_by(user_id=user_id, token=token).delete(synchronize_session=False)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi gỡ thiết bị: {str(e)}")


def list_device_tokens(user_id):
    return DeviceToken.query.filter_by(user_id=user_id).order_by(DeviceToken.last_seen_at.desc()).all()


def _send_sync(app, user_ids, title, body, data):
    try:
        _send(app, user_ids, title, body, data)
    except Exception:  # chạy nền: lỗi không tự hiện ra đâu cả, phải ghi log
        logger.exception(f"Lỗi gửi push '{title}' tới user {user_ids}")


def _send(app, user_ids, title, body, data):
    with app.app_context():
        tokens = [
            d.token for d in DeviceToken.query.filter(DeviceToken.user_id.in_(list(user_ids))).all()
        ]
        if not tokens:
            return
        invalid = FCMHelper.send_to_tokens(tokens, title, body, data)
        if invalid:
            try:
                DeviceToken.query.filter(DeviceToken.token.in_(invalid)).delete(synchronize_session=False)
                db.session.commit()
                logger.info(f"Đã gỡ {len(invalid)} device token không còn hợp lệ.")
            except Exception as e:
                db.session.rollback()
                logger.error(f"Không gỡ được device token hỏng: {e}")


def push_to_users(user_ids, title, body, data=None):
    """Gửi push tới mọi thiết bị của các user — chạy nền, không chặn request. Bỏ qua im lặng nếu
    Firebase chưa cấu hình hoặc user không có thiết bị nào. Gọi SAU KHI đã commit dữ liệu liên quan
    (Notification/SupportRequest...) để app mở lên là thấy dữ liệu tương ứng."""
    user_ids = list({int(u) for u in user_ids if u})
    if not user_ids or not FCMHelper.is_available():
        return
    app = current_app._get_current_object()
    socketio.start_background_task(_send_sync, app, user_ids, title, body, data or {})
