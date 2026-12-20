from datetime import datetime, timezone

from .. import db
from ...helpers.DateTimeHelper import to_iso_utc


class DocumentVersion(db.Model):
    """Snapshot của 1 phiên bản CŨ của Document, chụp lại ngay trước khi revise_document() ghi
    đè file_path/version trên bản ghi Document — nếu không có bảng này, phiên bản cũ (cả file
    lẫn thông tin ai/khi nào tải lên) sẽ mất vĩnh viễn không thể khôi phục (xem EP3-06)."""

    __tablename__ = "document_version"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    document_id = db.Column(db.Integer, db.ForeignKey("document.id", ondelete="CASCADE"), nullable=False)
    version = db.Column(db.Integer, nullable=False)
    tieu_de = db.Column(db.String(500), nullable=False)
    file_path = db.Column(db.String(500), nullable=False)
    uploaded_by = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))

    document = db.relationship("Document", back_populates="versions")

    def to_dict(self):
        return {
            "id": self.id,
            "document_id": self.document_id,
            "version": self.version,
            "tieu_de": self.tieu_de,
            "file_path": self.file_path,
            "uploaded_by": self.uploaded_by,
            "created_at": to_iso_utc(self.created_at),
        }
