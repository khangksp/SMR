"""Tiện ích dùng chung cho test — tạo user trực tiếp trong DB, bỏ qua luồng Google OAuth thật
(luồng OAuth thật được test riêng ở tests/routes/test_auth.py bằng cách mock verify_oauth2_token)."""

from app.models import db
from app.models.User import User


def create_user(email, ho_va_ten=None, is_guest=False):
    user = User(email=email, ho_va_ten=ho_va_ten or email, is_guest=is_guest)
    db.session.add(user)
    db.session.commit()
    return user


def mark_in_progress(meeting):
    """Đưa cuộc họp thẳng sang ĐANG DIỄN RA (bỏ qua chốt tài liệu/thư mời/start) — cho các test
    thao tác trong phiên: điểm danh, phát biểu, biểu quyết, mic, chia sẻ màn hình, hỗ trợ."""
    from app.models.enums import TrangThaiCuocHop

    meeting.trang_thai = TrangThaiCuocHop.DANG_DIEN_RA
    db.session.commit()
    return meeting
