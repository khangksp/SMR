from datetime import datetime, timezone

from . import db
from .enums import TrangThaiYeuCauHoTro
from ..helpers.DateTimeHelper import to_iso_utc


class SupportRequest(db.Model):
    __tablename__ = "support_request"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    meeting_id = db.Column(db.Integer, db.ForeignKey("meeting.id", ondelete="CASCADE"), nullable=False)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False)
    noi_dung = db.Column(db.Text, nullable=False)
    dia_diem = db.Column(db.String(255), nullable=True)
    trang_thai = db.Column(db.String(30), nullable=False, default=TrangThaiYeuCauHoTro.CHO_XU_LY)
    resolved_by = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    resolved_note = db.Column(db.Text, nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    resolved_at = db.Column(db.DateTime, nullable=True)

    user = db.relationship("User", foreign_keys=[user_id])
    resolver = db.relationship("User", foreign_keys=[resolved_by])

    def to_dict(self):
        return {
            "id": self.id,
            "meeting_id": self.meeting_id,
            "user_id": self.user_id,
            "noi_dung": self.noi_dung,
            "dia_diem": self.dia_diem,
            "trang_thai": self.trang_thai,
            "resolved_by": self.resolved_by,
            "resolved_note": self.resolved_note,
            "created_at": to_iso_utc(self.created_at),
            "resolved_at": to_iso_utc(self.resolved_at),
            "user": self.user.to_public_dict() if self.user else None,
            "resolver": self.resolver.to_dict() if self.resolver else None,
        }
