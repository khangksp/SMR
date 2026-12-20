from datetime import datetime, timezone

from . import db
from ..helpers.DateTimeHelper import to_iso_utc


class AuditLog(db.Model):
    """Nhật ký thao tác: ai làm gì, lúc nào, trong cuộc họp nào. Ghi tự động sau mỗi lời gọi API thay đổi dữ liệu
    thành công (services/auditLog.py). Dùng cho "Nhật ký xử lý phiên họp" (tab Nhật ký của cuộc họp) và "Nhật ký
    hệ thống" (khu quản trị).

    `meeting_id` KHÔNG ràng buộc khoá ngoại: cuộc họp bị xoá thì nhật ký vẫn còn. Lưu sẵn tên người thực hiện để
    nhật ký đọc được kể cả khi tài khoản đổi tên / bị khoá."""

    __tablename__ = "audit_log"
    __table_args__ = (db.Index("ix_audit_log_meeting_time", "meeting_id", "created_at"),)

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True, index=True)
    ten_nguoi = db.Column(db.String(255), nullable=True)
    meeting_id = db.Column(db.Integer, nullable=True, index=True)
    # Nhóm thao tác (CUOC_HOP, TAI_LIEU, DIEM_DANH...) — lọc trên trang nhật ký
    nhom = db.Column(db.String(30), nullable=False, index=True)
    # Mã thao tác = tên endpoint Flask (vd "document.upload_route")
    hanh_dong = db.Column(db.String(80), nullable=False, index=True)
    mo_ta = db.Column(db.String(600), nullable=False)
    phuong_thuc = db.Column(db.String(10), nullable=True)
    duong_dan = db.Column(db.String(255), nullable=True)
    ip = db.Column(db.String(64), nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc), index=True)

    def to_dict(self, with_meeting_title=None):
        data = {
            "id": self.id,
            "user_id": self.user_id,
            "ten_nguoi": self.ten_nguoi,
            "meeting_id": self.meeting_id,
            "nhom": self.nhom,
            "hanh_dong": self.hanh_dong,
            "mo_ta": self.mo_ta,
            "ip": self.ip,
            "created_at": to_iso_utc(self.created_at),
        }
        if with_meeting_title is not None:
            data["meeting_title"] = with_meeting_title
        return data
