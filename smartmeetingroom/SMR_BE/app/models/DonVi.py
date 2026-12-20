from datetime import datetime, timezone

from . import db
from ..helpers.DateTimeHelper import to_iso_utc


class DonVi(db.Model):
    """Danh mục đơn vị/phòng ban — User.don_vi_id trỏ vào đây thay vì để user tự gõ tên đơn vị tự
    do, tránh trùng lặp/sai chính tả rải rác (vd "Phòng tổng hợp" vs "P. Tổng Hợp")."""

    __tablename__ = "don_vi"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    ten_don_vi = db.Column(db.String(255), nullable=False, unique=True)
    # Trưởng đơn vị — người NHẬN THAY cho cả đơn vị: trả lời phiếu lấy ý kiến gắn cho đơn vị, và
    # (sắp tới) nhận thư mời họp theo đơn vị rồi tự cử người đi. NULL = đơn vị chưa có trưởng, khi
    # đó phiếu gắn cho đơn vị này không ai trả lời được.
    # use_alter: user.don_vi_id đã trỏ sang đây rồi, thêm chiều ngược lại là thành vòng. Đánh dấu
    # để SQLAlchemy tạo bảng trước rồi mới gắn ràng buộc, thay vì bó tay không xếp được thứ tự.
    truong_don_vi_user_id = db.Column(
        db.Integer,
        db.ForeignKey("user.id", ondelete="SET NULL", use_alter=True, name="fk_don_vi_truong"),
        nullable=True,
    )
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))

    truong_don_vi = db.relationship("User", foreign_keys=[truong_don_vi_user_id])

    def to_dict(self):
        return {
            "id": self.id,
            "ten_don_vi": self.ten_don_vi,
            "truong_don_vi_user_id": self.truong_don_vi_user_id,
            "truong_don_vi": (
                {"id": self.truong_don_vi.id, "ho_va_ten": self.truong_don_vi.ho_va_ten}
                if self.truong_don_vi
                else None
            ),
            "created_at": to_iso_utc(self.created_at),
        }
