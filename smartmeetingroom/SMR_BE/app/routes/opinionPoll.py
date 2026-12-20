from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.services.opinionPoll import (
    add_option,
    broadcast_poll_updated,
    close_poll,
    create_poll,
    delete_poll,
    get_poll,
    get_poll_detail,
    get_results,
    list_polls_for_user,
    remove_option,
    save_vote,
    update_poll,
)

opinion_poll_bp = Blueprint("opinion_poll", __name__)


@opinion_poll_bp.route("", methods=["GET"])
@jwt_required()
def list_route():
    """Mọi nội dung lấy ý kiến liên quan tới mình — tạo, được hỏi, theo dõi, hoặc được hỏi qua
    đơn vị mình làm trưởng. ?dang_mo=1 để chỉ lấy cái còn hạn."""
    try:
        only_open = request.args.get("dang_mo") in ("1", "true", "True")
        items = list_polls_for_user(get_current_user_id(), only_open)
        return jsonify(apiHelper.success(data=items, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@opinion_poll_bp.route("", methods=["POST"])
@jwt_required()
def create_route():
    try:
        data = request.get_json(silent=True) or {}
        poll = create_poll(data, get_current_user_id())
        from app.services.meetingMail import notify_poll_created  # email + chuông cho người được hỏi

        notify_poll_created(poll)
        return jsonify(apiHelper.success(data=poll.to_dict(), status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@opinion_poll_bp.route("/<int:poll_id>", methods=["GET"])
@jwt_required()
def detail_route(poll_id):
    try:
        return jsonify(
            apiHelper.success(data=get_poll_detail(poll_id, get_current_user_id()), status_code=200)
        ), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 404)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@opinion_poll_bp.route("/<int:poll_id>", methods=["PUT"])
@jwt_required()
def update_route(poll_id):
    try:
        poll = update_poll(poll_id, request.get_json(silent=True) or {}, get_current_user_id())
        broadcast_poll_updated(poll)
        return jsonify(apiHelper.success(data=poll.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@opinion_poll_bp.route("/<int:poll_id>", methods=["DELETE"])
@jwt_required()
def delete_route(poll_id):
    try:
        delete_poll(poll_id, get_current_user_id())
        return jsonify(apiHelper.success(data=None, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@opinion_poll_bp.route("/<int:poll_id>/close", methods=["POST"])
@jwt_required()
def close_route(poll_id):
    try:
        poll = close_poll(poll_id, get_current_user_id())
        broadcast_poll_updated(poll)
        return jsonify(apiHelper.success(data=poll.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@opinion_poll_bp.route("/<int:poll_id>/vote", methods=["POST"])
@jwt_required()
def vote_route(poll_id):
    """Gửi lựa chọn của mình (gửi lại để đổi). Gửi `lua_chon: []` = rút phiếu, trả data null.
    ?nhap=1 = lưu nháp (API cũ, giao diện không dùng nữa)."""
    try:
        is_draft = request.args.get("nhap") in ("1", "true", "True")
        vote = save_vote(
            poll_id, get_current_user_id(), request.get_json(silent=True) or {}, submit=not is_draft
        )
        broadcast_poll_updated(get_poll(poll_id))
        return jsonify(apiHelper.success(data=vote.to_dict() if vote else None, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@opinion_poll_bp.route("/<int:poll_id>/options", methods=["POST"])
@jwt_required()
def add_option_route(poll_id):
    """Thêm một lựa chọn mới (phiếu cho phép) và chọn luôn nó. Body: {lua_chon}. Trả chi tiết phiếu."""
    try:
        user_id = get_current_user_id()
        poll = add_option(poll_id, user_id, (request.get_json(silent=True) or {}).get("lua_chon"))
        broadcast_poll_updated(poll)
        return jsonify(apiHelper.success(data=get_poll_detail(poll_id, user_id), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@opinion_poll_bp.route("/<int:poll_id>/options/remove", methods=["POST"])
@jwt_required()
def remove_option_route(poll_id):
    """Gỡ lựa chọn do người được hỏi thêm (người thêm / người tạo, khi chưa ai khác chọn). Body: {lua_chon}."""
    try:
        user_id = get_current_user_id()
        poll = remove_option(poll_id, user_id, (request.get_json(silent=True) or {}).get("lua_chon"))
        broadcast_poll_updated(poll)
        return jsonify(apiHelper.success(data=get_poll_detail(poll_id, user_id), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@opinion_poll_bp.route("/<int:poll_id>/results", methods=["GET"])
@jwt_required()
def results_route(poll_id):
    try:
        return jsonify(
            apiHelper.success(data=get_results(poll_id, get_current_user_id()), status_code=200)
        ), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 404)
    except Exception as e:
        return apiHelper.error_response(e, 500)
