"""Camera trực tiếp của phòng họp (xem services/cameraRelay.py).

- GET /api/v1/meetings/<id>/camera        (JWT)  → vé + URL luồng, chỉ khi cuộc họp ĐANG DIỄN RA
- GET /api/v1/rooms/<room_id>/camera/stream?t= → luồng MJPEG
- GET /api/v1/rooms/<room_id>/camera/snapshot?t= → một ảnh JPEG

Chỉ người tham dự mới xin được vé, và chỉ trong lúc họp — camera quay cả người không dự họp đang
làm việc trong phòng, nên không mở cho xem tuỳ lúc."""

from flask import Blueprint, Response, jsonify, request
from flask_jwt_extended import jwt_required

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.CameraTokenHelper import create_camera_token, verify_camera_token
from app.models import db
from app.models.Room import Room
from app.models.enums import TrangThaiCuocHop
from app.services.cameraRelay import get_relay
from app.services.room import assert_can_manage_rooms, set_room_camera_calib
from app.services.meeting import get_meeting_by_id
from app.services.meetingParticipant import assert_participant

room_camera_bp = Blueprint("room_camera", __name__)


def camera_ticket(room):
    token, expires_at = create_camera_token(room.id)
    base = f"/api/v1/rooms/{room.id}/camera"
    return {
        "available": True,
        "stream_url": f"{base}/stream?t={token}",
        "snapshot_url": f"{base}/snapshot?t={token}",
        "expires_at": expires_at,
    }


@room_camera_bp.route("/meetings/<int:meeting_id>/camera", methods=["GET"])
@jwt_required()
def meeting_camera_route(meeting_id):
    try:
        meeting = get_meeting_by_id(meeting_id)
        assert_participant(meeting_id, get_current_user_id())
        room = meeting.room
        if not room or not room.camera_url:
            return jsonify(apiHelper.success(data={"available": False, "reason": "Phòng chưa gắn camera."})), 200
        if meeting.trang_thai != TrangThaiCuocHop.DANG_DIEN_RA:
            return jsonify(
                apiHelper.success(data={"available": False, "reason": "Chỉ xem camera khi cuộc họp đang diễn ra."})
            ), 200
        return jsonify(apiHelper.success(data=camera_ticket(room))), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


def _room_with_camera(room_id):
    verify_camera_token(request.args.get("t"), room_id)
    room = db.session.get(Room, room_id)
    if not room or not room.camera_url:
        raise ValueError("Phòng chưa gắn camera.")
    return room


@room_camera_bp.route("/rooms/<int:room_id>/camera/stream", methods=["GET"])
def stream_route(room_id):
    try:
        room = _room_with_camera(room_id)
    except ValueError as ve:
        return apiHelper.error_response(ve, 403)
    relay = get_relay(room.camera_url)
    return Response(
        relay.stream(),
        mimetype="multipart/x-mixed-replace; boundary=frame",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


@room_camera_bp.route("/rooms/<int:room_id>/camera/snapshot", methods=["GET"])
def snapshot_route(room_id):
    try:
        room = _room_with_camera(room_id)
    except ValueError as ve:
        return apiHelper.error_response(ve, 403)
    relay = get_relay(room.camera_url)
    frame = relay.snapshot()
    if frame is None:
        return apiHelper.error_response(ValueError(relay.error or "Chưa lấy được hình từ camera."), 503)
    return Response(frame, mimetype="image/jpeg", headers={"Cache-Control": "no-store"})


@room_camera_bp.route("/rooms/<int:room_id>/camera/calib-snapshot", methods=["GET"])
@jwt_required()
def calib_snapshot_route(room_id):
    """MỘT ảnh để căn camera — người quản lý phòng, không cần đang họp. Đi qua đúng bộ chuyển luồng
    (cùng cỡ ảnh, cùng tỉ lệ với hình trực tiếp) và chỉ mở một kết nối, tự đóng sau vài giây."""
    try:
        assert_can_manage_rooms(get_current_user_id())
        room = db.session.get(Room, room_id)
        if not room or not room.camera_url:
            raise ValueError("Phòng chưa gắn camera.")
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    relay = get_relay(room.camera_url)
    frame = relay.snapshot()
    if frame is None:
        return apiHelper.error_response(ValueError(relay.error or "Chưa lấy được hình từ camera."), 503)
    return Response(frame, mimetype="image/jpeg", headers={"Cache-Control": "no-store"})


@room_camera_bp.route("/rooms/<int:room_id>/camera/calib", methods=["PUT"])
@jwt_required()
def calib_save_route(room_id):
    try:
        room = set_room_camera_calib(room_id, request.get_json(silent=True), get_current_user_id())
        return jsonify(apiHelper.success(data=room.to_dict(include_private=True), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
