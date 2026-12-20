from datetime import datetime, timezone

from . import db
from ..helpers.DateTimeHelper import to_iso_utc


class MeetingDeadlineLog(db.Model):
    """Lịch sử GIA HẠN hạn nộp / hạn duyệt tài liệu của một cuộc họp. Chỉ Chủ trì gia hạn được và
    bắt buộc ghi lý do — bảng này để Thư ký/CBHD xem lại ai đã nới hạn, lúc nào, vì sao."""

    __tablename__ = "meeting_deadline_log"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    meeting_id = db.Column(db.Integer, db.ForeignKey("meeting.id", ondelete="CASCADE"), nullable=False)
    han_nop_cu = db.Column(db.DateTime, nullable=True)
    han_nop_moi = db.Column(db.DateTime, nullable=True)
    han_duyet_cu = db.Column(db.DateTime, nullable=True)
    han_duyet_moi = db.Column(db.DateTime, nullable=True)
    ly_do = db.Column(db.Text, nullable=False)
    changed_by = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))

    user = db.relationship("User")

    def to_dict(self):
        return {
            "id": self.id,
            "meeting_id": self.meeting_id,
            "han_nop_cu": to_iso_utc(self.han_nop_cu),
            "han_nop_moi": to_iso_utc(self.han_nop_moi),
            "han_duyet_cu": to_iso_utc(self.han_duyet_cu),
            "han_duyet_moi": to_iso_utc(self.han_duyet_moi),
            "ly_do": self.ly_do,
            "changed_by": self.changed_by,
            "nguoi_gia_han": self.user.ho_va_ten if self.user else None,
            "created_at": to_iso_utc(self.created_at),
        }
