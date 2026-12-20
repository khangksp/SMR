from datetime import datetime, timezone

from . import db
from ..helpers.DateTimeHelper import to_iso_utc


class MicState(db.Model):
    __tablename__ = "mic_state"
    __table_args__ = (
        db.UniqueConstraint("meeting_id", "user_id", name="uq_mic_state_meeting_user"),
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    meeting_id = db.Column(db.Integer, db.ForeignKey("meeting.id", ondelete="CASCADE"), nullable=False)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False)
    is_muted = db.Column(db.Boolean, nullable=False, default=True)
    updated_at = db.Column(
        db.DateTime,
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )
    updated_by = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True)

    def to_dict(self):
        return {
            "id": self.id,
            "meeting_id": self.meeting_id,
            "user_id": self.user_id,
            "is_muted": self.is_muted,
            "updated_at": to_iso_utc(self.updated_at),
            "updated_by": self.updated_by,
        }
