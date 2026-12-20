from datetime import datetime, timezone

from . import db
from .enums import TrangThaiPhong
from ..helpers.DateTimeHelper import to_iso_utc


class Room(db.Model):
    __tablename__ = "room"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    ten_phong = db.Column(db.String(200), nullable=False)
    suc_chua = db.Column(db.Integer, nullable=False)
    vi_tri = db.Column(db.String(200), nullable=False)
    trang_thai = db.Column(db.String(30), nullable=False, default=TrangThaiPhong.SAN_SANG)
    ghi_chu = db.Column(db.Text, nullable=True)
    # Sơ đồ chỗ ngồi MẶC ĐỊNH của phòng — cùng cấu trúc JSON với SeatingChart.layout (xem
    # app/models/SeatingChart/seating_chart.py): {"seats": [{"id","label","side"}]}. Khi 1 cuộc họp
    # gắn với phòng này (Meeting.room_id) và chưa từng thiết lập sơ đồ riêng, sơ đồ này được copy
    # sẵn vào cuộc họp — Thư ký chỉ cần gán người vào ghế có sẵn thay vì tạo lại từ đầu mỗi lần.
    seat_layout = db.Column(db.JSON, nullable=True)
    # Mô hình 3D dùng cho phòng này — khoá trỏ tới một cảnh dựng sẵn ở web
    # (SMR_FE/src/features/room3d/rooms/): "a1", "isrc"... NULL = phòng chưa có mô hình riêng, web
    # chỉ hiện sơ đồ 2D. Để ở DB thay vì đoán theo tên phòng: đổi tên phòng không làm hỏng 3D.
    mo_hinh_3d = db.Column(db.String(50), nullable=True)
    # Camera trong phòng — URL để web lấy hình trực tiếp (ảnh snapshot JPEG, luồng MJPEG, hoặc HLS
    # .m3u8 do cổng chuyển luồng sinh ra). NULL = phòng không có camera hoặc chưa cấu hình.
    camera_url = db.Column(db.String(500), nullable=True)
    # Kết quả CĂN CAMERA (web: Quản lý phòng → Căn camera): vị trí/hướng/góc nhìn của camera thật
    # trong toạ độ phòng 3D + hệ số méo ống kính, tính từ các cặp điểm ảnh ↔ điểm 3D người dùng chấm.
    # NULL = dùng vị trí ước lượng sẵn trong mô hình (rooms/<x>/index.tsx::realCamera).
    camera_calib = db.Column(db.JSON, nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = db.Column(
        db.DateTime,
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    def to_dict(self, include_private=False):
        """`include_private`: chỉ người quản lý phòng mới được thấy địa chỉ camera — IP nội bộ của trung
        tâm, lộ ra là ai cũng xem được phòng."""
        data = {
            "id": self.id,
            "ten_phong": self.ten_phong,
            "suc_chua": self.suc_chua,
            "vi_tri": self.vi_tri,
            "trang_thai": self.trang_thai,
            "ghi_chu": self.ghi_chu,
            "seat_layout": self.seat_layout,
            "mo_hinh_3d": self.mo_hinh_3d,
            "has_camera": bool(self.camera_url),
            "camera_calib": self.camera_calib,
            "created_at": to_iso_utc(self.created_at),
            "updated_at": to_iso_utc(self.updated_at),
        }
        if include_private:
            data["camera_url"] = self.camera_url
        return data
