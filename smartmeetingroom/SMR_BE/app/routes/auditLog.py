import io

from flask import Blueprint, jsonify, request, send_file
from flask_jwt_extended import jwt_required

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.PaginationHelper import paginate, parse_pagination
from app.models.enums import VaiTro
from app.services.auditLog import NHOM, _serialize_page, query_logs
from app.services.meetingParticipant import assert_role
from app.services.user import is_room_admin

audit_log_bp = Blueprint("audit_log", __name__)

# Ai xem được nhật ký xử lý của một phiên họp: người điều hành phiên (và quản trị viên hệ thống)
VIEW_ROLES = (VaiTro.CHU_TRI, VaiTro.THU_KY, VaiTro.HO_TRO_DIEU_HANH)


@audit_log_bp.route("/<int:meeting_id>/audit-logs", methods=["GET"])
@jwt_required()
def meeting_audit_logs_route(meeting_id):
    """Nhật ký xử lý phiên họp: mọi thao tác trong cuộc họp này, mới nhất trước."""
    try:
        user_id = get_current_user_id()
        if not is_room_admin(user_id):
            assert_role(meeting_id, user_id, VIEW_ROLES)
        page, page_size = parse_pagination(request.args)
        data = paginate(query_logs(request.args, meeting_id=meeting_id), page, page_size, serialize=lambda x: x)
        data["items"] = [x.to_dict() for x in data["items"]]
        data["nhom"] = NHOM
        return jsonify(apiHelper.success(data=data, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@audit_log_bp.route("/<int:meeting_id>/invitation", methods=["GET"])
@jwt_required()
def invitation_export_route(meeting_id):
    """Tải GIẤY MỜI họp theo mẫu thư mời: ?format=docx|pdf, ?participant_id= để lấy bản riêng một người.
    (Đặt chung blueprint với nhật ký cho gọn — cùng là "văn bản, hồ sơ của phiên họp".)"""
    from app.services.invitation import export_invitation

    try:
        fmt = (request.args.get("format") or "docx").lower()
        pid = request.args.get("participant_id")
        try:
            pid = int(pid) if pid else None
        except ValueError:
            raise ValueError("participant_id phải là số.")
        content, name, mime = export_invitation(meeting_id, get_current_user_id(), fmt, pid)
        return send_file(io.BytesIO(content), mimetype=mime, as_attachment=True, download_name=name)
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
