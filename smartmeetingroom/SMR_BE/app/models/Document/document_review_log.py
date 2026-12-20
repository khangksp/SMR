from datetime import datetime, timezone

from .. import db
from ...helpers.DateTimeHelper import to_iso_utc


class HanhDongDuyet:
    """Các bước trong vòng duyệt một tài liệu."""

    GUI_DUYET = "GUI_DUYET"  # Thư ký gửi Chủ trì duyệt (kèm lời nhắn tuỳ chọn)
    TRA_VE = "TRA_VE"  # Chủ trì trả về soạn lại (BẮT BUỘC có lý do)
    DUYET_THAM_VAN = "DUYET_THAM_VAN"  # Chủ trì duyệt sơ bộ, chuyển tham vấn
    DUYET_CHOT = "DUYET_CHOT"  # Chủ trì duyệt và chốt luôn / chốt ngay
    GOP_Y = "GOP_Y"  # Đơn vị tham vấn gửi góp ý
    HOAN_THIEN = "HOAN_THIEN"  # Thư ký nộp bản hoàn thiện theo góp ý
    DUYET_CUOI = "DUYET_CUOI"  # Chủ trì duyệt lần cuối, chốt


class DocumentReviewLog(db.Model):
    """Trao đổi trong lúc duyệt tài liệu — ai làm gì, lúc nào, nhắn gì cho bên kia.

    Khác ghi chú cá nhân (PersonalNote, chỉ người viết thấy): đây là kênh CÔNG KHAI giữa Thư ký,
    Chủ trì và đơn vị tham vấn. Thiếu nó thì Thư ký bị trả về mà không biết vì sao, gửi lại cũng
    không nói được đã sửa gì (gặp thật 19/10/2026).
    """

    __tablename__ = "document_review_log"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    document_id = db.Column(db.Integer, db.ForeignKey("document.id", ondelete="CASCADE"), nullable=False)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    hanh_dong = db.Column(db.String(30), nullable=False)
    noi_dung = db.Column(db.Text, nullable=True)
    version = db.Column(db.Integer, nullable=True)  # phiên bản tài liệu tại thời điểm đó
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))

    document = db.relationship("Document", back_populates="review_logs")
    user = db.relationship("User")

    def to_dict(self):
        return {
            "id": self.id,
            "document_id": self.document_id,
            "user_id": self.user_id,
            "nguoi_thuc_hien": self.user.ho_va_ten if self.user else None,
            "hanh_dong": self.hanh_dong,
            "noi_dung": self.noi_dung,
            "version": self.version,
            "created_at": to_iso_utc(self.created_at),
        }
