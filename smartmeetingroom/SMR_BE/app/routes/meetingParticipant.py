from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.services.meetingParticipant import (
    add_participant,
    list_absentees,
    list_participants_for_user,
    remove_participant,
    remove_role,
    transfer_role,
    respond_invite,
    set_assist_role,
    set_attendance_mode,
    set_participant_title,
)

meeting_participant_bp = Blueprint("meeting_participant", __name__)


def _broadcast_attendance(meeting_id):
    """Hình thức tham dự / phản hồi thư mời đổi ⇒ bảng điểm danh của mọi người tải lại."""
    from app.extensions import socketio  # import muộn: giữ blueprint nhẹ như các route khác
    from app.helpers.SocketRoomHelper import meeting_room_name
    from app.services.attendance import get_attendance_stats
    from app.services.seatingChart import sync_auto_seats_and_notify

    sync_auto_seats_and_notify(meeting_id)
    socketio.emit("attendance_updated", get_attendance_stats(meeting_id), room=meeting_room_name(meeting_id))


def _broadcast_roles(meeting_id):
    """Vai trò / danh sách người dự vừa đổi: máy mọi người tải lại vai trò (nút mic, chia sẻ, duyệt phát biểu dựa
    vào đó) và thu mic của người vừa mất quyền."""
    from app.extensions import socketio
    from app.helpers.FloorBroadcast import broadcast_queue
    from app.helpers.SocketRoomHelper import meeting_room_name
    from app.services.attendance import get_attendance_stats

    socketio.emit("attendance_updated", get_attendance_stats(meeting_id), room=meeting_room_name(meeting_id))
    broadcast_queue(meeting_id)


@meeting_participant_bp.route("/<int:meeting_id>/participants/me/attendance-mode", methods=["PUT"])
@jwt_required()
def my_attendance_mode_route(meeting_id):
    """Tự đổi hình thức tham dự: {hinh_thuc_tham_du: TRUC_TIEP | TRUC_TUYEN}."""
    try:
        data = request.get_json(silent=True) or {}
        participant = set_attendance_mode(meeting_id, get_current_user_id(), data.get("hinh_thuc_tham_du"))
        _broadcast_attendance(meeting_id)
        return jsonify(apiHelper.success(data=participant.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_participant_bp.route("/<int:meeting_id>/participants/<int:participant_id>/attendance-mode", methods=["PUT"])
@jwt_required()
def attendance_mode_route(meeting_id, participant_id):
    """Chủ trì/Thư ký/Hỗ trợ điều hành đổi hình thức tham dự giúp một người."""
    try:
        data = request.get_json(silent=True) or {}
        participant = set_attendance_mode(
            meeting_id, get_current_user_id(), data.get("hinh_thuc_tham_du"), participant_id=participant_id
        )
        _broadcast_attendance(meeting_id)
        return jsonify(apiHelper.success(data=participant.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_participant_bp.route("/<int:meeting_id>/participants", methods=["GET"])
@jwt_required()
def list_route(meeting_id):
    try:
        participants = list_participants_for_user(meeting_id, get_current_user_id())
        return jsonify(
            apiHelper.success(data=[p.to_dict() for p in participants], status_code=200)
        ), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_participant_bp.route("/<int:meeting_id>/participants", methods=["POST"])
@jwt_required()
def add_route(meeting_id):
    try:
        participant = add_participant(
            meeting_id, request.get_json(silent=True) or {}, get_current_user_id()
        )
        _broadcast_attendance(meeting_id)  # danh sách người dự ở mọi máy cập nhật ngay
        return jsonify(apiHelper.success(data=participant.to_dict(), status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_participant_bp.route("/<int:meeting_id>/participants/respond", methods=["POST"])
@jwt_required()
def respond_route(meeting_id):
    try:
        data = request.get_json(silent=True) or {}
        participant = respond_invite(
            meeting_id,
            get_current_user_id(),
            data.get("status"),
            data.get("ly_do_vang_mat"),
            data.get("hinh_thuc_tham_du"),
        )
        _broadcast_attendance(meeting_id)
        return jsonify(apiHelper.success(data=participant.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_participant_bp.route("/<int:meeting_id>/participants/absentees", methods=["GET"])
@jwt_required()
def absentees_route(meeting_id):
    """Danh sách vắng mặt + lý do."""
    try:
        items = list_absentees(meeting_id, get_current_user_id())
        return jsonify(apiHelper.success(data=[p.to_dict() for p in items], status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_participant_bp.route(
    "/<int:meeting_id>/participants/<int:participant_id>/assist-role", methods=["PUT"]
)
@jwt_required()
def assist_role_route(meeting_id, participant_id):
    try:
        data = request.get_json(silent=True) or {}
        participant = set_assist_role(
            meeting_id, participant_id, bool(data.get("granted")), get_current_user_id()
        )
        _broadcast_roles(meeting_id)
        return jsonify(apiHelper.success(data=participant.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_participant_bp.route("/<int:meeting_id>/participants/<int:participant_id>/title", methods=["PUT"])
@jwt_required()
def title_route(meeting_id, participant_id):
    """Thư ký / Chủ trì đặt chức danh trong cuộc họp cho một người dự: {"chuc_danh": "..."} (rỗng = xoá)."""
    try:
        data = request.get_json(silent=True) or {}
        participant = set_participant_title(meeting_id, participant_id, data.get("chuc_danh"), get_current_user_id())
        _broadcast_attendance(meeting_id)  # danh sách người dự ở mọi máy cập nhật theo
        return jsonify(apiHelper.success(data=participant.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_participant_bp.route(
    "/<int:meeting_id>/participants/<int:participant_id>/roles/<role>", methods=["PUT"]
)
@jwt_required()
def transfer_role_route(meeting_id, participant_id, role):
    """Chủ trì giao vai Chủ trì / Thư ký cho người này — người đang giữ vai tự lùi về Thành viên."""
    try:
        participant = transfer_role(meeting_id, participant_id, role, get_current_user_id())
        _broadcast_roles(meeting_id)
        return jsonify(apiHelper.success(data=participant.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_participant_bp.route(
    "/<int:meeting_id>/participants/<int:participant_id>/roles/<role>", methods=["DELETE"]
)
@jwt_required()
def remove_role_route(meeting_id, participant_id, role):
    """Bỏ 1 vai trò của người tham dự (vd chuyển giao Thư ký) — họ vẫn ở lại cuộc họp."""
    try:
        participant = remove_role(meeting_id, participant_id, role, get_current_user_id())
        _broadcast_roles(meeting_id)
        return jsonify(apiHelper.success(data=participant.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_participant_bp.route(
    "/<int:meeting_id>/participants/<int:participant_id>", methods=["DELETE"]
)
@jwt_required()
def remove_route(meeting_id, participant_id):
    try:
        remove_participant(meeting_id, participant_id, get_current_user_id())
        _broadcast_attendance(meeting_id)
        _broadcast_roles(meeting_id)
        return jsonify(apiHelper.success(data=None, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
