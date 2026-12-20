from flask import Blueprint, jsonify
from flask_jwt_extended import jwt_required

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.services.donVi import list_don_vi
from app.services.user import is_guest_user

don_vi_bp = Blueprint("don_vi", __name__)


@don_vi_bp.route("", methods=["GET"])
@jwt_required()
def list_route():
    try:
        items = list_don_vi()
        if is_guest_user(get_current_user_id()):  # khách chỉ cần tên đơn vị, không cần biết ai là trưởng đơn vị
            data = [{"id": d.id, "ten_don_vi": d.ten_don_vi} for d in items]
        else:
            data = [d.to_dict() for d in items]
        return jsonify(apiHelper.success(data=data, status_code=200)), 200
    except Exception as e:
        return apiHelper.error_response(e, 500)
