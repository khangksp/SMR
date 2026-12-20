"""Ghi chú trên biên bản đang soạn, như ghi chú (comment) của Word: Chủ trì đọc biên bản, gắn ghi chú vào
đúng đoạn cần sửa; Thư ký sửa xong thì đánh dấu đã xử lý. Ghi chú KHÔNG nằm trong nội dung biên bản và
không có trong bản xuất Word/PDF. Xem services/minutesComment.py.
"""

from datetime import datetime, timezone

from . import db
from ..helpers.DateTimeHelper import to_iso_utc


class MinutesComment(db.Model):
    __tablename__ = "minutes_comment"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    meeting_id = db.Column(db.Integer, db.ForeignKey("meeting.id", ondelete="CASCADE"), nullable=False, index=True)
    block_id = db.Column(db.String(40), nullable=False)  # đoạn trong MeetingMinutes.blocks
    trich_dan = db.Column(db.String(500), nullable=True)  # chữ đang bôi đen khi ghi chú
    noi_dung = db.Column(db.Text, nullable=False)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    parent_id = db.Column(db.Integer, db.ForeignKey("minutes_comment.id", ondelete="CASCADE"), nullable=True, index=True)
    da_xu_ly = db.Column(db.Boolean, nullable=False, default=False)
    xu_ly_boi = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = db.Column(db.DateTime, nullable=True)

    user = db.relationship("User", foreign_keys=[user_id], lazy="joined")
    replies = db.relationship("MinutesComment", cascade="all, delete-orphan", lazy="selectin", order_by="MinutesComment.id")

    def to_dict(self):
        return {
            "id": self.id,
            "block_id": self.block_id,
            "trich_dan": self.trich_dan,
            "noi_dung": self.noi_dung,
            "user_id": self.user_id,
            "ho_va_ten": self.user.ho_va_ten if self.user else None,
            "da_xu_ly": bool(self.da_xu_ly),
            "created_at": to_iso_utc(self.created_at),
            "updated_at": to_iso_utc(self.updated_at),
            "tra_loi": [r.to_dict() for r in self.replies],
        }
