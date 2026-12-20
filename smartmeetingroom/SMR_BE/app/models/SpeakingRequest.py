from datetime import datetime, timezone

from . import db
from .enums import TrangThaiPhatBieu
from ..helpers.DateTimeHelper import to_iso_utc


class SpeakingRequest(db.Model):
    __tablename__ = "speaking_request"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    meeting_id = db.Column(db.Integer, db.ForeignKey("meeting.id", ondelete="CASCADE"), nullable=False)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False)
    trang_thai = db.Column(db.String(30), nullable=False, default=TrangThaiPhatBieu.DANG_CHO)
    thu_tu = db.Column(db.Integer, nullable=True)
    requested_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    decided_by = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    decided_at = db.Column(db.DateTime, nullable=True)
    # Số thứ tự DUYỆT trong cuộc họp (1, 2, 3...) — người được duyệt trước nói trước. Không dựa vào
    # decided_at vì DATETIME chỉ lưu tới giây: duyệt hai người trong cùng một giây là không phân biệt được.
    luot_duyet = db.Column(db.Integer, nullable=True)

    user = db.relationship("User", foreign_keys=[user_id])

    def to_dict(self):
        return {
            "id": self.id,
            "meeting_id": self.meeting_id,
            "user_id": self.user_id,
            "trang_thai": self.trang_thai,
            "thu_tu": self.thu_tu,
            "requested_at": to_iso_utc(self.requested_at),
            "decided_by": self.decided_by,
            "decided_at": to_iso_utc(self.decided_at),
            "user": self.user.to_public_dict() if self.user else None,
        }
