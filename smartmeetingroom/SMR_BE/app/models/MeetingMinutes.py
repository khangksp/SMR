from datetime import datetime, timezone

from . import db
from .enums import TrangThaiBienBan
from ..helpers.DateTimeHelper import to_iso_utc


class MeetingMinutes(db.Model):
    """Biên bản cuộc họp (mục 6.2). 'Thông tin cuộc họp', 'thành phần tham dự', 'kết quả biểu
    quyết' KHÔNG lưu trùng ở đây — lấy trực tiếp từ Meeting/MeetingParticipant/VotingSession lúc
    đọc (xem services/meetingMinutes.get_full_minutes) để tránh dữ liệu lệch nhau."""

    __tablename__ = "meeting_minutes"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    meeting_id = db.Column(
        db.Integer, db.ForeignKey("meeting.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    noi_dung_chinh = db.Column(db.Text, nullable=True)
    y_kien_thao_luan = db.Column(db.Text, nullable=True)
    ket_luan_chu_tri = db.Column(db.Text, nullable=True)
    file_path = db.Column(db.String(500), nullable=True)
    # Biên bản dạng từng đoạn để Thư ký sửa và gán người trên trang Soạn biên bản
    # (services/minutesEditor.py, cấu trúc đoạn: helpers/MinutesSegmenter.py). None = chưa nạp.
    blocks = db.Column(db.JSON, nullable=True)
    # Phần đầu và cuối của biên bản theo mẫu (đơn vị, số hiệu, ngày, tiêu đề, giờ kết thúc, chữ ký,
    # nơi nhận). None = dùng giá trị mặc định dựng từ cuộc họp.
    editor_meta = db.Column(db.JSON, nullable=True)
    trang_thai = db.Column(db.String(30), nullable=False, default=TrangThaiBienBan.DU_THAO)
    created_by = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    approved_by = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    approved_at = db.Column(db.DateTime, nullable=True)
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
            "noi_dung_chinh": self.noi_dung_chinh,
            "y_kien_thao_luan": self.y_kien_thao_luan,
            "ket_luan_chu_tri": self.ket_luan_chu_tri,
            "file_path": self.file_path,
            "has_blocks": bool(self.blocks),
            "trang_thai": self.trang_thai,
            "created_by": self.created_by,
            "approved_by": self.approved_by,
            "approved_at": to_iso_utc(self.approved_at),
            "created_at": to_iso_utc(self.created_at),
            "updated_at": to_iso_utc(self.updated_at),
        }
