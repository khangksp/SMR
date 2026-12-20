from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required
from werkzeug.exceptions import NotFound

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.FileStorageHelper import display_filename, send_upload
from app.services.agendaItem import (
    add_item,
    delete_item,
    get_item_for_user,
    list_items_for_user,
    update_item,
)

agenda_item_bp = Blueprint("agenda_item", __name__)


@agenda_item_bp.route("/<int:meeting_id>/agenda-items", methods=["GET"])
@jwt_required()
def list_route(meeting_id):
    try:
        items = list_items_for_user(meeting_id, get_current_user_id())
        return jsonify(apiHelper.success(data=[i.to_dict() for i in items], status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@agenda_item_bp.route("/<int:meeting_id>/agenda-items", methods=["POST"])
@jwt_required()
def add_route(meeting_id):
    try:
        item = add_item(
            meeting_id, request.form, request.files.get("file"), get_current_user_id()
        )
        return jsonify(apiHelper.success(data=item.to_dict(), status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@agenda_item_bp.route("/<int:meeting_id>/agenda-items/<int:item_id>", methods=["PUT"])
@jwt_required()
def update_route(meeting_id, item_id):
    try:
        item = update_item(
            meeting_id, item_id, request.form, request.files.get("file"), get_current_user_id()
        )
        return jsonify(apiHelper.success(data=item.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@agenda_item_bp.route("/<int:meeting_id>/agenda-items/<int:item_id>/file", methods=["GET"])
@jwt_required()
def get_file_route(meeting_id, item_id):
    try:
        item = get_item_for_user(meeting_id, item_id, get_current_user_id())
        if not item.file_path:
            raise ValueError("Mục chương trình họp này không có file đính kèm.")
        return send_upload(
            item.file_path,
            download_name=display_filename(item.file_path),
        )
    except ValueError as ve:
        return apiHelper.error_response(ve, 404)
    except NotFound:
        # send_from_directory không tìm thấy file trên đĩa (đã bị xoá / UPLOAD_DIR sai) — trả 404
        # thay vì để lọt xuống except Exception bên dưới (rơi vào lỗi 500 gây hiểu nhầm là server lỗi).
        return jsonify(apiHelper.error(message="Không tìm thấy file trên máy chủ.", status_code=404)), 404
    except Exception as e:
        return apiHelper.error_response(e, 500)


@agenda_item_bp.route("/<int:meeting_id>/agenda-items/<int:item_id>", methods=["DELETE"])
@jwt_required()
def delete_route(meeting_id, item_id):
    try:
        delete_item(meeting_id, item_id, get_current_user_id())
        return jsonify(apiHelper.success(data=None, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
