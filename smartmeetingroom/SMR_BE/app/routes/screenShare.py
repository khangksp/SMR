from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required

from app.extensions import socketio
from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.SocketRoomHelper import meeting_room_name
from app.services.screenShare import get_active_share_for_user, start_share, stop_share

screen_share_bp = Blueprint("screen_share", __name__)


@screen_share_bp.route("/<int:meeting_id>/screen-share", methods=["GET"])
@jwt_required()
def get_route(meeting_id):
    try:
        active = get_active_share_for_user(meeting_id, get_current_user_id())
        return jsonify(apiHelper.success(data=active.to_dict() if active else None, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@screen_share_bp.route("/<int:meeting_id>/screen-share/start", methods=["POST"])
@jwt_required()
def start_route(meeting_id):
    try:
        data = request.get_json(silent=True) or {}
        session_ = start_share(meeting_id, get_current_user_id(), data.get("target_user_id"))
        socketio.emit("screen_share_changed", session_.to_dict(), room=meeting_room_name(meeting_id))
        return jsonify(apiHelper.success(data=session_.to_dict(), status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@screen_share_bp.route("/<int:meeting_id>/screen-share/<int:session_id>/stop", methods=["POST"])
@jwt_required()
def stop_route(meeting_id, session_id):
    try:
        session_ = stop_share(meeting_id, session_id, get_current_user_id())
        socketio.emit("screen_share_changed", session_.to_dict(), room=meeting_room_name(meeting_id))
        return jsonify(apiHelper.success(data=session_.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
