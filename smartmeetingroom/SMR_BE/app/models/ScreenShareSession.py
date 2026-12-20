from datetime import datetime, timezone

from . import db
from .enums import TrangThaiPhien
from ..helpers.DateTimeHelper import to_iso_utc


class ScreenShareSession(db.Model):
    __tablename__ = "screen_share_session"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    meeting_id = db.Column(db.Integer, db.ForeignKey("meeting.id", ondelete="CASCADE"), nullable=False)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False)
    trang_thai = db.Column(db.String(20), nullable=False, default=TrangThaiPhien.ACTIVE)
    started_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    ended_at = db.Column(db.DateTime, nullable=True)

    def to_dict(self):
        return {
            "id": self.id,
            "meeting_id": self.meeting_id,
            "user_id": self.user_id,
            "trang_thai": self.trang_thai,
            "started_at": to_iso_utc(self.started_at),
            "ended_at": to_iso_utc(self.ended_at),
        }
