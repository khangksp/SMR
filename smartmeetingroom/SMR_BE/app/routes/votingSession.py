from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required

from app.extensions import socketio
from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.SocketRoomHelper import meeting_room_name
from app.services.votingSession import (
    cast_vote,
    close_session,
    create_session,
    get_results,
    get_results_for_user,
    list_sessions_for_user,
)

voting_session_bp = Blueprint("voting_session", __name__)


@voting_session_bp.route("/<int:meeting_id>/voting-sessions", methods=["GET"])
@jwt_required()
def list_route(meeting_id):
    try:
        sessions = list_sessions_for_user(meeting_id, get_current_user_id())
        return jsonify(apiHelper.success(data=[s.to_dict() for s in sessions], status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@voting_session_bp.route("/<int:meeting_id>/voting-sessions", methods=["POST"])
@jwt_required()
def create_route(meeting_id):
    try:
        session_ = create_session(meeting_id, request.get_json(silent=True) or {}, get_current_user_id())
        socketio.emit("voting_started", session_.to_dict(), room=meeting_room_name(meeting_id))
        return jsonify(apiHelper.success(data=session_.to_dict(), status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@voting_session_bp.route("/<int:meeting_id>/voting-sessions/<int:session_id>/results", methods=["GET"])
@jwt_required()
def results_route(meeting_id, session_id):
    try:
        results = get_results_for_user(meeting_id, session_id, get_current_user_id())
        return jsonify(apiHelper.success(data=results, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 404)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@voting_session_bp.route("/<int:meeting_id>/voting-sessions/<int:session_id>/vote", methods=["POST"])
@jwt_required()
def vote_route(meeting_id, session_id):
    try:
        data = request.get_json(silent=True) or {}
        cast_vote(meeting_id, session_id, get_current_user_id(), data.get("lua_chon"))
        results = get_results(meeting_id, session_id)
        socketio.emit("voting_results_updated", results, room=meeting_room_name(meeting_id))
        return jsonify(apiHelper.success(data=results, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@voting_session_bp.route("/<int:meeting_id>/voting-sessions/<int:session_id>/close", methods=["POST"])
@jwt_required()
def close_route(meeting_id, session_id):
    try:
        close_session(meeting_id, session_id, get_current_user_id())
        results = get_results(meeting_id, session_id)
        socketio.emit("voting_closed", results, room=meeting_room_name(meeting_id))
        return jsonify(apiHelper.success(data=results, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
