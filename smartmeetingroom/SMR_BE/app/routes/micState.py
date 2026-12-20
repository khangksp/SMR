from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required

from app.extensions import socketio
from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.SocketRoomHelper import meeting_room_name
from app.services.micState import list_mic_states_for_user, set_mic_state

mic_state_bp = Blueprint("mic_state", __name__)


@mic_state_bp.route("/<int:meeting_id>/mic-states", methods=["GET"])
@jwt_required()
def list_route(meeting_id):
    try:
        states = list_mic_states_for_user(meeting_id, get_current_user_id())
        return jsonify(apiHelper.success(data=states, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@mic_state_bp.route("/<int:meeting_id>/mic-states", methods=["PUT"])
@jwt_required()
def set_route(meeting_id):
    try:
        data = request.get_json(silent=True) or {}
        current_user_id = get_current_user_id()
        target_user_id = data.get("target_user_id") or current_user_id
        state = set_mic_state(meeting_id, target_user_id, bool(data.get("is_muted", True)), current_user_id)
        socketio.emit("mic_state_changed", state.to_dict(), room=meeting_room_name(meeting_id))
        return jsonify(apiHelper.success(data=state.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
