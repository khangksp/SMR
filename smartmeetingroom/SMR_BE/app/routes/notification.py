from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.PaginationHelper import is_paginated_request, paginate, parse_pagination
from app.services.notification import (
    count_unread,
    mark_all_as_read,
    mark_as_read,
    notifications_query,
)

notification_bp = Blueprint("notification", __name__)


@notification_bp.route("", methods=["GET"])
@jwt_required()
def list_route():
    """?page=&page_size= → envelope phân trang (xem PaginationHelper); không có → mảng đầy đủ (cũ).
    ?unread=1 → chỉ thông báo chưa đọc."""
    try:
        unread_only = request.args.get("unread") in ("1", "true")
        query = notifications_query(get_current_user_id(), unread_only=unread_only)
        if is_paginated_request(request.args):
            page, page_size = parse_pagination(request.args)
            return jsonify(apiHelper.success(data=paginate(query, page, page_size), status_code=200)), 200
        return jsonify(apiHelper.success(data=[n.to_dict() for n in query.all()], status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@notification_bp.route("/unread-count", methods=["GET"])
@jwt_required()
def unread_count_route():
    """Số thông báo chưa đọc — cho badge chuông, nhẹ hơn tải cả danh sách."""
    try:
        return jsonify(apiHelper.success(data={"count": count_unread(get_current_user_id())}, status_code=200)), 200
    except Exception as e:
        return apiHelper.error_response(e, 500)


@notification_bp.route("/read-all", methods=["POST"])
@jwt_required()
def mark_all_read_route():
    try:
        updated = mark_all_as_read(get_current_user_id())
        return jsonify(apiHelper.success(data={"updated": updated}, status_code=200)), 200
    except Exception as e:
        return apiHelper.error_response(e, 500)


@notification_bp.route("/<int:notification_id>/read", methods=["POST"])
@jwt_required()
def mark_read_route(notification_id):
    try:
        notification = mark_as_read(notification_id, get_current_user_id())
        return jsonify(apiHelper.success(data=notification.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
