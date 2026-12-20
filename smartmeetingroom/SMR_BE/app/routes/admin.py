import io

from flask import Blueprint, jsonify, request, send_file
from flask_jwt_extended import jwt_required

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.PaginationHelper import paginate, parse_pagination
from app.services.admin import (
    assert_admin,
    create_don_vi,
    delete_don_vi,
    list_admins,
    list_don_vi_admin,
    list_users,
    overview,
    set_admin,
    set_unit_head,
    update_don_vi,
    update_user,
)
from app.services.auditLog import NHOM, _serialize_page, query_logs
from app.services.invitation import preview_invitation, save_template, template_payload

admin_bp = Blueprint("admin", __name__)


@admin_bp.route("/admins", methods=["GET"])
@jwt_required()
def list_admins_route():
    try:
        return jsonify(apiHelper.success(data=list_admins(get_current_user_id()), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@admin_bp.route("/admins/<int:user_id>", methods=["PUT"])
@jwt_required()
def add_admin_route(user_id):
    try:
        return jsonify(apiHelper.success(data=set_admin(get_current_user_id(), user_id, True), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@admin_bp.route("/admins/<int:user_id>", methods=["DELETE"])
@jwt_required()
def remove_admin_route(user_id):
    try:
        return jsonify(apiHelper.success(data=set_admin(get_current_user_id(), user_id, False), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@admin_bp.route("/don-vi/<int:don_vi_id>/head", methods=["PUT"])
@jwt_required()
def set_unit_head_route(don_vi_id):
    try:
        data = request.get_json(silent=True) or {}
        don_vi = set_unit_head(get_current_user_id(), don_vi_id, data.get("user_id"))
        return jsonify(apiHelper.success(data=don_vi.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


def _run(fn, *args, status=200):
    """Khung chung của các route quản trị: ValueError/AppError → 400 (hoặc mã riêng), lỗi khác → 500."""
    try:
        return jsonify(apiHelper.success(data=fn(*args), status_code=status)), status
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@admin_bp.route("/overview", methods=["GET"])
@jwt_required()
def overview_route():
    return _run(overview, get_current_user_id())


@admin_bp.route("/users", methods=["GET"])
@jwt_required()
def list_users_route():
    return _run(list_users, get_current_user_id(), request.args)


@admin_bp.route("/users/<int:user_id>", methods=["PATCH"])
@jwt_required()
def update_user_route(user_id):
    return _run(update_user, get_current_user_id(), user_id, request.get_json(silent=True) or {})


@admin_bp.route("/don-vi", methods=["GET"])
@jwt_required()
def list_don_vi_route():
    return _run(list_don_vi_admin, get_current_user_id())


@admin_bp.route("/don-vi", methods=["POST"])
@jwt_required()
def create_don_vi_route():
    return _run(create_don_vi, get_current_user_id(), request.get_json(silent=True) or {}, status=201)


@admin_bp.route("/don-vi/<int:don_vi_id>", methods=["PATCH"])
@jwt_required()
def update_don_vi_route(don_vi_id):
    return _run(update_don_vi, get_current_user_id(), don_vi_id, request.get_json(silent=True) or {})


@admin_bp.route("/don-vi/<int:don_vi_id>", methods=["DELETE"])
@jwt_required()
def delete_don_vi_route(don_vi_id):
    return _run(delete_don_vi, get_current_user_id(), don_vi_id)


def _audit_logs(current_user_id, args):
    assert_admin(current_user_id)
    page, page_size = parse_pagination(args)
    data = paginate(query_logs(args), page, page_size, serialize=lambda x: x)
    data["items"] = _serialize_page(data["items"])
    data["nhom"] = NHOM
    return data


@admin_bp.route("/audit-logs", methods=["GET"])
@jwt_required()
def audit_logs_route():
    """Nhật ký hệ thống: mọi thao tác thay đổi dữ liệu, lọc theo nhóm / người / cuộc họp / khoảng ngày."""
    return _run(_audit_logs, get_current_user_id(), request.args)


@admin_bp.route("/audit-logs/export", methods=["GET"])
@jwt_required()
def audit_logs_export_route():
    """Nhật ký hệ thống ra Excel theo bộ lọc đang xem. Thao tác này được ghi nhật ký và gửi cảnh báo."""
    from app.services.auditLog import export_logs_xlsx

    try:
        assert_admin(get_current_user_id())
        content, name = export_logs_xlsx(request.args)
        return send_file(
            io.BytesIO(content),
            mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            as_attachment=True,
            download_name=name,
        )
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


def _template(current_user_id):
    assert_admin(current_user_id)
    return template_payload()


@admin_bp.route("/invitation-template", methods=["GET"])
@jwt_required()
def get_invitation_template_route():
    """Mẫu thư mời đang dùng + giá trị mặc định (để nút "Khôi phục mặc định")."""
    return _run(_template, get_current_user_id())


@admin_bp.route("/invitation-template", methods=["PUT"])
@jwt_required()
def save_invitation_template_route():
    return _run(save_template, get_current_user_id(), request.get_json(silent=True) or {})


@admin_bp.route("/invitation-template/preview", methods=["POST"])
@jwt_required()
def preview_invitation_template_route():
    """Xem thử mẫu (kể cả chưa lưu) trên một cuộc họp mẫu: ?format=pdf|docx, thân = các trường của mẫu."""
    try:
        fmt = (request.args.get("format") or "pdf").lower()
        content, name, mime = preview_invitation(get_current_user_id(), request.get_json(silent=True) or {}, fmt)
        return send_file(io.BytesIO(content), mimetype=mime, as_attachment=False, download_name=name)
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


# ---------------- Truy cập: ai đang dùng, đăng nhập, phiên truy cập, máy chủ (services/accessLog.py) ----------------


def _access_summary(current_user_id, args):
    from app.services.accessLog import summary

    assert_admin(current_user_id)
    try:
        days = int(args.get("days", 7))
    except ValueError:
        raise ValueError("days phải là số.")
    return summary(days)


def _access_server(current_user_id):
    from app.services.accessLog import server_stats

    assert_admin(current_user_id)
    return server_stats()


def _access_logins(current_user_id, args):
    from app.services.accessLog import query_logins, serialize_logins

    assert_admin(current_user_id)
    page, page_size = parse_pagination(args)
    data = paginate(query_logins(args), page, page_size, serialize=lambda x: x)
    data["items"] = serialize_logins(data["items"])
    return data


def _access_sessions(current_user_id, args):
    from app.services.accessLog import query_sessions, serialize_sessions

    assert_admin(current_user_id)
    page, page_size = parse_pagination(args)
    data = paginate(query_sessions(args), page, page_size, serialize=lambda x: x)
    data["items"] = serialize_sessions(data["items"])
    return data


@admin_bp.route("/access/summary", methods=["GET"])
@jwt_required()
def access_summary_route():
    """Tổng quan truy cập trong ?days= ngày gần nhất (1–90): đang trực tuyến, theo ngày, giờ cao điểm, thiết bị..."""
    return _run(_access_summary, get_current_user_id(), request.args)


@admin_bp.route("/access/server", methods=["GET"])
@jwt_required()
def access_server_route():
    """Tình trạng máy chủ từ lúc khởi động: số yêu cầu mỗi phút, thời gian xử lý, lỗi, dung lượng lưu trữ."""
    return _run(_access_server, get_current_user_id())


@admin_bp.route("/access/logins", methods=["GET"])
@jwt_required()
def access_logins_route():
    """Lịch sử đăng nhập: ?q=&ket_qua=ok|fail&client=web|app&tu_ngay=&den_ngay=&page=."""
    return _run(_access_logins, get_current_user_id(), request.args)


@admin_bp.route("/access/sessions", methods=["GET"])
@jwt_required()
def access_sessions_route():
    """Phiên truy cập: ?q=&client=&user_id=&tu_ngay=&den_ngay=&page=."""
    return _run(_access_sessions, get_current_user_id(), request.args)
