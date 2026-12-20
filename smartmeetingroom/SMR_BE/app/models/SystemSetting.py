from datetime import datetime, timezone

from . import db
from ..helpers.DateTimeHelper import to_iso_utc


class SystemSetting(db.Model):
    """Cấu hình hệ thống sửa được trên khu quản trị (vd mẫu thư mời). Mỗi dòng một khoá, giá trị JSON."""

    __tablename__ = "system_setting"

    khoa = db.Column(db.String(80), primary_key=True)
    gia_tri = db.Column(db.JSON, nullable=True)
    updated_by = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    updated_at = db.Column(
        db.DateTime,
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    def to_dict(self):
        return {"khoa": self.khoa, "gia_tri": self.gia_tri, "updated_by": self.updated_by, "updated_at": to_iso_utc(self.updated_at)}
