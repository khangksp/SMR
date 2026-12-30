from datetime import datetime, timezone

from . import db
from ..helpers.DateTimeHelper import to_iso_utc


class WebPushSubscription(db.Model):
    """Trình duyệt (máy tính / điện thoại) của quản trị viên đã bật "Thông báo đẩy" ở Quản trị → Bảo mật. Mỗi trình
    duyệt một dòng; endpoint trùng thì cập nhật (trình duyệt đổi khoá hoặc đổi tài khoản). Gỡ khi người dùng tắt,
    hoặc khi dịch vụ đẩy báo địa chỉ không còn dùng được (services/securityPush.py)."""

    __tablename__ = "web_push_subscription"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True)
    endpoint = db.Column(db.String(1024), nullable=False)
    # Băm SHA-256 của endpoint: cột duy nhất (MySQL không cho UNIQUE trên chuỗi 1024 ký tự utf8mb4)
    endpoint_hash = db.Column(db.String(64), unique=True, nullable=False)
    p256dh = db.Column(db.String(128), nullable=False)
    auth = db.Column(db.String(64), nullable=False)
    ten_thiet_bi = db.Column(db.String(120), nullable=True)  # vd "Edge · Windows", đoán từ User-Agent
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    last_seen_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    last_ok_at = db.Column(db.DateTime, nullable=True)  # lần cuối dịch vụ đẩy nhận thông báo

    def to_dict(self):
        return {
            "id": self.id,
            "ten_thiet_bi": self.ten_thiet_bi,
            "endpoint_tail": self.endpoint[-16:],
            "created_at": to_iso_utc(self.created_at),
            "last_seen_at": to_iso_utc(self.last_seen_at),
            "last_ok_at": to_iso_utc(self.last_ok_at) if self.last_ok_at else None,
        }
