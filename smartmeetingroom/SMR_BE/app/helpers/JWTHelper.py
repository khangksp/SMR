from flask import jsonify, request
from flask_jwt_extended import JWTManager, unset_jwt_cookies

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.errors import ErrorCode

jwt = JWTManager()


def _user_locked(jwt_payload):
    """Tài khoản bị quản trị viên khoá thì token đang cầm (còn hạn tới 30 phút) cũng hết hiệu lực ngay, không
    phải đợi hết hạn. Người dùng đã xoá khỏi hệ thống cũng coi như bị khoá."""
    from app.models import db
    from app.models.User import User

    try:
        user = db.session.get(User, int(jwt_payload.get("sub")))
    except (TypeError, ValueError):
        return False
    return user is None or not user.is_active


def _reply(body, status=401):
    """Phản hồi lỗi xác thực. Web gia hạn phiên thất bại (cookie gia hạn hết hạn / bị thu hồi) thì xoá luôn cookie
    phiên để trình duyệt không giữ phiên chết. Token hỏng nằm ở header (vd token kiểu cũ còn sót trong localStorage —
    header được xét trước cookie) thì KHÔNG đụng cookie: phiên cookie có thể vẫn còn tốt."""
    resp = jsonify(body)
    if (
        request.endpoint == "auth.refresh_route"
        and request.cookies.get("refresh_token_cookie")
        and not request.headers.get("Authorization")
    ):
        unset_jwt_cookies(resp)
    return resp, status


def setup_jwt(app):
    """Đăng ký JWTManager + custom error handlers, trả response theo đúng chuẩn apiHelper."""
    jwt.init_app(app)

    @jwt.token_in_blocklist_loader
    def check_if_token_revoked(jwt_header, jwt_payload):
        # import muộn để tránh vòng import helpers -> services -> models
        from app.services.auth import is_token_revoked

        return is_token_revoked(jwt_payload.get("jti")) or _user_locked(jwt_payload)

    @jwt.revoked_token_loader
    def revoked_token_callback(jwt_header, jwt_payload):
        if _user_locked(jwt_payload):
            return _reply(apiHelper.error(message="Tài khoản đã bị khoá.", status_code=401, code=ErrorCode.ACCOUNT_LOCKED))
        return _reply(apiHelper.error(message="Token đã bị thu hồi", status_code=401, code=ErrorCode.TOKEN_REVOKED))

    @jwt.unauthorized_loader
    def unauthorized_callback(reason):
        return _reply(apiHelper.error(message=f"Thiếu token: {reason}", status_code=401, code=ErrorCode.TOKEN_MISSING))

    @jwt.invalid_token_loader
    def invalid_token_callback(reason):
        return _reply(apiHelper.error(message=f"Token không hợp lệ: {reason}", status_code=401, code=ErrorCode.TOKEN_INVALID))

    @jwt.expired_token_loader
    def expired_token_callback(jwt_header, jwt_payload):
        return _reply(apiHelper.error(message="Token đã hết hạn", status_code=401, code=ErrorCode.TOKEN_EXPIRED))
