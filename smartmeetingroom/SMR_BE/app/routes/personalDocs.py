"""Kho tài liệu cá nhân: /api/v1/personal-docs — mọi route chỉ thao tác trên kho của chính người gọi."""

import mimetypes
import os

from flask import Blueprint, jsonify, request, send_file
from flask_jwt_extended import jwt_required
from werkzeug.exceptions import NotFound

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.FileStorageHelper import get_absolute_path, send_upload
from app.services import personalDocs as svc
from app.services.documentPreview import pdf_for_file

personal_docs_bp = Blueprint("personal_docs", __name__)


def _run(fn, *args, status=200):
    try:
        return jsonify(apiHelper.success(data=fn(*args), status_code=status)), status
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@personal_docs_bp.route("", methods=["GET"])
@jwt_required()
def list_route():
    return _run(svc.list_docs, get_current_user_id(), request.args.get("q"))


@personal_docs_bp.route("", methods=["POST"])
@jwt_required()
def upload_route():
    return _run(svc.upload, get_current_user_id(), request.form, request.files.get("file"), status=201)


@personal_docs_bp.route("/<int:doc_id>", methods=["PATCH"])
@jwt_required()
def rename_route(doc_id):
    return _run(svc.rename, get_current_user_id(), doc_id, request.get_json(silent=True))


@personal_docs_bp.route("/<int:doc_id>", methods=["DELETE"])
@jwt_required()
def delete_route(doc_id):
    return _run(svc.delete, get_current_user_id(), doc_id)


@personal_docs_bp.route("/from-meeting", methods=["POST"])
@jwt_required()
def save_from_meeting_route():
    """Lưu tài liệu cuộc họp {meeting_id, document_id} về kho của mình."""
    return _run(svc.save_from_meeting, get_current_user_id(), request.get_json(silent=True), status=201)


@personal_docs_bp.route("/<int:doc_id>/file", methods=["GET"])
@jwt_required()
def file_route(doc_id):
    try:
        doc = svc.get_doc(get_current_user_id(), doc_id)
        return send_upload(doc.file_path, download_name=doc.ten_file)
    except ValueError as ve:
        return apiHelper.error_response(ve, 404)
    except NotFound:
        return jsonify(apiHelper.error(message="Không tìm thấy file trên máy chủ.", status_code=404)), 404
    except Exception as e:
        return apiHelper.error_response(e, 500)


@personal_docs_bp.route("/<int:doc_id>/preview", methods=["GET"])
@jwt_required()
def preview_route(doc_id):
    """Xem ngay trên trình duyệt: ảnh gửi thẳng, PDF gửi thẳng, Word/ODT/RTF chuyển sang PDF (lưu sẵn).
    Bảng tính, trình chiếu... trả 400 kèm lời nhắn tải về."""
    try:
        doc = svc.get_doc(get_current_user_id(), doc_id)
        if svc.is_image(doc):
            path = get_absolute_path(doc.file_path)
            if not os.path.exists(path):
                raise ValueError("Không tìm thấy file trên máy chủ.")
            return send_file(path, mimetype=mimetypes.guess_type(doc.ten_file)[0] or "image/png", conditional=True)
        path = pdf_for_file(doc.file_path, svc.preview_cache_name(doc))
        return send_file(path, mimetype="application/pdf", conditional=True)
    except ValueError as ve:
        return apiHelper.error_response(ve, 404 if "Không tìm thấy" in str(ve) else 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
