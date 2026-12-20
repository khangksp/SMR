"""Vé xem camera phòng họp: token ngắn hạn ký HMAC, gắn với một phòng.

Thẻ <img src="…/camera/stream"> của trình duyệt không gửi được header Authorization, nên quyền xem
được kiểm ở bước XIN VÉ (người tham dự cuộc họp đang diễn ra), rồi vé đi kèm
URL luồng dưới dạng ?t=. Vé chỉ được kiểm lúc mở luồng; hết hạn thì trang tự xin vé mới.

Định dạng: "<room_id>.<exp>.<chữ ký>" — cùng kiểu với mã QR điểm danh (QRTokenHelper)."""

import time

from app.helpers.QRTokenHelper import _sign
from app.helpers.errors import AppError, ErrorCode

CAMERA_TOKEN_TTL_SECONDS = 10 * 60
# Vé giữ NGUYÊN trong cả cửa sổ 5 phút: trang phòng 3D hỏi lại dữ liệu mỗi vài giây, vé đổi mỗi lần thì
# URL luồng đổi theo và thẻ <img> kết nối lại liên tục.
CAMERA_TOKEN_WINDOW_SECONDS = 5 * 60


def create_camera_token(room_id, ttl_seconds=None):
    now = int(time.time())
    if ttl_seconds is None:
        window_end = (now // CAMERA_TOKEN_WINDOW_SECONDS + 1) * CAMERA_TOKEN_WINDOW_SECONDS
        expires_at = window_end + CAMERA_TOKEN_TTL_SECONDS - CAMERA_TOKEN_WINDOW_SECONDS
    else:
        expires_at = now + int(ttl_seconds)
    payload = f"cam.{int(room_id)}.{expires_at}"
    return f"{int(room_id)}.{expires_at}.{_sign(payload)}", expires_at


def verify_camera_token(token, room_id):
    parts = (token or "").split(".")
    if len(parts) != 3:
        raise AppError(ErrorCode.FORBIDDEN, "Vé xem camera không hợp lệ.")
    raw_room, raw_exp, signature = parts
    if raw_room != str(int(room_id)) or signature != _sign(f"cam.{raw_room}.{raw_exp}"):
        raise AppError(ErrorCode.FORBIDDEN, "Vé xem camera không hợp lệ.")
    if not raw_exp.isdigit() or int(raw_exp) < time.time():
        raise AppError(ErrorCode.FORBIDDEN, "Vé xem camera đã hết hạn.")
