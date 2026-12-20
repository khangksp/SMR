from datetime import datetime, timezone

from .. import db
from ...helpers.DateTimeHelper import to_iso_utc


class DocumentFeedback(db.Model):
    __tablename__ = "document_feedback"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    document_id = db.Column(db.Integer, db.ForeignKey("document.id", ondelete="CASCADE"), nullable=False)
    don_vi_tham_van_id = db.Column(
        db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True
    )
    noi_dung = db.Column(db.Text, nullable=True)
    file_path = db.Column(db.String(500), nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))

    document = db.relationship("Document", back_populates="feedbacks")
    don_vi_tham_van = db.relationship("User")

    def to_dict(self):
        return {
            "id": self.id,
            "document_id": self.document_id,
            "don_vi_tham_van_id": self.don_vi_tham_van_id,
            # người/đơn vị góp ý — để client hiện tên thay vì "#id"
            "don_vi_tham_van": self.don_vi_tham_van.to_dict() if self.don_vi_tham_van else None,
            "noi_dung": self.noi_dung,
            "file_path": self.file_path,
            "created_at": to_iso_utc(self.created_at),
        }
