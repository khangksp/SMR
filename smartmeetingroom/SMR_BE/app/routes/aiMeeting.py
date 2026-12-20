"""Tab "AI Meeting" của cuộc họp: trạng thái tích hợp, transcript, dự thảo biên bản từ AI, nhiệm vụ
BCTM đã chốt (RACI), gửi lại bản ghi sang STT. Xem services/aiMeeting.py."""

from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required

from app.extensions import socketio
from app.helpers.AIMeetingClient import AIMeetingError
from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.SocketRoomHelper import meeting_room_name
from app.services.aiMeeting import (
    create_ai_minutes_draft,
    get_ai_status,
    get_bctm_tasks,
    get_transcript,
    retranscribe,
)

ai_meeting_bp = Blueprint("ai_meeting", __name__)


def _ai_error(e):
    """AIMeetingError → status thật của dịch vụ ngoài (404 chưa có dữ liệu, 502/504 không tới được)."""
    return jsonify(apiHelper.error(message=str(e), status_code=e.http_status)), e.http_status


@ai_meeting_bp.route("/<int:meeting_id>/ai/status", methods=["GET"])
@jwt_required()
def status_route(meeting_id):
    try:
        return jsonify(apiHelper.success(data=get_ai_status(meeting_id, get_current_user_id()), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@ai_meeting_bp.route("/<int:meeting_id>/ai/transcript", methods=["GET"])
@jwt_required()
def transcript_route(meeting_id):
    try:
        text = get_transcript(meeting_id, get_current_user_id())
        return jsonify(apiHelper.success(data={"text": text}, status_code=200)), 200
    except AIMeetingError as e:
        return _ai_error(e)
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@ai_meeting_bp.route("/<int:meeting_id>/ai/minutes-draft", methods=["POST"])
@jwt_required()
def minutes_draft_route(meeting_id):
    try:
        minutes, docx_error = create_ai_minutes_draft(meeting_id, get_current_user_id())
        socketio.emit(
            "minutes_updated", {"meeting_id": meeting_id, "trang_thai": minutes.trang_thai}, room=meeting_room_name(meeting_id)
        )
        data = minutes.to_dict()
        data["ai_docx_error"] = docx_error
        return jsonify(apiHelper.success(data=data, status_code=200)), 200
    except AIMeetingError as e:
        return _ai_error(e)
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@ai_meeting_bp.route("/<int:meeting_id>/ai/tasks", methods=["GET"])
@jwt_required()
def tasks_route(meeting_id):
    try:
        return jsonify(apiHelper.success(data=get_bctm_tasks(meeting_id, get_current_user_id()), status_code=200)), 200
    except AIMeetingError as e:
        return _ai_error(e)
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@ai_meeting_bp.route("/<int:meeting_id>/recordings/<int:recording_id>/transcribe", methods=["POST"])
@jwt_required()
def transcribe_route(meeting_id, recording_id):
    try:
        recording = retranscribe(meeting_id, recording_id, get_current_user_id())
        return jsonify(apiHelper.success(data=recording.to_dict(), status_code=202)), 202
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
