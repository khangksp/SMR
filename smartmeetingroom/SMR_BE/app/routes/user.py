from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.services.push import list_device_tokens, register_device_token, unregister_device_token
from app.helpers.RateLimiter import check_rate
from app.services.user import assert_can_invite, assert_can_search_users, find_or_create_by_email, search_users

user_bp = Blueprint("user", __name__)


@user_bp.route("", methods=["GET"])
@jwt_required()
def list_route():
    try:
        query = request.args.get("search")
        limit = request.args.get("limit", default=20, type=int)
        don_vi_id = request.args.get("don_vi_id", type=int)
        uid = get_current_user_id()
        assert_can_search_users(uid)
        check_rate(f"users:{uid}", 60, 60)  # 60 lượt/phút/người — đủ cho ô gõ tìm, không đủ để cào danh bạ
        users = search_users(query, limit, don_vi_id)
        return jsonify(apiHelper.success(data=[u.to_public_dict() for u in users], status_code=200)), 200
    except ValueError as ve:  # gồm AppError (khách → 403)
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@user_bp.route("/invite", methods=["POST"])
@jwt_required()
def invite_route():
    try:
        uid = get_current_user_id()
        assert_can_invite(uid)
        data = request.get_json(silent=True) or {}
        user = find_or_create_by_email(data.get("email"), inviter_id=uid)
        return jsonify(apiHelper.success(data=user.to_public_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@user_bp.route("/me/device-tokens", methods=["GET"])
@jwt_required()
def list_device_tokens_route():
    try:
        devices = list_device_tokens(get_current_user_id())
        return jsonify(apiHelper.success(data=[d.to_dict() for d in devices], status_code=200)), 200
    except Exception as e:
        return apiHelper.error_response(e, 500)


@user_bp.route("/me/device-tokens", methods=["POST"])
@jwt_required()
def register_device_token_route():
    """Body: {"token": "<FCM token>", "platform": "android"|"ios"} — upsert, gọi lại mỗi lần mở app."""
    try:
        device = register_device_token(get_current_user_id(), request.get_json(silent=True) or {})
        return jsonify(apiHelper.success(data=device.to_dict(), status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@user_bp.route("/me/device-tokens", methods=["DELETE"])
@jwt_required()
def unregister_device_token_route():
    """Body: {"token": "..."} — gỡ khi logout/gỡ app. Token nằm trong body vì có thể chứa ký tự
    không hợp lệ trên URL."""
    try:
        data = request.get_json(silent=True) or {}
        unregister_device_token(get_current_user_id(), data.get("token"))
        return jsonify(apiHelper.success(data=None, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
