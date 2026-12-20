"""Công việc giao từ biên bản (services/meetingTask.py)."""

import os

from flask import Blueprint, jsonify, request, send_file
from flask_jwt_extended import jwt_required

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.FileStorageHelper import get_absolute_path
from app.services.meetingTask import (
    add_evidence,
    delete_evidence,
    evidence_file,
    list_managed_tasks,
    list_meeting_tasks,
    list_my_tasks,
    update_task_deadline,
    update_task_status,
)

task_bp = Blueprint("meeting_task", __name__)


@task_bp.route("/tasks/mine", methods=["GET"])
@jwt_required()
def my_tasks_route():
    """Việc mình là người thực hiện (R) hoặc chịu trách nhiệm (A). ?trang_thai=CHUA_LAM,DANG_LAM"""
    try:
        data = list_my_tasks(get_current_user_id(), request.args.get("trang_thai"))
        return jsonify(apiHelper.success(data=data, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@task_bp.route("/tasks/managed", methods=["GET"])
@jwt_required()
def managed_tasks_route():
    """Mọi việc của các cuộc họp mình làm Chủ trì / Thư ký (kèm `co_the_sua_han` từng việc)."""
    try:
        return jsonify(apiHelper.success(data=list_managed_tasks(get_current_user_id()), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@task_bp.route("/tasks/<int:task_id>", methods=["PATCH"])
@jwt_required()
def update_task_route(task_id):
    try:
        body = request.get_json(silent=True) or {}
        data = update_task_status(task_id, get_current_user_id(), body.get("trang_thai"))
        return jsonify(apiHelper.success(data=data, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@task_bp.route("/tasks/<int:task_id>/deadline", methods=["PUT"])
@jwt_required()
def update_deadline_route(task_id):
    """Chủ trì / Thư ký đặt, gia hạn hoặc bỏ thời hạn: {"thoi_han": "YYYY-MM-DD" | null, "ly_do": "..."}."""
    try:
        body = request.get_json(silent=True) or {}
        data = update_task_deadline(task_id, get_current_user_id(), body.get("thoi_han"), body.get("ly_do"))
        return jsonify(apiHelper.success(data=data, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@task_bp.route("/meetings/<int:meeting_id>/tasks", methods=["GET"])
@jwt_required()
def meeting_tasks_route(meeting_id):
    try:
        data = list_meeting_tasks(meeting_id, get_current_user_id())
        return jsonify(apiHelper.success(data=data, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@task_bp.route("/tasks/<int:task_id>/evidence", methods=["POST"])
@jwt_required()
def add_evidence_route(task_id):
    """Ảnh minh chứng (multipart, trường `files` hoặc `file`, nhiều ảnh) — chỉ R/A của việc."""
    try:
        files = request.files.getlist("files") or request.files.getlist("file")
        data = add_evidence(task_id, get_current_user_id(), files)
        return jsonify(apiHelper.success(data=data, status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@task_bp.route("/tasks/<int:task_id>/evidence/<int:evidence_id>/file", methods=["GET"])
@jwt_required()
def evidence_file_route(task_id, evidence_id):
    try:
        ev = evidence_file(task_id, evidence_id, get_current_user_id())
        path = get_absolute_path(ev.file_path)
        if not os.path.isfile(path):
            return jsonify(apiHelper.error(message="Không tìm thấy ảnh trên máy chủ.", status_code=404)), 404
        return send_file(path, download_name=ev.ten_file, max_age=3600)
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@task_bp.route("/tasks/<int:task_id>/evidence/<int:evidence_id>", methods=["DELETE"])
@jwt_required()
def delete_evidence_route(task_id, evidence_id):
    try:
        data = delete_evidence(task_id, evidence_id, get_current_user_id())
        return jsonify(apiHelper.success(data=data, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
