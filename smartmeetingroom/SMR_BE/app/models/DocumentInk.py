from datetime import datetime, timezone

from . import db
from ..helpers.DateTimeHelper import to_iso_utc


class DocumentInk(db.Model):
    """Nét vẽ tay / tô sáng của MỘT người trên MỘT trang tài liệu (riêng tư, chỉ người vẽ thấy).

    Mỗi dòng giữ toàn bộ nét của trang đó (`strokes`), app lưu lại cả trang sau mỗi lần vẽ / tẩy / hoàn
    tác. Gắn với `version` của tài liệu: Thư ký tải phiên bản mới thì nét cũ không đè lệch lên trang mới.
    Toạ độ tương đối theo trang (0..1) nên không phụ thuộc cỡ màn hình hay mức phóng to.
    """

    __tablename__ = "document_ink"
    __table_args__ = (
        db.UniqueConstraint("user_id", "document_id", "version", "page_number", name="uq_document_ink_page"),
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False)
    document_id = db.Column(db.Integer, db.ForeignKey("document.id", ondelete="CASCADE"), nullable=False, index=True)
    version = db.Column(db.Integer, nullable=False, default=1)
    page_number = db.Column(db.Integer, nullable=False)
    # [{"tool": "pen"|"highlighter", "color": "#RRGGBB", "width": 0.004, "points": [[x, y], ...]}]
    strokes = db.Column(db.JSON, nullable=False)
    updated_at = db.Column(
        db.DateTime,
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    def to_dict(self):
        return {
            "page_number": self.page_number,
            "version": self.version,
            "strokes": self.strokes or [],
            "updated_at": to_iso_utc(self.updated_at),
        }
