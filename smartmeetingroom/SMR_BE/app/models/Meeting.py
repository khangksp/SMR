from datetime import datetime, timezone

from . import db
from .enums import LoaiCuocHop, TrangThaiCuocHop
from ..helpers.DateTimeHelper import to_iso_utc


class Meeting(db.Model):
    __tablename__ = "meeting"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    tieu_de = db.Column(db.String(500), nullable=False)
    thoi_gian_bat_dau = db.Column(db.DateTime, nullable=False)
    thoi_gian_ket_thuc = db.Column(db.DateTime, nullable=True)
    dia_diem = db.Column(db.String(255), nullable=True)
    # Liên kết tới phòng quản lý (app/models/Room.py) — TUỲ CHỌN, vì dia_diem vẫn cho phép nhập tự
    # do (địa điểm không phải phòng được quản lý trong hệ thống). Có room_id thì lúc tạo sơ đồ chỗ
    # ngồi cho cuộc họp sẽ tự nạp sẵn seat_layout của phòng (xem services/seatingChart.py).
    room_id = db.Column(db.Integer, db.ForeignKey("room.id", ondelete="SET NULL"), nullable=True)
    loai_cuoc_hop = db.Column(db.String(30), nullable=False, default=LoaiCuocHop.KHONG_BIEU_QUYET)
    # services/meeting.py:create_meeting() luôn set trang_thai TƯỜNG MINH khi tạo — default ở đây
    # chỉ là lưới an toàn (không có code path nào tạo Meeting() mà bỏ qua trang_thai).
    trang_thai = db.Column(db.String(30), nullable=False, default=TrangThaiCuocHop.DANG_CHUAN_BI_TAI_LIEU)
    # Mã cuộc họp bên AI Meeting (STT) & Chatbot/BCTM. NULL → dùng f"{AI_MEETING_ID_PREFIX}{id}".
    # Thư ký đặt bằng mã sự kiện App CBGV (ma_su_kien) khi cuộc họp này trùng 1 sự kiện bên đó để
    # STT/BCTM lấy được thành phần tham dự chính thống từ chi_tiet_su_kien.
    ai_meeting_id = db.Column(db.String(100), nullable=True)
    # Khung thời gian tài liệu trước giờ họp (xem services/documentDeadline.py). NULL = không giới hạn.
    #   trước han_nop_tai_lieu     : Thư ký được tải tài liệu MỚI lên
    #   trước han_duyet_tai_lieu   : mọi bước duyệt (gửi duyệt, tham vấn, hoàn thiện, chốt)
    # Quá hạn duyệt mà còn tài liệu chưa chốt thì cuộc họp không bắt đầu được — Chủ trì phải gia hạn.
    han_nop_tai_lieu = db.Column(db.DateTime, nullable=True)
    han_duyet_tai_lieu = db.Column(db.DateTime, nullable=True)
    # Khoá điểm danh: khoá rồi thì không ai TỰ điểm danh được
    # nữa (nút, QR); Thư ký/Chủ trì vẫn sửa hộ được để chốt danh sách cuối.
    khoa_diem_danh = db.Column(db.Boolean, nullable=False, default=False, server_default="0")
    # Các lần nhắc đã gửi (scheduler/reminder_scheduler.py): "1440", "30" = nhắc lịch trước N phút,
    # "han_duyet" = nhắc sắp hết hạn duyệt. Đổi giờ họp / gia hạn thì xoá để nhắc lại theo mốc mới.
    da_nhac = db.Column(db.JSON, nullable=True)
    created_by = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))

    # Phòng họp đã gán (Room.seat_layout rất lớn nên to_dict chỉ nhúng bản rút gọn id/tên/vị trí)
    room = db.relationship("Room")
    participants = db.relationship(
        "MeetingParticipant", back_populates="meeting", cascade="all, delete-orphan"
    )
    agenda_items = db.relationship(
        "AgendaItem",
        back_populates="meeting",
        cascade="all, delete-orphan",
        order_by="AgendaItem.thu_tu",
    )
    documents = db.relationship("Document", back_populates="meeting", cascade="all, delete-orphan")
    seating_chart = db.relationship(
        "SeatingChart", back_populates="meeting", uselist=False, cascade="all, delete-orphan"
    )

    # Lúc bấm "Bắt đầu họp" thật sự: họp bắt đầu muộn thì người đến trước lúc đó không bị tính là trễ.
    bat_dau_thuc_te = db.Column(db.DateTime, nullable=True)

    @property
    def effective_ai_meeting_id(self):
        from config import Config  # import muộn: tránh vòng config → app

        return (self.ai_meeting_id or "").strip() or f"{Config.AI_MEETING_ID_PREFIX}{self.id}"

    def to_dict(self):
        return {
            "id": self.id,
            "tieu_de": self.tieu_de,
            "thoi_gian_bat_dau": to_iso_utc(self.thoi_gian_bat_dau),
            "thoi_gian_ket_thuc": to_iso_utc(self.thoi_gian_ket_thuc),
            "bat_dau_thuc_te": to_iso_utc(self.bat_dau_thuc_te),
            "dia_diem": self.dia_diem,
            "room_id": self.room_id,
            "room": (
                {
                    "id": self.room.id,
                    "ten_phong": self.room.ten_phong,
                    "vi_tri": self.room.vi_tri,
                    # Web cần 2 trường này ngay ở payload cuộc họp để biết dựng mô hình 3D nào
                    # và có camera để chiếu hay không, khỏi gọi thêm 1 vòng /rooms/<id>.
                    "mo_hinh_3d": self.room.mo_hinh_3d,
                    "has_camera": bool(self.room.camera_url),
                    "camera_calib": self.room.camera_calib,
                }
                if self.room
                else None
            ),
            "loai_cuoc_hop": self.loai_cuoc_hop,
            "trang_thai": self.trang_thai,
            "ai_meeting_id": self.effective_ai_meeting_id,
            "han_nop_tai_lieu": to_iso_utc(self.han_nop_tai_lieu),
            "han_duyet_tai_lieu": to_iso_utc(self.han_duyet_tai_lieu),
            "khoa_diem_danh": bool(self.khoa_diem_danh),
            "created_by": self.created_by,
            "created_at": to_iso_utc(self.created_at),
        }
