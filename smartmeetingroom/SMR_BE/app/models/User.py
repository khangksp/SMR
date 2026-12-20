from datetime import datetime, timezone

from . import db
from ..helpers.DateTimeHelper import to_iso_utc


class User(db.Model):
    __tablename__ = "user"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    email = db.Column(db.String(255), unique=True, nullable=False, index=True)
    ho_va_ten = db.Column(db.String(255), nullable=False)
    so_dien_thoai = db.Column(db.String(20), nullable=True)
    # Trỏ vào danh mục DonVi (xem models/DonVi.py) thay vì chuỗi tự do — tránh trùng lặp/sai chính
    # tả (vd "Phòng tổng hợp" vs "P. Tổng Hợp"). NULL = chưa gán đơn vị.
    don_vi_id = db.Column(db.Integer, db.ForeignKey("don_vi.id", ondelete="SET NULL"), nullable=True)
    is_active = db.Column(db.Boolean, nullable=False, default=True)
    # True nếu email KHÔNG thuộc Config.GOOGLE_ALLOWED_DOMAINS lúc đăng nhập (xem
    # services/auth.py::login_with_google) — tài khoản "khách": đăng nhập được nhưng chỉ tham dự
    # cuộc họp khi được mời (không tự tạo cuộc họp, không được gán vai trò CHU_TRI/THU_KY/
    # DON_VI_THAM_VAN/HO_TRO_DIEU_HANH — xem services/meeting.py::_ensure_role và
    # services/meetingParticipant.py::add_participant).
    is_guest = db.Column(db.Boolean, nullable=False, default=False)
    # Quản trị viên gán trên trang Quản trị. Ngoài ra còn người khai báo trong ROOM_ADMIN_EMAILS,
    # luôn dùng services/user.py::is_room_admin để kiểm tra, đừng đọc thẳng cột này.
    is_admin = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))

    # Phải nói rõ khoá: DonVi cũng trỏ ngược về user (truong_don_vi_user_id) nên hai bảng có
    # hai đường khoá ngoại, SQLAlchemy không tự đoán được dùng đường nào.
    don_vi = db.relationship("DonVi", foreign_keys=[don_vi_id])

    def to_public_dict(self):
        """Bản rút gọn cho danh sách tìm người (chọn thành viên, chủ trì...). KHÔNG có số điện thoại,
        ngày tạo, trạng thái khoá — người khác không cần biết những thứ đó."""
        return {
            "id": self.id,
            "email": self.email,
            "ho_va_ten": self.ho_va_ten,
            "don_vi_id": self.don_vi_id,
            "don_vi": self.don_vi.to_dict() if self.don_vi else None,
            "is_guest": self.is_guest,
        }

    def to_dict(self):
        from app.services.room import can_manage_rooms  # import muộn: tránh vòng model → service
        from app.services.user import is_room_admin

        return {
            "id": self.id,
            "email": self.email,
            "ho_va_ten": self.ho_va_ten,
            "so_dien_thoai": self.so_dien_thoai,
            "can_manage_rooms": can_manage_rooms(self.id),
            "is_admin": is_room_admin(self.id),
            "don_vi_id": self.don_vi_id,
            "don_vi": self.don_vi.to_dict() if self.don_vi else None,
            "is_active": self.is_active,
            "is_guest": self.is_guest,
            "created_at": to_iso_utc(self.created_at),
        }
