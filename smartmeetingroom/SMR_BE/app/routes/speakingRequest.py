from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.FloorBroadcast import broadcast_queue
from app.services.speakingRequest import cancel, decide, list_queue_for_user, mark_spoken, queue_dicts, register

speaking_request_bp = Blueprint("speaking_request", __name__)


@speaking_request_bp.route("/<int:meeting_id>/speaking-requests", methods=["GET"])
@jwt_required()
def list_route(meeting_id):
    try:
        list_queue_for_user(meeting_id, get_current_user_id())  # kiểm quyền xem
        return jsonify(apiHelper.success(data=queue_dicts(meeting_id), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@speaking_request_bp.route("/<int:meeting_id>/speaking-requests", methods=["POST"])
@jwt_required()
def register_route(meeting_id):
    try:
        request_ = register(meeting_id, get_current_user_id())
        broadcast_queue(meeting_id)
        return jsonify(apiHelper.success(data=request_.to_dict(), status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@speaking_request_bp.route(
    "/<int:meeting_id>/speaking-requests/<int:request_id>/cancel", methods=["POST"]
)
@jwt_required()
def cancel_route(meeting_id, request_id):
    try:
        request_ = cancel(meeting_id, request_id, get_current_user_id())
        broadcast_queue(meeting_id)
        return jsonify(apiHelper.success(data=request_.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@speaking_request_bp.route(
    "/<int:meeting_id>/speaking-requests/<int:request_id>/decide", methods=["POST"]
)
@jwt_required()
def decide_route(meeting_id, request_id):
    try:
        data = request.get_json(silent=True) or {}
        request_ = decide(meeting_id, request_id, get_current_user_id(), bool(data.get("approved")))
        broadcast_queue(meeting_id)
        return jsonify(apiHelper.success(data=request_.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@speaking_request_bp.route(
    "/<int:meeting_id>/speaking-requests/<int:request_id>/mark-spoken", methods=["POST"]
)
@jwt_required()
def mark_spoken_route(meeting_id, request_id):
    try:
        request_ = mark_spoken(meeting_id, request_id, get_current_user_id())
        broadcast_queue(meeting_id)
        return jsonify(apiHelper.success(data=request_.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
