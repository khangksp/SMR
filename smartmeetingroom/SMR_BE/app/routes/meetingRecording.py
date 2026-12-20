from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required
from werkzeug.exceptions import NotFound

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.FileStorageHelper import display_filename, send_upload
from app.services.aiMeeting import queue_transcription
from app.services.meetingRecording import (
    list_recordings_of_request,
    get_recording_for_user,
    list_recordings_for_user,
    upload_recording,
)

meeting_recording_bp = Blueprint("meeting_recording", __name__)


@meeting_recording_bp.route("/<int:meeting_id>/recordings", methods=["GET"])
@jwt_required()
def list_route(meeting_id):
    try:
        recordings = list_recordings_for_user(meeting_id, get_current_user_id())
        return jsonify(apiHelper.success(data=[r.to_dict() for r in recordings], status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_recording_bp.route("/<int:meeting_id>/recordings/<int:recording_id>/file", methods=["GET"])
@jwt_required()
def get_file_route(meeting_id, recording_id):
    try:
        recording = get_recording_for_user(meeting_id, recording_id, get_current_user_id())
        return send_upload(
            recording.file_path,
            download_name=display_filename(recording.file_path),
        )
    except ValueError as ve:
        return apiHelper.error_response(ve, 404)
    except NotFound:
        return jsonify(apiHelper.error(message="Không tìm thấy file trên máy chủ.", status_code=404)), 404
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_recording_bp.route(
    "/<int:meeting_id>/speaking-requests/<int:request_id>/recordings", methods=["GET"]
)
@jwt_required()
def list_of_request_route(meeting_id, request_id):
    """Các đoạn ghi âm + văn bản STT của MỘT lượt phát biểu."""
    try:
        items = list_recordings_of_request(meeting_id, request_id, get_current_user_id())
        return jsonify(apiHelper.success(data=[r.to_dict() for r in items], status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_recording_bp.route("/<int:meeting_id>/recordings", methods=["POST"])
@jwt_required()
def upload_route(meeting_id):
    try:
        recording = upload_recording(
            meeting_id, request.form, request.files.get("file"), get_current_user_id()
        )
        if getattr(recording, "reused_existing", False):
            # Lượt này đã có bản ghi từ thiết bị khác của cùng người — trả lại bản đó, không gửi AI.
            return jsonify(apiHelper.success(data=recording.to_dict(), status_code=200)), 200
        # Gửi nền sang AI Meeting (STT) như 1 lượt nói của người ghi — không chặn phản hồi upload.
        queue_transcription(recording)
        return jsonify(apiHelper.success(data=recording.to_dict(), status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
