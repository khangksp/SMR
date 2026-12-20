from flask import request, session
from flask_jwt_extended import decode_token
from flask_socketio import disconnect, join_room

from app.extensions import socketio
from app.helpers.SocketRoomHelper import user_room_name
from app.helpers.logger import setup_logger

logger = setup_logger()


@socketio.on("connect")
def handle_connect(auth):
    """Xác thực JWT ngay khi client connect. App gửi token qua `auth.token` (hoặc `?token=...`); web không cầm token
    (token nằm trong cookie HttpOnly) nên đọc cookie phiên — cookie SameSite=Strict, trang lạ không mượn được.
    Reject connection (return False) nếu thiếu/token sai hoặc IP đang bị chặn."""
    from app.services.security import socket_allowed

    if not socket_allowed():
        logger.info("Socket connect bị từ chối: IP đang bị chặn.")
        return False

    token = None
    if isinstance(auth, dict):
        token = auth.get("token")
    if not token:
        token = request.args.get("token")
    if not token:
        token = request.cookies.get("access_token_cookie")

    if not token:
        logger.info("Socket connect bị từ chối: thiếu token.")
        return False

    try:
        decoded = decode_token(token)
        if decoded.get("type") != "access":
            logger.info("Socket connect bị từ chối: phải dùng access token, không dùng refresh token.")
            return False
        from app.services.auth import is_token_revoked

        if is_token_revoked(decoded.get("jti")):
            logger.info("Socket connect bị từ chối: token đã bị thu hồi.")
            return False
        session["user_id"] = int(decoded["sub"])
    except Exception as e:
        logger.info(f"Socket connect bị từ chối: token không hợp lệ ({str(e)}).")
        return False

    # Room cá nhân — nhận sự kiện dành riêng cho mình (notification_created, support_request_created)
    # dù đang ở trang nào, không cần join_meeting.
    join_room(user_room_name(session["user_id"]))

    # Trang Truy cập (khu quản trị): ghi nhận đang trực tuyến + phiên truy cập. Lỗi ở đây không được chặn kết nối.
    try:
        from app.services.accessLog import on_connect

        on_connect(request.sid, session["user_id"], auth)
    except Exception:
        from app.models import db

        db.session.rollback()
        logger.exception("Không ghi được phiên truy cập khi socket connect.")


def get_socket_user_id():
    return session.get("user_id")
