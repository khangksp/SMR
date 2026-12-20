from flask import Blueprint, jsonify

from app.helpers.ApiResponseHelper import apiHelper

health_bp = Blueprint("health", __name__)


@health_bp.route("/health", methods=["GET"])
def health_check():
    return jsonify(apiHelper.success(data={"status": "ok"}, status_code=200)), 200
