from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required

from app.extensions import socketio
from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.SocketRoomHelper import meeting_room_name
from app.services.opinion import create_opinion, list_for_meeting

opinion_bp = Blueprint("opinion", __name__)


@opinion_bp.route("/<int:meeting_id>/opinions", methods=["GET"])
@jwt_required()
def list_route(meeting_id):
    try:
        opinions = list_for_meeting(meeting_id, get_current_user_id())
        return jsonify(apiHelper.success(data=[o.to_dict() for o in opinions], status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@opinion_bp.route("/<int:meeting_id>/opinions", methods=["POST"])
@jwt_required()
def create_route(meeting_id):
    try:
        opinion = create_opinion(meeting_id, request.get_json(silent=True) or {}, get_current_user_id())
        # Mọi người đang mở trang cuộc họp thấy ý kiến mới ngay, không phải F5.
        socketio.emit("opinion_updated", {"meeting_id": meeting_id}, room=meeting_room_name(meeting_id))
        return jsonify(apiHelper.success(data=opinion.to_dict(), status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
