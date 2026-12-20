from datetime import datetime, timezone

from .. import db
from ..enums import TrangThaiLayYKien
from ...helpers.DateTimeHelper import to_iso_utc


class OpinionPoll(db.Model):
    """Phiếu lấy ý kiến / biểu quyết NGOÀI cuộc họp.

    Khác hai thứ đã có, đừng lẫn:
    - `VotingSession` (models/Voting/): biểu quyết TRONG phiên họp — đếm ngược vài chục giây, ai
      đang dự họp thì được bầu, đóng là xong.
    - `Opinion` (models/Opinion.py): ý kiến thảo luận gõ vào lúc họp, không có đáp án để chọn.

    Phiếu này sống độc lập với cuộc họp: có hạn chót tính bằng ngày, danh sách người được hỏi phải
    chỉ định rõ (cá nhân hoặc cả đơn vị). Giao diện chạm đáp án là gửi luôn, chạm lại là rút phiếu
    (API lưu nháp vẫn còn nhưng giao diện không dùng nữa).
    """

    __tablename__ = "opinion_poll"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    tieu_de = db.Column(db.String(500), nullable=False)
    noi_dung = db.Column(db.Text, nullable=True)
    cac_lua_chon = db.Column(db.JSON, nullable=False)
    # Cho chọn nhiều đáp án cùng lúc.
    cho_chon_nhieu = db.Column(db.Boolean, nullable=False, default=False)
    # Cho người được hỏi THÊM LỰA CHỌN mới (kiểu bình chọn Zalo): lựa chọn thêm vào nằm chung danh sách,
    # ai cũng chọn được và tính phần trăm như đáp án gốc. (Tên cột giữ từ thời còn là ô "ý kiến khác".)
    cho_y_kien_khac = db.Column(db.Boolean, nullable=False, default=True)
    # Các lựa chọn do người được hỏi thêm vào: [{"lua_chon", "user_id", "ho_va_ten"}] — để biết ai thêm
    # (người thêm / người tạo được gỡ khi chưa ai khác chọn). Đáp án gốc của người tạo không nằm ở đây.
    lua_chon_them = db.Column(db.JSON, nullable=True)
    # Biểu quyết MẬT = ẩn danh: ai cũng xem được số phiếu, nhưng KHÔNG AI (kể cả người tạo) xem được ai
    # đã chọn đáp án nào. Phiếu thường thì bấm vào đáp án là thấy danh sách người đã chọn.
    bi_mat = db.Column(db.Boolean, nullable=False, default=False)
    han_chot = db.Column(db.DateTime, nullable=True)
    trang_thai = db.Column(db.String(30), nullable=False, default=TrangThaiLayYKien.DANG_MO)
    created_by = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    closed_at = db.Column(db.DateTime, nullable=True)

    creator = db.relationship("User", foreign_keys=[created_by])
    targets = db.relationship(
        "OpinionPollTarget", back_populates="poll", cascade="all, delete-orphan"
    )
    votes = db.relationship("OpinionPollVote", back_populates="poll", cascade="all, delete-orphan")

    def to_dict(self):
        return {
            "id": self.id,
            "tieu_de": self.tieu_de,
            "noi_dung": self.noi_dung,
            "cac_lua_chon": self.cac_lua_chon,
            "cho_chon_nhieu": self.cho_chon_nhieu,
            "cho_y_kien_khac": self.cho_y_kien_khac,
            "lua_chon_them": self.lua_chon_them or [],
            "bi_mat": self.bi_mat,
            "han_chot": to_iso_utc(self.han_chot),
            "trang_thai": self.trang_thai,
            "created_by": self.created_by,
            "creator": (
                {"id": self.creator.id, "ho_va_ten": self.creator.ho_va_ten} if self.creator else None
            ),
            "created_at": to_iso_utc(self.created_at),
            "closed_at": to_iso_utc(self.closed_at),
        }
