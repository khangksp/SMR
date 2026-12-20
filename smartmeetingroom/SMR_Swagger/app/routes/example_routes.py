from flask import Blueprint
from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user

example_bp = Blueprint("example", __name__)


@example_bp.route("/ping", methods=["GET"])
def ping():
    """Route công khai, không cần token - dùng để health-check."""
    return apiHelper.success(data="pong")


@example_bp.route("/profile", methods=["GET"])
def profile():
    """
    Route ví dụ cần xác thực.
    Nhớ thêm ("/<service>/profile", "exact") vào ROUTES_REQUIRE_AUTH trong
    Gateway để Gateway bắt buộc verify token và forward X-JWT-Payload.
    """
    user = get_current_user()
    return apiHelper.success(data={"ma_tai_khoan": user.get("ma_tai_khoan")})
