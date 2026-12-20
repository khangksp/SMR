"""Giới hạn số lần gọi theo khoá (người dùng/IP) trong một cửa sổ thời gian trượt.

Bộ đếm nằm trong Redis (dùng chung mọi tiến trình BE, khởi động lại không mất) — xem services/security.py; máy không
có Redis hoặc khi chạy test thì đếm trong bộ nhớ. Mục đích: chặn cào danh bạ, tạo hàng loạt tài khoản ảo, dò đăng
nhập. Lượt bị từ chối cũng được đếm, nên ai cứ gửi dồn dập thì bị từ chối tới khi dừng hẳn đủ một cửa sổ."""

from app.helpers.errors import AppError, ErrorCode


def check_rate(key, limit, window_seconds):
    """Ghi nhận 1 lần gọi; quá `limit` lần trong `window_seconds` giây thì ném AppError 429."""
    from app.services.security import store

    if store().hit(f"rl:{key}", window_seconds) > limit:
        raise AppError(ErrorCode.RATE_LIMITED, "Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.")


def reset():
    """Dùng trong test: xoá mọi bộ đếm (cả bộ đếm chặn IP)."""
    from app.services.security import reset_for_tests

    reset_for_tests()
