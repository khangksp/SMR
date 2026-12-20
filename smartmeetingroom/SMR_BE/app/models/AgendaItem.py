from . import db


class AgendaItem(db.Model):
    __tablename__ = "agenda_item"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    meeting_id = db.Column(db.Integer, db.ForeignKey("meeting.id", ondelete="CASCADE"), nullable=False)
    thu_tu = db.Column(db.Integer, nullable=False, default=0)
    tieu_de = db.Column(db.String(500), nullable=False)
    mo_ta = db.Column(db.Text, nullable=True)
    thoi_luong_phut = db.Column(db.Integer, nullable=True)
    # Người trình bày PHẢI là 1 người tham dự của CHÍNH cuộc họp này — validate ở
    # services/agendaItem.py, không phải bất kỳ user nào trong hệ thống.
    nguoi_trinh_bay_user_id = db.Column(
        db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True
    )
    file_path = db.Column(db.String(500), nullable=True)

    meeting = db.relationship("Meeting", back_populates="agenda_items")
    nguoi_trinh_bay = db.relationship("User", foreign_keys=[nguoi_trinh_bay_user_id])

    def to_dict(self):
        return {
            "id": self.id,
            "meeting_id": self.meeting_id,
            "thu_tu": self.thu_tu,
            "tieu_de": self.tieu_de,
            "mo_ta": self.mo_ta,
            "thoi_luong_phut": self.thoi_luong_phut,
            "nguoi_trinh_bay_user_id": self.nguoi_trinh_bay_user_id,
            "nguoi_trinh_bay": self.nguoi_trinh_bay.to_dict() if self.nguoi_trinh_bay else None,
            "file_path": self.file_path,
        }
