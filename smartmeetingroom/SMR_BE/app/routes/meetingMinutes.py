import io

from flask import Blueprint, jsonify, request, send_file
from flask_jwt_extended import jwt_required
from werkzeug.exceptions import NotFound

from app.extensions import socketio
from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.FileStorageHelper import display_filename, send_upload
from app.helpers.FloorBroadcast import broadcast_released
from app.helpers.SocketRoomHelper import meeting_room_name, user_room_name
from app.services.meeting import get_meeting_by_id
from app.services.meetingParticipant import list_participants
from app.services.push import push_to_users
from app.services.meetingMail import notify_minutes_returned, notify_minutes_submitted
from app.helpers.logger import setup_logger
from app.services.meetingMinutes import (
    chair_review,
    create_draft,
    get_full_minutes,
    get_minutes_for_user,
    submit_for_approval,
    update_draft,
)
from app.services.minutesComment import create_comment, delete_comment, open_count, update_comment
from app.services.minutesEditor import get_editor, import_blocks, save_blocks
from app.services.minutesExport import export_minutes
from app.services.meetingTask import create_tasks_from_minutes, send_task_notices

meeting_minutes_bp = Blueprint("meeting_minutes", __name__)
logger = setup_logger()


def _notify(meeting_id, minutes, published_to_user_ids=None):
    """Biên bản đổi trạng thái → room cuộc họp tải lại. Khi CÔNG BỐ (chủ trì duyệt) còn báo tới room
    cá nhân từng người tham dự (BE đã tạo Notification cho họ) để chuông cập nhật ngay."""
    payload = {"meeting_id": meeting_id, "trang_thai": minutes.trang_thai}
    socketio.emit("minutes_updated", payload, room=meeting_room_name(meeting_id))
    for user_id in published_to_user_ids or []:
        socketio.emit(
            "notification_created", {"meeting_id": meeting_id, "loai": "BIEN_BAN_CONG_BO"}, room=user_room_name(user_id)
        )


def _review_notice(meeting_id, user_id, submitted):
    """Gửi duyệt → báo Chủ trì; trả lại → báo Thư ký (chuông + email + đẩy xuống điện thoại, xem
    services/meetingMail.py). Lỗi gửi thông báo không làm hỏng việc gửi duyệt / trả lại đã lưu."""
    try:
        meeting = get_meeting_by_id(meeting_id)
        if submitted:
            notify_minutes_submitted(meeting, user_id)
        else:
            notify_minutes_returned(meeting, user_id, open_count(meeting_id))
    except Exception:
        logger.exception("Không gửi được thông báo duyệt biên bản cuộc họp %s", meeting_id)


