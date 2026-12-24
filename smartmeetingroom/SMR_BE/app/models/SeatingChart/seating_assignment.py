from .. import db


class SeatingAssignment(db.Model):
    __tablename__ = "seating_assignment"
    __table_args__ = (
        db.UniqueConstraint("seating_chart_id", "user_id", name="uq_seating_assignment_chart_user"),
        db.UniqueConstraint("seating_chart_id", "vi_tri", name="uq_seating_assignment_chart_seat"),
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    seating_chart_id = db.Column(
        db.Integer, db.ForeignKey("seating_chart.id", ondelete="CASCADE"), nullable=False
    )
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False)
    vi_tri = db.Column(db.String(20), nullable=False)
    # Hệ thống tự xếp khi điểm danh (khác với Thư ký gán tay hoặc người dự tự chọn).
    tu_dong = db.Column(db.Boolean, nullable=False, default=False)

    seating_chart = db.relationship("SeatingChart", back_populates="assignments")
    user = db.relationship("User")

    def to_dict(self):
        return {
            "id": self.id,
            "seating_chart_id": self.seating_chart_id,
            "user_id": self.user_id,
            "vi_tri": self.vi_tri,
            "tu_dong": bool(self.tu_dong),
            "user": self.user.to_public_dict() if self.user else None,
        }
