from flask import Blueprint, jsonify, request, send_file
from flask_jwt_extended import jwt_required
from werkzeug.exceptions import NotFound

from app.extensions import socketio
from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.FileStorageHelper import display_filename, send_upload
from app.helpers.SocketRoomHelper import meeting_room_name
from app.services.document import (
    attach_personal_document,
    chair_force_finalize,
    chair_review,
    final_approve,
    get_document_for_user,
    get_document_version_for_user,
    get_feedback_for_user,
    list_documents_for_user,
    revise_document,
    submit_feedback,
    submit_for_chair_review,
    upload_document,
)
from app.services.documentPreview import list_readers, preview_pdf_path, set_reading

document_bp = Blueprint("document", __name__)


def _notify(meeting_id, document):
    """Tài liệu thêm mới / đổi trạng thái / có góp ý / có bản mới → mọi người đang mở cuộc họp tải
    lại danh sách tài liệu (không gửi nội dung vì góp ý/bản nháp hiển thị khác nhau theo vai trò)."""
    socketio.emit(
        "document_updated",
        {"meeting_id": meeting_id, "document_id": document.id, "trang_thai": document.trang_thai},
        room=meeting_room_name(meeting_id),
    )


@document_bp.route("/<int:meeting_id>/documents", methods=["GET"])
@jwt_required()
def list_route(meeting_id):
    try:
        documents = list_documents_for_user(meeting_id, get_current_user_id())
        return jsonify(apiHelper.success(data=[d.to_dict() for d in documents], status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@document_bp.route("/<int:meeting_id>/documents", methods=["POST"])
@jwt_required()
def upload_route(meeting_id):
    try:
        document = upload_document(
            meeting_id, request.form, request.files.get("file"), get_current_user_id()
        )
        _notify(meeting_id, document)
        return jsonify(apiHelper.success(data=document.to_dict(), status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@document_bp.route("/<int:meeting_id>/documents/from-personal", methods=["POST"])
@jwt_required()
def attach_personal_route(meeting_id):
    """Thư ký đưa tài liệu từ kho cá nhân vào cuộc họp: {personal_doc_id, tieu_de?}."""
    try:
        document = attach_personal_document(meeting_id, request.get_json(silent=True), get_current_user_id())
        _notify(meeting_id, document)
        return jsonify(apiHelper.success(data=document.to_dict(), status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@document_bp.route("/<int:meeting_id>/documents/<int:document_id>", methods=["GET"])
@jwt_required()
def get_route(meeting_id, document_id):
    try:
        document = get_document_for_user(meeting_id, document_id, get_current_user_id())
        return jsonify(apiHelper.success(data=document.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 404)
    except NotFound:
        # send_from_directory không tìm thấy file trên đĩa (đã bị xoá / UPLOAD_DIR sai) — trả 404
        # thay vì để lọt xuống except Exception bên dưới (rơi vào lỗi 500 gây hiểu nhầm là server lỗi).
        return jsonify(apiHelper.error(message="Không tìm thấy file trên máy chủ.", status_code=404)), 404
    except Exception as e:
        return apiHelper.error_response(e, 500)


@document_bp.route("/<int:meeting_id>/documents/<int:document_id>/file", methods=["GET"])
@jwt_required()
def get_file_route(meeting_id, document_id):
    try:
        document = get_document_for_user(meeting_id, document_id, get_current_user_id())
        return send_upload(
            document.file_path,
            download_name=display_filename(document.file_path),
        )
    except ValueError as ve:
        return apiHelper.error_response(ve, 404)
    except NotFound:
        # send_from_directory không tìm thấy file trên đĩa (đã bị xoá / UPLOAD_DIR sai) — trả 404
        # thay vì để lọt xuống except Exception bên dưới (rơi vào lỗi 500 gây hiểu nhầm là server lỗi).
        return jsonify(apiHelper.error(message="Không tìm thấy file trên máy chủ.", status_code=404)), 404
    except Exception as e:
        return apiHelper.error_response(e, 500)


@document_bp.route("/<int:meeting_id>/documents/<int:document_id>/preview", methods=["GET"])
@jwt_required()
def preview_route(meeting_id, document_id):
    """Bản PDF để XEM ngay trong phiên họp: PDF gửi thẳng, Word/ODT/RTF chuyển sang PDF (lưu sẵn theo phiên
    bản). Định dạng khác trả 400 kèm lời nhắn tải về."""
    try:
        document = get_document_for_user(meeting_id, document_id, get_current_user_id())
        return send_file(preview_pdf_path(document), mimetype="application/pdf", conditional=True)
    except ValueError as ve:
        return apiHelper.error_response(ve, 404)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@document_bp.route("/<int:meeting_id>/reading", methods=["GET"])
@jwt_required()
def readers_route(meeting_id):
    """Ai đang mở đọc tài liệu trong phiên họp (để nhân vật 3D của họ cầm sách)."""
    try:
        from app.services.meetingParticipant import assert_participant

        assert_participant(meeting_id, get_current_user_id())
        return jsonify(apiHelper.success(data=list_readers(meeting_id), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@document_bp.route("/<int:meeting_id>/reading", methods=["POST"])
@jwt_required()
def set_reading_route(meeting_id):
    """Báo đang cầm tài liệu: {reading, document_id (0 = chương trình họp), mode: doc|peek, trang}; reading
    false = đã đặt xuống. Trình duyệt báo lại mỗi ~40 giây khi còn mở; quá 90 giây không báo thì coi như đã
    đặt xuống. Đổi trang / đổi chế độ thì mọi người trong phòng nhận `reading_updated` ngay."""
    try:
        body = request.get_json(silent=True) or {}
        readers, changed = set_reading(
            meeting_id,
            get_current_user_id(),
            body.get("document_id"),
            reading=body.get("reading"),
            mode=body.get("mode") or "doc",
            trang=body.get("trang") or 1,
        )
        if changed:
            socketio.emit(
                "reading_updated",
                {"meeting_id": meeting_id, "readers": readers},
                room=meeting_room_name(meeting_id),
            )
        return jsonify(apiHelper.success(data=readers, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@document_bp.route(
    "/<int:meeting_id>/documents/<int:document_id>/versions/<int:version_id>/file", methods=["GET"]
)
@jwt_required()
def get_version_file_route(meeting_id, document_id, version_id):
    try:
        version = get_document_version_for_user(
            meeting_id, document_id, version_id, get_current_user_id()
        )
        return send_upload(
            version.file_path,
            download_name=display_filename(version.file_path),
        )
    except ValueError as ve:
        return apiHelper.error_response(ve, 404)
    except NotFound:
        # send_from_directory không tìm thấy file trên đĩa (đã bị xoá / UPLOAD_DIR sai) — trả 404
        # thay vì để lọt xuống except Exception bên dưới (rơi vào lỗi 500 gây hiểu nhầm là server lỗi).
        return jsonify(apiHelper.error(message="Không tìm thấy file trên máy chủ.", status_code=404)), 404
    except Exception as e:
        return apiHelper.error_response(e, 500)


@document_bp.route(
    "/<int:meeting_id>/documents/<int:document_id>/feedback/<int:feedback_id>/file", methods=["GET"]
)
@jwt_required()
def get_feedback_file_route(meeting_id, document_id, feedback_id):
    try:
        feedback = get_feedback_for_user(meeting_id, document_id, feedback_id, get_current_user_id())
        if not feedback.file_path:
            raise ValueError("Góp ý này không có file đính kèm.")
        return send_upload(
            feedback.file_path,
            download_name=display_filename(feedback.file_path),
        )
    except ValueError as ve:
        return apiHelper.error_response(ve, 404)
    except NotFound:
        # send_from_directory không tìm thấy file trên đĩa (đã bị xoá / UPLOAD_DIR sai) — trả 404
        # thay vì để lọt xuống except Exception bên dưới (rơi vào lỗi 500 gây hiểu nhầm là server lỗi).
        return jsonify(apiHelper.error(message="Không tìm thấy file trên máy chủ.", status_code=404)), 404
    except Exception as e:
        return apiHelper.error_response(e, 500)


@document_bp.route("/<int:meeting_id>/documents/<int:document_id>/submit", methods=["POST"])
@jwt_required()
def submit_route(meeting_id, document_id):
    try:
        data = request.get_json(silent=True) or {}
        document = submit_for_chair_review(meeting_id, document_id, get_current_user_id(), data.get("ghi_chu"))
        _notify(meeting_id, document)
        return jsonify(apiHelper.success(data=document.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@document_bp.route("/<int:meeting_id>/documents/<int:document_id>/chair-review", methods=["POST"])
@jwt_required()
def chair_review_route(meeting_id, document_id):
    try:
        data = request.get_json(silent=True) or {}
        document = chair_review(
            meeting_id,
            document_id,
            get_current_user_id(),
            bool(data.get("approved")),
            data.get("comment"),
            bool(data.get("skip_consultation")),
        )
        _notify(meeting_id, document)
        return jsonify(apiHelper.success(data=document.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@document_bp.route("/<int:meeting_id>/documents/<int:document_id>/force-finalize", methods=["POST"])
@jwt_required()
def force_finalize_route(meeting_id, document_id):
    try:
        document = chair_force_finalize(meeting_id, document_id, get_current_user_id())
        _notify(meeting_id, document)
        return jsonify(apiHelper.success(data=document.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@document_bp.route("/<int:meeting_id>/documents/<int:document_id>/feedback", methods=["POST"])
@jwt_required()
def feedback_route(meeting_id, document_id):
    try:
        feedback = submit_feedback(
            meeting_id, document_id, request.form, request.files.get("file"), get_current_user_id()
        )
        _notify(meeting_id, get_document_for_user(meeting_id, document_id, get_current_user_id()))
        return jsonify(apiHelper.success(data=feedback.to_dict(), status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@document_bp.route("/<int:meeting_id>/documents/<int:document_id>/revise", methods=["POST"])
@jwt_required()
def revise_route(meeting_id, document_id):
    try:
        document = revise_document(
            meeting_id, document_id, request.form, request.files.get("file"), get_current_user_id()
        )
        _notify(meeting_id, document)
        return jsonify(apiHelper.success(data=document.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@document_bp.route("/<int:meeting_id>/documents/<int:document_id>/final-approve", methods=["POST"])
@jwt_required()
def final_approve_route(meeting_id, document_id):
    try:
        data = request.get_json(silent=True) or {}
        document = final_approve(meeting_id, document_id, get_current_user_id(), data.get("comment"))
        _notify(meeting_id, document)
        return jsonify(apiHelper.success(data=document.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
