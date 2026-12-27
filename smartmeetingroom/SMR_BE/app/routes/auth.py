from flask import Blueprint, jsonify, request
from flask_jwt_extended import (
    get_jwt,
    get_jwt_request_location,
    jwt_required,
    set_access_cookies,
    set_refresh_cookies,
    unset_jwt_cookies,
    verify_jwt_in_request,
)

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.RateLimiter import check_rate
from app.helpers.errors import ErrorCode
from app.services.accessLog import record_login
from app.services.security import client_ip
from app.services.auth import (
    get_user_by_id,
    login_with_google,
    logout,
    refresh_tokens,
    revoke_refresh_only,
    update_my_profile,
)

auth_bp = Blueprint("auth", __name__)


def _is_web():
    """Web gửi header X-SMR-Client: web → token đặt trong cookie HttpOnly (JS không đọc được, mã độc chèn vào trang
    không lấy trộm được), thân phản hồi KHÔNG chứa token. App điện thoại giữ cách cũ: token trong thân phản hồi, lưu
    ở SecureStore, gửi bằng header Authorization."""
    return request.headers.get("X-SMR-Client", "").lower() == "web"


def _token_response(data, tokens, web):
    if not web:
        return jsonify(apiHelper.success(data={**tokens, **data}, status_code=200)), 200
    resp = jsonify(apiHelper.success(data=data, status_code=200))
    set_access_cookies(resp, tokens["access_token"])
    set_refresh_cookies(resp, tokens["refresh_token"])
    return resp, 200


@auth_bp.route("/google", methods=["POST"])
def google_login_route():
    body = request.get_json(silent=True) or {}
    try:
        # Đứng sau proxy/tunnel nên IP thật nằm ở header; header này giả được, nhưng vẫn đủ chặn dò quét ồ ạt.
        # Cả phòng họp chung một wifi là chung một IP; chỉ đăng nhập bằng Google nên không có mật khẩu để dò.
        check_rate(f"login:{client_ip()}", 150, 300)
    except Exception as e:
        # bị chặn vì thử quá nhiều — không ghi nhật ký đăng nhập (kẻ dò quét sẽ làm đầy bảng)
        return apiHelper.error_response(e, 429)
    try:
        user, tokens = login_with_google(body)
        record_login(user=user, payload=body)
        return _token_response({"user": user.to_dict()}, tokens, _is_web())
    except ValueError as ve:
        record_login(email=getattr(ve, "email", None), ok=False, reason=str(ve), payload=body)
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        record_login(email=getattr(e, "email", None), ok=False, reason=getattr(e, "message", None) or str(e), payload=body)
        return apiHelper.error_response(e, 500)


@auth_bp.route("/refresh", methods=["POST"])
@jwt_required(refresh=True)
def refresh_route():
    """App: gửi `Authorization: Bearer <refresh_token>`; web: cookie refresh + header X-CSRF-TOKEN → cặp token MỚI
    (refresh cũ bị thu hồi ngay). Web cũ còn refresh token trong localStorage gửi kèm X-SMR-Client: web thì được
    chuyển sang cookie luôn. 401 nếu refresh token hết hạn/bị thu hồi → client bắt đăng nhập Google lại."""
    try:
        user, tokens = refresh_tokens(get_jwt())
        web = _is_web() or get_jwt_request_location() == "cookies"
        return _token_response({"user": user.to_dict()}, tokens, web)
    except ValueError as ve:
        return apiHelper.error_response(ve, 401)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@auth_bp.route("/logout", methods=["POST"])
def logout_route():
    """Thu hồi access token đang dùng + refresh token (app gửi trong body {"refresh_token": "..."}, web nằm sẵn trong
    cookie) và xoá cookie phiên. Web có access token đã hết hạn vẫn đăng xuất được (thu hồi refresh, xoá cookie)."""
    data = request.get_json(silent=True) or {}
    refresh_raw = data.get("refresh_token") or request.cookies.get("refresh_token_cookie")
    access = None
    try:
        verify_jwt_in_request()
        access = get_jwt()
    except Exception:
        access = None
    if access is None and not request.cookies.get("access_token_cookie") and not request.cookies.get("refresh_token_cookie"):
        return apiHelper.error(message="Thiếu token.", status_code=401, code=ErrorCode.TOKEN_MISSING), 401
    try:
        if access is not None:
            logout(access, refresh_raw)
        elif refresh_raw:
            revoke_refresh_only(refresh_raw)
        resp = jsonify(apiHelper.success(data=None, status_code=200))
        unset_jwt_cookies(resp)
        return resp, 200
    except Exception as e:
        return apiHelper.error_response(e, 500)


@auth_bp.route("/me", methods=["GET"])
@jwt_required()
def me():
    try:
        user = get_user_by_id(get_current_user_id())
        return jsonify(apiHelper.success(data=user.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 404)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@auth_bp.route("/me", methods=["PATCH"])
@jwt_required()
def update_me():
    try:
        user = update_my_profile(get_current_user_id(), request.get_json(silent=True) or {})
        return jsonify(apiHelper.success(data=user.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
