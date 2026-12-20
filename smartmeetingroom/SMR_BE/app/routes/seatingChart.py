from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required

from app.extensions import socketio
from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.SocketRoomHelper import meeting_room_name
from app.services.seatingChart import (
    assign_seat,
    get_or_create_chart_for_user,
    remove_assignment,
    set_layout,
)

seating_chart_bp = Blueprint("seating_chart", __name__)


def _notify(meeting_id):
    # Chỉ báo "có thay đổi" — client gọi lại GET seating-chart (sơ đồ + toàn bộ gán ghế) để ai đang
    # chọn ghế thấy ngay ghế vừa bị người khác đặt, tránh 2 người cùng chọn 1 ghế rồi 1 người bị 400.
    socketio.emit("seating_chart_updated", {"meeting_id": meeting_id}, room=meeting_room_name(meeting_id))


@seating_chart_bp.route("/<int:meeting_id>/seating-chart", methods=["GET"])
@jwt_required()
def get_route(meeting_id):
    try:
        chart = get_or_create_chart_for_user(meeting_id, get_current_user_id())
        return jsonify(apiHelper.success(data=chart.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 404)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@seating_chart_bp.route("/<int:meeting_id>/seating-chart", methods=["PUT"])
@jwt_required()
def set_layout_route(meeting_id):
    try:
        data = request.get_json(silent=True) or {}
        chart = set_layout(meeting_id, data.get("layout"), get_current_user_id())
        _notify(meeting_id)
        return jsonify(apiHelper.success(data=chart.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@seating_chart_bp.route("/<int:meeting_id>/seating-chart/assignments", methods=["POST"])
@jwt_required()
def assign_route(meeting_id):
    try:
        assignment = assign_seat(
            meeting_id, request.get_json(silent=True) or {}, get_current_user_id()
        )
        _notify(meeting_id)
        return jsonify(apiHelper.success(data=assignment.to_dict(), status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@seating_chart_bp.route(
    "/<int:meeting_id>/seating-chart/assignments/<int:assignment_id>", methods=["DELETE"]
)
@jwt_required()
def remove_route(meeting_id, assignment_id):
    try:
        remove_assignment(meeting_id, assignment_id, get_current_user_id())
        _notify(meeting_id)
        return jsonify(apiHelper.success(data=None, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
