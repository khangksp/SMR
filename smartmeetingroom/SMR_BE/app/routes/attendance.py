import base64

from flask import Blueprint, jsonify, request, send_file
from flask_jwt_extended import jwt_required

from app.extensions import socketio
from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.SocketRoomHelper import meeting_room_name
from app.helpers.QRTokenHelper import create_pass_token, pass_qr_png
from app.models.enums import VaiTro
from app.services.meetingParticipant import assert_participant, assert_role
from app.services.attendance import (
    auto_check_in_online,
    bulk_set_attendance,
    check_in,
    check_in_with_pass,
    get_attendance_stats,
    get_attendance_stats_for_user,
    set_attendance_for_participant,
    set_attendance_lock,
)
from app.services.attendanceExport import export_attendance_xlsx
from app.services.seatingChart import seat_of, sync_auto_seats_and_notify

attendance_bp = Blueprint("attendance", __name__)


def _broadcast_stats(meeting_id):
    sync_auto_seats_and_notify(meeting_id)
    stats = get_attendance_stats(meeting_id)
    socketio.emit("attendance_updated", stats, room=meeting_room_name(meeting_id))


@attendance_bp.route("/<int:meeting_id>/attendance", methods=["GET"])
@jwt_required()
def stats_route(meeting_id):
    try:
        stats = get_attendance_stats_for_user(meeting_id, get_current_user_id())
        return jsonify(apiHelper.success(data=stats, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@attendance_bp.route("/<int:meeting_id>/attendance/check-in", methods=["POST"])
@jwt_required()
def check_in_route(meeting_id):
    try:
        data = request.get_json(silent=True) or {}
        participant = check_in(
            meeting_id,
            get_current_user_id(),
            status=data.get("status", "CO_MAT"),
            hinh_thuc_tham_du=data.get("hinh_thuc_tham_du"),
        )
        _broadcast_stats(meeting_id)
        return jsonify(apiHelper.success(data=participant.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@attendance_bp.route("/<int:meeting_id>/attendance/auto-online", methods=["POST"])
@jwt_required()
def auto_online_route(meeting_id):
    """Web gọi khi người dự mở tab "Trong cuộc họp" — BE quyết định có tự điểm danh hay không."""
    try:
        participant, result = auto_check_in_online(meeting_id, get_current_user_id())
        if result == "checked_in":
            _broadcast_stats(meeting_id)
        body = {"result": result, "participant": participant.to_dict()}
        return jsonify(apiHelper.success(data=body, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@attendance_bp.route("/<int:meeting_id>/attendance/check-in-pass", methods=["POST"])
@jwt_required()
def check_in_pass_route(meeting_id):
    """Thư ký/Chủ trì/Hỗ trợ quét thẻ điểm danh (QR riêng trong thư mời) người dự đưa ra → CÓ MẶT."""
    try:
        data = request.get_json(silent=True) or {}
        participant, already = check_in_with_pass(meeting_id, get_current_user_id(), data.get("token"))
        if not already:
            _broadcast_stats(meeting_id)
        # Kèm ghế để người quét chỉ chỗ ngồi được ngay.
        body = {**participant.to_dict(), "da_diem_danh_truoc": already, "vi_tri": seat_of(meeting_id, participant.user_id)}
        return jsonify(apiHelper.success(data=body, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@attendance_bp.route("/<int:meeting_id>/attendance/my-pass", methods=["GET"])
@jwt_required()
def my_pass_route(meeting_id):
    """Thẻ điểm danh của CHÍNH MÌNH (cùng mã QR gửi kèm thư mời) — lỡ xoá thư thì mở trên web/app đưa
    Thư ký quét. Trả cả ảnh PNG base64 để app hiện thẳng, không cần thư viện vẽ QR."""
    try:
        user_id = get_current_user_id()
        assert_participant(meeting_id, user_id)
        return jsonify(
            apiHelper.success(
                data={
                    "token": create_pass_token(meeting_id, user_id),
                    "png_base64": base64.b64encode(pass_qr_png(meeting_id, user_id, scale=8)).decode(),
                },
                status_code=200,
            )
        ), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@attendance_bp.route(
    "/<int:meeting_id>/attendance/participants/<int:participant_id>", methods=["PUT"]
)
@jwt_required()
def set_attendance_route(meeting_id, participant_id):
    try:
        data = request.get_json(silent=True) or {}
        participant = set_attendance_for_participant(
            meeting_id,
            participant_id,
            get_current_user_id(),
            data.get("status"),
        )
        _broadcast_stats(meeting_id)
        return jsonify(apiHelper.success(data=participant.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@attendance_bp.route("/<int:meeting_id>/attendance/bulk", methods=["PUT"])
@jwt_required()
def bulk_set_attendance_route(meeting_id):
    try:
        data = request.get_json(silent=True) or {}
        participants = bulk_set_attendance(
            meeting_id,
            data.get("participant_ids") or [],
            get_current_user_id(),
            data.get("status"),
        )
        _broadcast_stats(meeting_id)
        return jsonify(
            apiHelper.success(data=[p.to_dict() for p in participants], status_code=200)
        ), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@attendance_bp.route("/<int:meeting_id>/attendance/lock", methods=["PUT"])
@jwt_required()
def lock_route(meeting_id):
    """Body: {"locked": true|false} — Thư ký/Chủ trì khoá hoặc mở lại điểm danh."""
    try:
        data = request.get_json(silent=True) or {}
        meeting = set_attendance_lock(meeting_id, get_current_user_id(), data.get("locked", True))
        _broadcast_stats(meeting_id)
        return jsonify(apiHelper.success(data=meeting.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@attendance_bp.route("/<int:meeting_id>/attendance/export", methods=["GET"])
@jwt_required()
def export_route(meeting_id):
    """Tải danh sách điểm danh dạng Excel (.xlsx)."""
    try:
        stream, filename = export_attendance_xlsx(meeting_id, get_current_user_id())
        return send_file(
            stream,
            mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            as_attachment=True,
            download_name=filename,
        )
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