@meeting_minutes_bp.route("/<int:meeting_id>/minutes", methods=["GET"])
@jwt_required()
def get_route(meeting_id):
    try:
        data = get_full_minutes(meeting_id, get_current_user_id())
        return jsonify(apiHelper.success(data=data, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_minutes_bp.route("/<int:meeting_id>/minutes", methods=["POST"])
@jwt_required()
def create_route(meeting_id):
    try:
        minutes = create_draft(meeting_id, get_current_user_id())
        _notify(meeting_id, minutes)
        return jsonify(apiHelper.success(data=minutes.to_dict(), status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_minutes_bp.route("/<int:meeting_id>/minutes", methods=["PUT"])
@jwt_required()
def update_route(meeting_id):
    try:
        minutes = update_draft(
            meeting_id, request.form, request.files.get("file"), get_current_user_id()
        )
        _notify(meeting_id, minutes)
        return jsonify(apiHelper.success(data=minutes.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_minutes_bp.route("/<int:meeting_id>/minutes/file", methods=["GET"])
@jwt_required()
def get_file_route(meeting_id):
    try:
        minutes = get_minutes_for_user(meeting_id, get_current_user_id())
        if not minutes.file_path:
            raise ValueError("Biên bản này không có file đính kèm.")
        return send_upload(
            minutes.file_path,
            download_name=display_filename(minutes.file_path),
        )
    except ValueError as ve:
        return apiHelper.error_response(ve, 404)
    except NotFound:
        # send_from_directory không tìm thấy file trên đĩa (đã bị xoá / UPLOAD_DIR sai) — trả 404
        # thay vì để lọt xuống except Exception bên dưới (rơi vào lỗi 500 gây hiểu nhầm là server lỗi).
        return jsonify(apiHelper.error(message="Không tìm thấy file trên máy chủ.", status_code=404)), 404
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_minutes_bp.route("/<int:meeting_id>/minutes/submit", methods=["POST"])
@jwt_required()
def submit_route(meeting_id):
    try:
        uid = get_current_user_id()
        minutes = submit_for_approval(meeting_id, uid)
        _notify(meeting_id, minutes)
        _review_notice(meeting_id, uid, submitted=True)
        return jsonify(apiHelper.success(data=minutes.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_minutes_bp.route("/<int:meeting_id>/minutes/chair-review", methods=["POST"])
@jwt_required()
def chair_review_route(meeting_id):
    try:
        data = request.get_json(silent=True) or {}
        minutes = chair_review(meeting_id, get_current_user_id(), bool(data.get("approved")))
        published_to = (
            [p.user_id for p in list_participants(meeting_id)] if data.get("approved") else None
        )
        _notify(meeting_id, minutes, published_to)
        if not data.get("approved"):
            _review_notice(meeting_id, get_current_user_id(), submitted=False)
        if published_to:
            meeting = get_meeting_by_id(meeting_id)
            # Công bố biên bản = cuộc họp tự chuyển DA_KET_THUC (services/meetingMinutes.chair_review)
            # → phải báo như /end để client ẩn nút "Kết thúc", đổi tab/danh sách ngay.
            status_payload = {"meeting_id": meeting_id, "trang_thai": meeting.trang_thai}
            socketio.emit("meeting_status_changed", status_payload, room=meeting_room_name(meeting_id))
            for user_id in published_to:
                socketio.emit("meeting_status_changed", status_payload, room=user_room_name(user_id))
            broadcast_released(meeting_id)  # cuộc họp vừa kết thúc theo: tắt mọi mic, dừng chia sẻ
            push_to_users(
                published_to,
                "Biên bản đã công bố",
                f'Biên bản cuộc họp "{meeting.tieu_de}" đã được Chủ trì phê duyệt.',
                {"type": "MINUTES_PUBLISHED", "meeting_id": meeting_id},
            )
            # Biên bản đã duyệt: các đoạn có gắn người thành công việc, gửi xuống điện thoại
            try:
                send_task_notices(create_tasks_from_minutes(meeting_id))
            except Exception:
                pass  # đã ghi log; không làm hỏng việc duyệt biên bản
        return jsonify(apiHelper.success(data=minutes.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_minutes_bp.route("/<int:meeting_id>/minutes/editor", methods=["GET"])
@jwt_required()
def editor_get_route(meeting_id):
    try:
        return jsonify(apiHelper.success(data=get_editor(meeting_id, get_current_user_id()), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_minutes_bp.route("/<int:meeting_id>/minutes/editor/import", methods=["POST"])
@jwt_required()
def editor_import_route(meeting_id):
    try:
        body = request.get_json(silent=True) or {}
        data = import_blocks(meeting_id, get_current_user_id(), body.get("source") or "ai")
        socketio.emit(
            "minutes_updated",
            {"meeting_id": meeting_id, "trang_thai": data["minutes_status"]},
            room=meeting_room_name(meeting_id),
        )
        return jsonify(apiHelper.success(data=data, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_minutes_bp.route("/<int:meeting_id>/minutes/editor", methods=["PUT"])
@jwt_required()
def editor_save_route(meeting_id):
    try:
        data = save_blocks(meeting_id, request.get_json(silent=True) or {}, get_current_user_id())
        return jsonify(apiHelper.success(data=data, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_minutes_bp.route("/<int:meeting_id>/minutes/editor/export", methods=["GET"])
@jwt_required()
def editor_export_route(meeting_id):
    """Tải biên bản đang soạn dạng Word (?format=docx) hoặc PDF (?format=pdf), giống trang soạn."""
    try:
        fmt = (request.args.get("format") or "docx").lower()
        content, name, mime = export_minutes(meeting_id, get_current_user_id(), fmt)
        return send_file(io.BytesIO(content), mimetype=mime, as_attachment=True, download_name=name)
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


# ------------------------------------------------------------------ ghi chú trên biên bản (như Word)
@meeting_minutes_bp.route("/<int:meeting_id>/minutes/comments", methods=["POST"])
@jwt_required()
def comment_create_route(meeting_id):
    """Chủ trì / Thư ký ghi chú vào một đoạn: {block_id, noi_dung, trich_dan?} hoặc trả lời {parent_id, noi_dung}."""
    try:
        data = create_comment(meeting_id, get_current_user_id(), request.get_json(silent=True) or {})
        return jsonify(apiHelper.success(data=data, status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_minutes_bp.route("/<int:meeting_id>/minutes/comments/<int:comment_id>", methods=["PATCH"])
@jwt_required()
def comment_update_route(meeting_id, comment_id):
    """{da_xu_ly: true|false} đánh dấu đã sửa / mở lại; {noi_dung} người viết sửa lời ghi chú."""
    try:
        data = update_comment(meeting_id, comment_id, get_current_user_id(), request.get_json(silent=True) or {})
        return jsonify(apiHelper.success(data=data, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_minutes_bp.route("/<int:meeting_id>/minutes/comments/<int:comment_id>", methods=["DELETE"])
@jwt_required()
def comment_delete_route(meeting_id, comment_id):
    try:
        delete_comment(meeting_id, comment_id, get_current_user_id())
        return jsonify(apiHelper.success(data=None, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
