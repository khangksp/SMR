from datetime import datetime, timezone

from . import db
from ..helpers.DateTimeHelper import to_iso_utc


class Notification(db.Model):
    __tablename__ = "notification"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False)
    meeting_id = db.Column(db.Integer, db.ForeignKey("meeting.id", ondelete="CASCADE"), nullable=True)
    loai = db.Column(db.String(30), nullable=False)
    noi_dung = db.Column(db.String(1000), nullable=False)
    is_read = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    # Chỗ cần mở khi bấm vào thông báo — CÙNG dữ liệu với push FCM gửi kèm, vd
    # {"type": "TASK_ASSIGNED", "task_id": 26, "meeting_id": 81} hay {"type": "LAY_Y_KIEN", "poll_id": 3}.
    # NULL = chỉ cần meeting_id (mở trang cuộc họp) hoặc không gắn chỗ nào. Thêm bằng
    # scripts/migrate_notification_data.py.
    du_lieu = db.Column(db.JSON(none_as_null=True), nullable=True)

    def to_dict(self):
        return {
            "id": self.id,
            "user_id": self.user_id,
            "meeting_id": self.meeting_id,
            "loai": self.loai,
            "noi_dung": self.noi_dung,
            "du_lieu": self.du_lieu,
            "is_read": self.is_read,
            "created_at": to_iso_utc(self.created_at),
        }
