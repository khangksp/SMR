"""Theo dõi truy cập cho khu quản trị (trang "Truy cập"): lịch sử đăng nhập, phiên truy cập, lượt xem trang.

Khác Nhật ký hệ thống (AuditLog — ai THAY ĐỔI dữ liệu gì): các bảng này trả lời "ai vào hệ thống, lúc nào, bằng
thiết bị gì, xem những trang nào, ở lại bao lâu". Ghi ở services/accessLog.py.
"""

from datetime import datetime, timezone

from . import db
from ..helpers.DateTimeHelper import to_iso_utc


def _now():
    return datetime.now(timezone.utc)


class LoginLog(db.Model):
    """Mỗi lần bấm đăng nhập Google — thành công hay thất bại (kèm lý do: tài khoản bị khoá, token sai...)."""

    __tablename__ = "login_log"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True, index=True)
    email = db.Column(db.String(255), nullable=True)
    thanh_cong = db.Column(db.Boolean, nullable=False, default=True)
    ly_do = db.Column(db.String(255), nullable=True)
    # web | app
    client = db.Column(db.String(10), nullable=False, default="web")
    # desktop | phone | tablet
    thiet_bi = db.Column(db.String(10), nullable=True)
    trinh_duyet = db.Column(db.String(40), nullable=True)
    he_dieu_hanh = db.Column(db.String(40), nullable=True)
    ip = db.Column(db.String(64), nullable=True)
    user_agent = db.Column(db.String(400), nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=_now, index=True)

    def to_dict(self):
        return {
            "id": self.id,
            "user_id": self.user_id,
            "email": self.email,
            "thanh_cong": self.thanh_cong,
            "ly_do": self.ly_do,
            "client": self.client,
            "thiet_bi": self.thiet_bi,
            "trinh_duyet": self.trinh_duyet,
            "he_dieu_hanh": self.he_dieu_hanh,
            "ip": self.ip,
            "created_at": to_iso_utc(self.created_at),
        }


class AccessSession(db.Model):
    """Một lần dùng liên tục trên MỘT trình duyệt / app: mở thêm tab, tải lại trang, rớt mạng vài phút vẫn tính
    chung một phiên. ended_at = NULL khi đang mở."""

    __tablename__ = "access_session"
    __table_args__ = (db.Index("ix_access_session_user_seen", "user_id", "last_seen_at"),)

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True)
    client = db.Column(db.String(10), nullable=False, default="web")
    thiet_bi = db.Column(db.String(10), nullable=True)
    trinh_duyet = db.Column(db.String(40), nullable=True)
    he_dieu_hanh = db.Column(db.String(40), nullable=True)
    ip = db.Column(db.String(64), nullable=True)
    user_agent = db.Column(db.String(400), nullable=True)
    started_at = db.Column(db.DateTime, nullable=False, default=_now, index=True)
    last_seen_at = db.Column(db.DateTime, nullable=False, default=_now)
    ended_at = db.Column(db.DateTime, nullable=True, index=True)
    so_trang = db.Column(db.Integer, nullable=False, default=0)
    trang_cuoi = db.Column(db.String(255), nullable=True)


class PageView(db.Model):
    """Một lần mở một trang (web) / màn hình (app). `trang` là dạng gộp để thống kê (vd "/meetings/:id?tab=documents"),
    `duong_dan` là đường dẫn thật."""

    __tablename__ = "page_view"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True)
    session_id = db.Column(db.Integer, db.ForeignKey("access_session.id", ondelete="SET NULL"), nullable=True, index=True)
    trang = db.Column(db.String(120), nullable=False, index=True)
    duong_dan = db.Column(db.String(255), nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=_now, index=True)
