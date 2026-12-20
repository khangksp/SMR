from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.services.documentInk import list_ink, save_page_ink
from app.services.personalNote import create_note, delete_note, list_my_notes, update_note

personal_note_bp = Blueprint("personal_note", __name__)


@personal_note_bp.route("/<int:meeting_id>/notes", methods=["GET"])
@jwt_required()
def list_route(meeting_id):
    try:
        document_id = request.args.get("document_id", type=int)
        notes = list_my_notes(meeting_id, get_current_user_id(), document_id=document_id)
        return jsonify(apiHelper.success(data=[n.to_dict() for n in notes], status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@personal_note_bp.route("/<int:meeting_id>/notes", methods=["POST"])
@jwt_required()
def create_route(meeting_id):
    try:
        note = create_note(meeting_id, request.get_json(silent=True) or {}, get_current_user_id())
        return jsonify(apiHelper.success(data=note.to_dict(), status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@personal_note_bp.route("/<int:meeting_id>/notes/<int:note_id>", methods=["PUT"])
@jwt_required()
def update_route(meeting_id, note_id):
    try:
        note = update_note(note_id, request.get_json(silent=True) or {}, get_current_user_id())
        return jsonify(apiHelper.success(data=note.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@personal_note_bp.route("/<int:meeting_id>/notes/<int:note_id>", methods=["DELETE"])
@jwt_required()
def delete_route(meeting_id, note_id):
    try:
        delete_note(note_id, get_current_user_id())
        return jsonify(apiHelper.success(data=None, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


# ------------------------------------------------------------------ nét vẽ tay / tô sáng trên PDF (app)
@personal_note_bp.route("/<int:meeting_id>/documents/<int:document_id>/ink", methods=["GET"])
@jwt_required()
def list_ink_route(meeting_id, document_id):
    """Nét vẽ của chính mình trên phiên bản hiện tại của tài liệu, theo từng trang."""
    try:
        return jsonify(apiHelper.success(data=list_ink(meeting_id, document_id, get_current_user_id()), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@personal_note_bp.route("/<int:meeting_id>/documents/<int:document_id>/ink/<int:page_number>", methods=["PUT"])
@jwt_required()
def save_ink_route(meeting_id, document_id, page_number):
    """Ghi đè toàn bộ nét của 1 trang: {"strokes": [...]} — rỗng là xoá hết nét trang đó."""
    try:
        page = save_page_ink(meeting_id, document_id, page_number, request.get_json(silent=True) or {}, get_current_user_id())
        return jsonify(apiHelper.success(data=page, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
