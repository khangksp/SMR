from datetime import datetime, timezone

from . import db
from ..helpers.DateTimeHelper import to_iso_utc


class PersonalDocument(db.Model):
    """Kho tài liệu cá nhân: tài liệu riêng của từng người, không gắn cuộc họp
    nào. Chỉ chủ kho xem được. Lấy ra đưa vào cuộc họp (Thư ký) hoặc lưu tài liệu cuộc họp về đây.
    File ở UPLOAD_DIR/_personal/<user_id>/documents/."""

    __tablename__ = "personal_document"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True)
    tieu_de = db.Column(db.String(300), nullable=False)
    ten_file = db.Column(db.String(255), nullable=False)  # tên file gốc, để tải về đúng tên
    file_path = db.Column(db.String(500), nullable=False)  # tương đối với UPLOAD_DIR
    kich_thuoc = db.Column(db.BigInteger, nullable=False, default=0)  # byte
    # Lưu về từ tài liệu cuộc họp nào (nếu có) — để hiện "từ cuộc họp …"
    nguon_meeting_id = db.Column(db.Integer, nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = db.Column(db.DateTime, nullable=True)

    def to_dict(self):
        ext = self.ten_file.rsplit(".", 1)[-1].lower() if "." in self.ten_file else ""
        return {
            "id": self.id,
            "tieu_de": self.tieu_de,
            "ten_file": self.ten_file,
            "dinh_dang": ext,
            "kich_thuoc": self.kich_thuoc,
            "nguon_meeting_id": self.nguon_meeting_id,
            "created_at": to_iso_utc(self.created_at),
            "updated_at": to_iso_utc(self.updated_at),
        }
