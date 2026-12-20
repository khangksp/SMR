"""Quản trị → Sao lưu: bản sao lưu CSDL (xem, sao lưu ngay, tải, xoá, khôi phục) + nhật ký máy chủ web (nginx).

Việc thật do container khác làm (ops/backup.sh, gateway) — ở đây chỉ đọc thư mục dùng chung và ghi yêu cầu, xem
services/opsFiles.py.
"""

from flask import Blueprint, jsonify, request, send_file
from flask_jwt_extended import jwt_required

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.services import opsFiles, opsSettings
from app.services.admin import assert_admin

ops_bp = Blueprint("ops", __name__)

_BACKUP_FIELDS = ("backup_enabled", "backup_hour", "backup_keep_days", "log_keep_days")


def _run(fn, *args, status=200):
    try:
        return jsonify(apiHelper.success(data=fn(*args), status_code=status)), status
    except LookupError as le:
        return jsonify({"status": "error", "status_code": 404, "message": str(le)}), 404
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


def _who(uid):
    from app.models import db
    from app.models.User import User

    u = db.session.get(User, uid)
    return u.ho_va_ten if u else f"#{uid}"


def _overview(uid):
    assert_admin(uid)
    cfg = opsSettings.get()
    return {
        "backups": opsFiles.list_backups(),
        "status": opsFiles.backup_status(),
        "settings": {k: cfg[k] for k in _BACKUP_FIELDS},
        "logs": opsFiles.list_logs(),
    }


def _run_now(uid):
    assert_admin(uid)
    return opsFiles.request_backup(_who(uid))


def _restore(uid, backup_id, body):
    assert_admin(uid)
    # Gõ lại đúng tên bản sao lưu để xác nhận — khôi phục ghi đè toàn bộ dữ liệu hiện tại
    confirm = (body.get("confirm") or "").strip()
    if not confirm or opsFiles.backup_name(confirm) != opsFiles.backup_name(backup_id):
        raise ValueError("Gõ lại đúng tên bản sao lưu để xác nhận khôi phục.")
    return opsFiles.request_restore(backup_id, _who(uid))


def _delete(uid, backup_id):
    assert_admin(uid)
    opsFiles.delete_backup(backup_id)
    return {"id": backup_id}


def _tail(uid, name, args):
    assert_admin(uid)
    try:
        lines = int(args.get("lines", 200))
    except ValueError:
        raise ValueError("lines phải là số.")
    return opsFiles.tail_log(name, lines, args.get("q"))


def _download(uid, path_fn, key, mimetype):
    import os

    try:
        assert_admin(uid)
        path = path_fn(key)
    except LookupError as le:
        return jsonify({"status": "error", "status_code": 404, "message": str(le)}), 404
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    resp = send_file(path, mimetype=mimetype, as_attachment=True, download_name=os.path.basename(path), max_age=0)
    resp.headers["Cache-Control"] = "no-store"
    return resp


@ops_bp.route("/admin/backups", methods=["GET"])
@jwt_required()
def backups_route():
    return _run(_overview, get_current_user_id())


@ops_bp.route("/admin/backups", methods=["POST"])
@jwt_required()
def backup_run_route():
    return _run(_run_now, get_current_user_id(), status=202)


# Bản sao lưu gọi theo mã (tên tệp bỏ đuôi .sql.gz): đường dẫn kết thúc bằng .sql.gz bị bộ tự chặn IP coi là dò
# quét (services/security.TRAP_PATH) — quản trị viên tải vài bản là tự bị chặn.
@ops_bp.route("/admin/backups/<backup_id>", methods=["GET"])
@jwt_required()
def backup_download_route(backup_id):
    return _download(get_current_user_id(), opsFiles.backup_path, backup_id, "application/gzip")


@ops_bp.route("/admin/backups/<backup_id>", methods=["DELETE"])
@jwt_required()
def backup_delete_route(backup_id):
    return _run(_delete, get_current_user_id(), backup_id)


@ops_bp.route("/admin/backups/<backup_id>/restore", methods=["POST"])
@jwt_required()
def backup_restore_route(backup_id):
    return _run(_restore, get_current_user_id(), backup_id, request.get_json(silent=True) or {}, status=202)


@ops_bp.route("/admin/server-logs/<name>/tail", methods=["GET"])
@jwt_required()
def server_log_tail_route(name):
    return _run(_tail, get_current_user_id(), name, request.args)


@ops_bp.route("/admin/server-logs/<name>", methods=["GET"])
@jwt_required()
def server_log_download_route(name):
    return _download(get_current_user_id(), opsFiles.log_path, name, "text/plain")
