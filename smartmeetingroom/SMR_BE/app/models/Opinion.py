from datetime import datetime, timezone

from . import db
from ..helpers.DateTimeHelper import to_iso_utc


class Opinion(db.Model):
    __tablename__ = "opinion"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    meeting_id = db.Column(db.Integer, db.ForeignKey("meeting.id", ondelete="CASCADE"), nullable=False)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False)
    document_id = db.Column(db.Integer, db.ForeignKey("document.id", ondelete="SET NULL"), nullable=True)
    noi_dung = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))

    user = db.relationship("User", foreign_keys=[user_id])

    def to_dict(self):
        return {
            "id": self.id,
            "meeting_id": self.meeting_id,
            "user_id": self.user_id,
            "document_id": self.document_id,
            "noi_dung": self.noi_dung,
            "created_at": to_iso_utc(self.created_at),
            "user": self.user.to_public_dict() if self.user else None,
        }
