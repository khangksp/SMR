from datetime import datetime, timezone

from . import db
from ..helpers.DateTimeHelper import to_iso_utc


class DeviceToken(db.Model):
    """Token push (FCM) của từng thiết bị mobile — 1 user có thể có nhiều thiết bị. Token trùng thì
    upsert (đổi chủ nếu thiết bị đăng nhập tài khoản khác). Gỡ khi logout hoặc khi FCM báo token
    không còn hợp lệ (helpers/FCMHelper.py)."""

    __tablename__ = "device_token"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True)
    token = db.Column(db.String(512), unique=True, nullable=False)
    platform = db.Column(db.String(10), nullable=False)  # android | ios
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    last_seen_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))

    def to_dict(self):
        return {
            "id": self.id,
            "token": self.token,
            "platform": self.platform,
            "created_at": to_iso_utc(self.created_at),
            "last_seen_at": to_iso_utc(self.last_seen_at),
        }
