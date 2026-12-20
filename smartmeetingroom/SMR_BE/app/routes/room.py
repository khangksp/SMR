from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.services.meeting import room_availability
from app.services.user import assert_can_organize, is_guest_user
from app.services.room import (
    create_room,
    delete_room,
    can_manage_rooms,
    list_rooms,
    set_room_seat_layout,
    update_room,
)

room_bp = Blueprint("room", __name__)


@room_bp.route("", methods=["GET"])
@jwt_required()
def list_route():
    try:
        rooms = list_rooms()
        uid = get_current_user_id()
        private = can_manage_rooms(uid)
        data = [r.to_dict(include_private=private) for r in rooms]
        if is_guest_user(uid):  # khách không tạo họp/gán chỗ nên không cần sơ đồ ghế, ghi chú, thông số camera
            for d in data:
                for k in ("seat_layout", "ghi_chu", "camera_calib"):
                    d.pop(k, None)
        return jsonify(apiHelper.success(data=data, status_code=200)), 200
    except Exception as e:
        return apiHelper.error_response(e, 500)


@room_bp.route("/availability", methods=["GET"])
@jwt_required()
def availability_route():
    """Phòng nào bận trong khung giờ ?start=&end= (ISO, end tuỳ chọn = start + 2 giờ; ?exclude_meeting_id= khi
    sửa họp) → {busy: {room_id: cuộc họp đang chiếm}}. Dành cho người lập cuộc họp (tài khoản trường)."""
    try:
        assert_can_organize(get_current_user_id())
        exclude = request.args.get("exclude_meeting_id", type=int)
        busy = room_availability(request.args.get("start"), request.args.get("end"), exclude_meeting_id=exclude)
        return jsonify(apiHelper.success(data={"busy": {str(k): v for k, v in busy.items()}}, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@room_bp.route("", methods=["POST"])
@jwt_required()
def create_route():
    try:
        room = create_room(request.get_json(silent=True) or {}, get_current_user_id())
        return jsonify(apiHelper.success(data=room.to_dict(include_private=True), status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@room_bp.route("/<int:room_id>", methods=["PUT"])
@jwt_required()
def update_route(room_id):
    try:
        room = update_room(room_id, request.get_json(silent=True) or {}, get_current_user_id())
        return jsonify(apiHelper.success(data=room.to_dict(include_private=True), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@room_bp.route("/<int:room_id>/seat-layout", methods=["PUT"])
@jwt_required()
def set_seat_layout_route(room_id):
    try:
        data = request.get_json(silent=True) or {}
        room = set_room_seat_layout(room_id, data.get("layout"), get_current_user_id())
        return jsonify(apiHelper.success(data=room.to_dict(include_private=True), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 404)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@room_bp.route("/<int:room_id>", methods=["DELETE"])
@jwt_required()
def delete_route(room_id):
    try:
        delete_room(room_id, get_current_user_id())
        return jsonify(apiHelper.success(data=None, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
