import json
from flask import request
from app.helpers.JWTException import JWTException


def get_current_user():
    """
    Service này đứng sau API Gateway: Gateway đã verify JWT (RS256) và forward
    payload qua header X-JWT-Payload (xem app/gateway.py bên repo Gateway).
    Ở đây chỉ cần đọc lại payload, KHÔNG verify chữ ký lần nữa.

    Route dùng hàm này phải được khai báo trong ROUTES_REQUIRE_AUTH của Gateway,
    nếu không header X-JWT-Payload sẽ không được set.
    """
    raw = request.headers.get("X-JWT-Payload")
    if not raw:
        raise JWTException("Không tìm thấy thông tin xác thực từ Gateway", 401)
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        raise JWTException("Payload xác thực không hợp lệ", 401)
