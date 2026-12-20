from datetime import datetime, timezone

from . import db


class RevokedToken(db.Model):
    """Blocklist JWT theo `jti` — dùng để thu hồi refresh token (logout, hoặc sau khi đã xoay vòng
    cấp refresh token mới) và access token lúc logout. Lưu DB thay vì Redis để không thêm phụ thuộc
    hạ tầng cho auth (Redis hiện chỉ phục vụ Socket.IO); bảng nhỏ vì dòng hết hạn được dọn định kỳ
    (xem services/auth.py::purge_expired_revoked_tokens)."""

    __tablename__ = "revoked_token"

    jti = db.Column(db.String(64), primary_key=True)
    # "access" | "refresh" — chỉ để thống kê/debug
    token_type = db.Column(db.String(10), nullable=False)
    user_id = db.Column(db.Integer, nullable=False, index=True)
    # Thời điểm token tự hết hạn — sau mốc này có thể xoá dòng khỏi blocklist
    expires_at = db.Column(db.DateTime, nullable=False, index=True)
    revoked_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
