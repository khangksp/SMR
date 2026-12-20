from flask import request

from app.extensions import socketio
from app.helpers.logger import setup_logger
from app.sockets.auth import get_socket_user_id

logger = setup_logger()


@socketio.on("presence")
def handle_presence(data):
    """Web/app báo đang ở trang nào + tab có đang hiện không (trang Truy cập của khu quản trị)."""
    if not get_socket_user_id():
        return
    try:
        from app.services.accessLog import on_presence

        on_presence(request.sid, data)
    except Exception:
        from app.models import db

        db.session.rollback()
        logger.exception("Không ghi được lượt xem trang.")
