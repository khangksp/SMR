from flask import Blueprint, jsonify
from flask_jwt_extended import jwt_required

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.services.meetingLookup import get_meeting_summary

meeting_lookup_bp = Blueprint("meeting_lookup", __name__)


@meeting_lookup_bp.route("/<int:meeting_id>/summary", methods=["GET"])
@jwt_required()
def summary_route(meeting_id):
    try:
        summary = get_meeting_summary(meeting_id, get_current_user_id())
        return jsonify(apiHelper.success(data=summary, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
