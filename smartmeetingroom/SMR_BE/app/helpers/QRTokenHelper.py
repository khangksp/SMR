"""Thẻ điểm danh: mã QR riêng từng người, ký bằng HMAC-SHA256, không lưu DB.

Người dự đưa thẻ (trong thư mời hoặc trên app) cho người điều hành quét. Xem create_pass_token bên dưới."""

import base64
import hashlib
import hmac

from app.helpers.errors import AppError, ErrorCode
from config import Config



def _sign(payload: str) -> str:
    digest = hmac.new(Config.SECRET_KEY.encode(), payload.encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(digest).decode().rstrip("=")


PASS_PREFIX = "SMRP"


def create_pass_token(meeting_id, user_id):
    payload = f"pass.{int(meeting_id)}.{int(user_id)}"
    return f"{PASS_PREFIX}.{int(meeting_id)}.{int(user_id)}.{_sign(payload)}"


def verify_pass_token(token, meeting_id):
    """Trả về user_id chủ thẻ. Raise AppError nếu sai định dạng/chữ ký hoặc thẻ của cuộc họp khác."""
    parts = (token or "").strip().split(".")
    if len(parts) != 4 or parts[0] != PASS_PREFIX:
        raise AppError(ErrorCode.VALIDATION_ERROR, "Không phải thẻ điểm danh của hệ thống.")
    _, raw_meeting_id, raw_user_id, signature = parts
    try:
        token_meeting_id, user_id = int(raw_meeting_id), int(raw_user_id)
    except ValueError:
        raise AppError(ErrorCode.VALIDATION_ERROR, "Thẻ điểm danh không hợp lệ.")
    if not hmac.compare_digest(signature, _sign(f"pass.{token_meeting_id}.{user_id}")):
        raise AppError(ErrorCode.VALIDATION_ERROR, "Thẻ điểm danh không hợp lệ.")
    if token_meeting_id != int(meeting_id):
        raise AppError(ErrorCode.VALIDATION_ERROR, "Thẻ điểm danh này thuộc cuộc họp khác.")
    return user_id


def pass_qr_png(meeting_id, user_id, scale=6):
    """Ảnh PNG mã QR thẻ điểm danh — nhúng vào thư mời."""
    import io

    import segno

    buf = io.BytesIO()
    segno.make(create_pass_token(meeting_id, user_id), error="m").save(buf, kind="png", scale=scale, border=2)
    return buf.getvalue()
