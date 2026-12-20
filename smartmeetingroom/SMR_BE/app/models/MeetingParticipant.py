from datetime import datetime, timezone

from . import db
from .enums import HinhThucThamDu, TrangThaiCuocHop, TrangThaiDenHop, TrangThaiDiemDanh, TrangThaiMoiHop, VaiTro
from ..helpers.DateTimeHelper import to_iso_utc


class MeetingParticipant(db.Model):
    __tablename__ = "meeting_participant"
    __table_args__ = (
        db.UniqueConstraint("meeting_id", "user_id", name="uq_meeting_participant_meeting_user"),
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    meeting_id = db.Column(db.Integer, db.ForeignKey("meeting.id", ondelete="CASCADE"), nullable=False)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False)
    # 1 người có thể giữ NHIỀU vai trò trong cùng 1 cuộc họp (vd tự tổ chức họp nhỏ: vừa
    # THU_KY vừa CHU_TRI) — luôn gán LẠI cả list khi đổi (không .append() in-place) để
    # SQLAlchemy nhận diện thay đổi trên cột JSON.
    roles = db.Column(db.JSON, nullable=False, default=lambda: [VaiTro.THANH_VIEN])
    invite_status = db.Column(db.String(30), nullable=False, default=TrangThaiMoiHop.CHO_PHAN_HOI)
    # Lý do khi từ chối lời mời (bắt buộc nhập). Thư ký xem
    # được cả danh sách vắng mặt kèm lý do, thay vì chỉ thấy một con số từ chối không rõ vì sao.
    ly_do_vang_mat = db.Column(db.Text, nullable=True)
    attendance_status = db.Column(db.String(30), nullable=False, default=TrangThaiDiemDanh.CHUA_DIEM_DANH)
    # Tham dự tại phòng (TRUC_TIEP) hay từ xa (TRUC_TUYEN). Người dự tự chọn khi nhận lời mời / lúc
    # điểm danh, Thư ký/Chủ trì sửa giúp được. Quét QR trong phòng thì luôn là TRUC_TIEP.
    hinh_thuc_tham_du = db.Column(db.String(20), nullable=False, default=HinhThucThamDu.TRUC_TIEP)
    # Chức danh của người này TRONG cuộc họp, vd "Phó Hiệu trưởng",
    # "Đại diện Phòng Đào tạo". Thư ký/Chủ trì đặt; hiện ở danh sách người dự, cột "Chức vụ/ Đơn vị" của biên
    # bản và file Excel điểm danh. NULL = không ghi.
    chuc_danh = db.Column(db.String(150), nullable=True)
    # Không còn dùng (đã bỏ uỷ quyền), giữ cột để khớp cơ sở dữ liệu đang có.
    delegated_to_user_id = db.Column(
        db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True
    )
    checked_in_at = db.Column(db.DateTime, nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))

    meeting = db.relationship("Meeting", back_populates="participants")
    user = db.relationship("User", foreign_keys=[user_id])

    def arrival(self):
        """So giờ đến với giờ họp → (SOM/DUNG_GIO/TRE, số phút lệch), (None, None) nếu không xác định.

        Mốc tính trễ là giờ muộn hơn giữa giờ hẹn và lúc họp bắt đầu thật. Cuộc họp cũ đã kết thúc
        chưa lưu lúc bắt đầu thật thì không kết luận, tránh ghi oan."""
        from config import Config  # import muộn: tránh vòng config → app

        meeting = self.meeting
        if self.attendance_status != TrangThaiDiemDanh.CO_MAT or not self.checked_in_at or not meeting:
            return None, None
        arrived = self.checked_in_at.replace(tzinfo=None)
        scheduled = meeting.thoi_gian_bat_dau
        if arrived < scheduled:
            early = int((scheduled - arrived).total_seconds() // 60)
            return (TrangThaiDenHop.SOM, early) if early >= 1 else (TrangThaiDenHop.DUNG_GIO, 0)
        started = meeting.bat_dau_thuc_te
        if started is None:
            return (TrangThaiDenHop.DUNG_GIO, 0) if meeting.trang_thai == TrangThaiCuocHop.DA_LEN_LICH else (None, None)
        late = int((arrived - max(scheduled, started)).total_seconds() // 60)
        if late > Config.ATTENDANCE_LATE_GRACE_MINUTES:
            return TrangThaiDenHop.TRE, late
        return TrangThaiDenHop.DUNG_GIO, 0

    def to_dict(self):
        arrival_status, arrival_minutes = self.arrival()
        return {
            "id": self.id,
            "meeting_id": self.meeting_id,
            "user_id": self.user_id,
            "roles": self.roles,
            "invite_status": self.invite_status,
            "ly_do_vang_mat": self.ly_do_vang_mat,
            "attendance_status": self.attendance_status,
            "hinh_thuc_tham_du": self.hinh_thuc_tham_du,
            "chuc_danh": self.chuc_danh,
            "checked_in_at": to_iso_utc(self.checked_in_at),
            "arrival_status": arrival_status,
            "arrival_minutes": arrival_minutes,
            "user": self.user.to_public_dict() if self.user else None,
        }
