from datetime import datetime, timezone

from .. import db
from ..enums import TrangThaiPhieuYKien
from ...helpers.DateTimeHelper import to_iso_utc


class OpinionPollVote(db.Model):
    """Một phiếu trả lời của một người cho một nội dung lấy ý kiến.

    MỖI NGƯỜI MỘT PHIẾU, kể cả khi họ là trưởng của nhiều đơn vị cùng được hỏi: cho ý kiến
    một lần thì áp cho tất cả các đơn vị đó. Khi thống kê theo đơn vị
    thì nhân phiếu ấy ra cho từng đơn vị họ đại diện, chứ không bắt họ bầu nhiều lần.

    `trang_thai` NHAP = đang lưu nháp, sửa thoải mái; DA_GUI = đã chốt, tính vào kết quả.
    """

    __tablename__ = "opinion_poll_vote"
    __table_args__ = (
        db.UniqueConstraint("poll_id", "user_id", name="uq_opinion_poll_vote_poll_user"),
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    poll_id = db.Column(
        db.Integer, db.ForeignKey("opinion_poll.id", ondelete="CASCADE"), nullable=False
    )
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False)
    # Luôn là list, kể cả phiếu chỉ cho chọn 1 đáp án — đỡ phải xử lý hai kiểu dữ liệu khi thống kê.
    lua_chon = db.Column(db.JSON, nullable=False, default=list)
    y_kien_khac = db.Column(db.Text, nullable=True)
    trang_thai = db.Column(db.String(20), nullable=False, default=TrangThaiPhieuYKien.NHAP)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    submitted_at = db.Column(db.DateTime, nullable=True)

    poll = db.relationship("OpinionPoll", back_populates="votes")
    user = db.relationship("User")

    def to_dict(self):
        return {
            "id": self.id,
            "poll_id": self.poll_id,
            "user_id": self.user_id,
            "lua_chon": self.lua_chon or [],
            "y_kien_khac": self.y_kien_khac,
            "trang_thai": self.trang_thai,
            "created_at": to_iso_utc(self.created_at),
            "submitted_at": to_iso_utc(self.submitted_at),
            "user": (
                {
                    "id": self.user.id,
                    "ho_va_ten": self.user.ho_va_ten,
                    "don_vi_id": self.user.don_vi_id,
                }
                if self.user
                else None
            ),
        }
