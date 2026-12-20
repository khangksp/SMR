from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required

from app.extensions import socketio
from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.SocketRoomHelper import meeting_room_name, user_room_name
from app.services.push import push_to_users
from app.services.supportRequest import (
    cancel_request,
    create_request,
    get_manager_user_ids,
    list_requests,
    resolve_request,
)

support_request_bp = Blueprint("support_request", __name__)


def _notify(meeting_id):
    # Không phát kèm dữ liệu — danh sách hiển thị khác nhau tuỳ vai trò người xem (thành viên chỉ
    # thấy yêu cầu của chính mình), nên chỉ báo "có thay đổi" để mỗi client tự gọi lại API list
    # theo đúng quyền của mình, tránh lộ yêu cầu hỗ trợ của người khác qua socket.
    socketio.emit(
        "support_request_updated", {"meeting_id": meeting_id}, room=meeting_room_name(meeting_id)
    )


@support_request_bp.route("/<int:meeting_id>/support-requests", methods=["GET"])
@jwt_required()
def list_route(meeting_id):
    try:
        items = list_requests(meeting_id, get_current_user_id())
        return jsonify(apiHelper.success(data=[r.to_dict() for r in items], status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@support_request_bp.route("/<int:meeting_id>/support-requests", methods=["POST"])
@jwt_required()
def create_route(meeting_id):
    try:
        data = request.get_json(silent=True) or {}
        current_user_id = get_current_user_id()
        req = create_request(meeting_id, current_user_id, data.get("noi_dung"), data.get("dia_diem"))
        _notify(meeting_id)
        # Đẩy thẳng tới room cá nhân của từng người xử lý (Chủ trì/Thư ký/Hỗ trợ điều hành) — họ
        # được phép xem toàn bộ yêu cầu nên gửi kèm dữ liệu là an toàn; client dùng để hiện toast
        # ngay lập tức dù đang ở trang nào, và làm mới chuông thông báo.
        payload = req.to_dict()
        manager_ids = get_manager_user_ids(meeting_id, exclude_user_id=current_user_id)
        push_to_users(
            manager_ids,
            "Yêu cầu hỗ trợ mới",
            f"{(req.user.ho_va_ten if req.user else 'Một thành viên')}: {req.noi_dung}",
            {"type": "SUPPORT_REQUEST", "meeting_id": meeting_id, "request_id": req.id},
        )
        for manager_id in manager_ids:
            socketio.emit("support_request_created", payload, room=user_room_name(manager_id))
            socketio.emit(
                "notification_created",
                {"meeting_id": meeting_id, "loai": "YEU_CAU_HO_TRO"},
                room=user_room_name(manager_id),
            )
        return jsonify(apiHelper.success(data=req.to_dict(), status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@support_request_bp.route(
    "/<int:meeting_id>/support-requests/<int:request_id>/cancel", methods=["POST"]
)
@jwt_required()
def cancel_route(meeting_id, request_id):
    try:
        req = cancel_request(meeting_id, request_id, get_current_user_id())
        _notify(meeting_id)
        return jsonify(apiHelper.success(data=req.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@support_request_bp.route(
    "/<int:meeting_id>/support-requests/<int:request_id>/resolve", methods=["POST"]
)
@jwt_required()
def resolve_route(meeting_id, request_id):
    try:
        data = request.get_json(silent=True) or {}
        req = resolve_request(meeting_id, request_id, get_current_user_id(), data.get("note"))
        _notify(meeting_id)
        return jsonify(apiHelper.success(data=req.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
