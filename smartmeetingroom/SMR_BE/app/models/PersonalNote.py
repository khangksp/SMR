from datetime import datetime, timezone

from . import db
from ..helpers.DateTimeHelper import to_iso_utc


class PersonalNote(db.Model):
    __tablename__ = "personal_note"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    meeting_id = db.Column(db.Integer, db.ForeignKey("meeting.id", ondelete="CASCADE"), nullable=False)
    document_id = db.Column(db.Integer, db.ForeignKey("document.id", ondelete="CASCADE"), nullable=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False)
    noi_dung = db.Column(db.Text, nullable=False)
    # Vị trí ghim ghi chú lên trang tài liệu (PDF) — null nghĩa là ghi chú chung, không neo vị trí.
    # pos_x/pos_y/width/height tính tương đối theo kích thước trang (0..1) để không phụ thuộc
    # zoom/độ phân giải. width/height null (hoặc 0) nghĩa là ghim 1 điểm; có giá trị nghĩa là tô
    # vàng 1 vùng chữ nhật (pos_x/pos_y là góc trên-trái) rồi mới ghi chú, giống bôi đen trong Word.
    page_number = db.Column(db.Integer, nullable=True)
    pos_x = db.Column(db.Float, nullable=True)
    pos_y = db.Column(db.Float, nullable=True)
    width = db.Column(db.Float, nullable=True)
    height = db.Column(db.Float, nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = db.Column(
        db.DateTime,
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    def to_dict(self):
        return {
            "id": self.id,
            "meeting_id": self.meeting_id,
            "document_id": self.document_id,
            "user_id": self.user_id,
            "noi_dung": self.noi_dung,
            "page_number": self.page_number,
            "pos_x": self.pos_x,
            "pos_y": self.pos_y,
            "width": self.width,
            "height": self.height,
            "created_at": to_iso_utc(self.created_at),
            "updated_at": to_iso_utc(self.updated_at),
        }
