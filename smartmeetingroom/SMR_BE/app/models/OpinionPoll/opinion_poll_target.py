from .. import db


class OpinionPollTarget(db.Model):
    """Ai dính tới một phiếu lấy ý kiến, và dính với tư cách gì.

    Mỗi dòng trỏ tới MỘT trong hai: `user_id` (một người cụ thể) hoặc `don_vi_id` (cả đơn vị — khi
    đó người trả lời thay là trưởng đơn vị, xem `DonVi.truong_don_vi_user_id`). Service đảm bảo
    đúng một trong hai có giá trị; DB không ràng buộc được vì MySQL không có CHECK trước 8.0.16.
    """

    __tablename__ = "opinion_poll_target"
    __table_args__ = (
        db.Index("ix_opinion_poll_target_poll", "poll_id"),
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    poll_id = db.Column(
        db.Integer, db.ForeignKey("opinion_poll.id", ondelete="CASCADE"), nullable=False
    )
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="CASCADE"), nullable=True)
    don_vi_id = db.Column(db.Integer, db.ForeignKey("don_vi.id", ondelete="CASCADE"), nullable=True)
    # NGUOI_CHO_Y_KIEN = được bầu; NGUOI_THEO_DOI = chỉ xem nội dung + kết quả (kể cả phiếu mật).
    vai_tro = db.Column(db.String(30), nullable=False)

    poll = db.relationship("OpinionPoll", back_populates="targets")
    user = db.relationship("User")
    don_vi = db.relationship("DonVi")

    def to_dict(self):
        return {
            "id": self.id,
            "poll_id": self.poll_id,
            "user_id": self.user_id,
            "don_vi_id": self.don_vi_id,
            "vai_tro": self.vai_tro,
            "user": (
                {"id": self.user.id, "ho_va_ten": self.user.ho_va_ten, "email": self.user.email}
                if self.user
                else None
            ),
            "don_vi": self.don_vi.to_dict() if self.don_vi else None,
        }
