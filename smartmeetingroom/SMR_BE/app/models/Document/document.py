from datetime import datetime, timezone

from .. import db
from ..enums import TrangThaiTaiLieu
from ...helpers.DateTimeHelper import to_iso_utc


class Document(db.Model):
    __tablename__ = "document"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    meeting_id = db.Column(db.Integer, db.ForeignKey("meeting.id", ondelete="CASCADE"), nullable=False)
    tieu_de = db.Column(db.String(500), nullable=False)
    file_path = db.Column(db.String(500), nullable=False)
    version = db.Column(db.Integer, nullable=False, default=1)
    trang_thai = db.Column(db.String(30), nullable=False, default=TrangThaiTaiLieu.DANG_SOAN)
    chair_comment = db.Column(db.Text, nullable=True)
    uploaded_by = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = db.Column(
        db.DateTime,
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    meeting = db.relationship("Meeting", back_populates="documents")
    feedbacks = db.relationship(
        "DocumentFeedback", back_populates="document", cascade="all, delete-orphan"
    )
    versions = db.relationship(
        "DocumentVersion",
        back_populates="document",
        cascade="all, delete-orphan",
        order_by="DocumentVersion.version",
    )
    # Trao đổi công khai trong vòng duyệt (models/Document/document_review_log.py), cũ trước mới sau
    review_logs = db.relationship(
        "DocumentReviewLog",
        back_populates="document",
        cascade="all, delete-orphan",
        order_by="DocumentReviewLog.id",
    )

    def to_dict(self, include_feedbacks=True, include_versions=True):
        data = {
            "id": self.id,
            "meeting_id": self.meeting_id,
            "tieu_de": self.tieu_de,
            "file_path": self.file_path,
            "version": self.version,
            "trang_thai": self.trang_thai,
            "chair_comment": self.chair_comment,
            "uploaded_by": self.uploaded_by,
            "created_at": to_iso_utc(self.created_at),
            "updated_at": to_iso_utc(self.updated_at),
        }
        if include_feedbacks:
            data["feedbacks"] = [f.to_dict() for f in self.feedbacks]
        if include_versions:
            # Chỉ các phiên bản CŨ (đã bị revise_document() thay thế) — bản hiện hành xem ở
            # field `file_path`/`version` phía trên, không lặp lại trong mảng này.
            data["previous_versions"] = [v.to_dict() for v in self.versions]
        data["lich_su_duyet"] = [log.to_dict() for log in self.review_logs]
        return data
