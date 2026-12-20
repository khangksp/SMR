import logging

from flask import jsonify

from app.helpers.errors import DEFAULT_CODE_BY_STATUS, AppError, ErrorCode


class ApiResponseHelper:
    """Chuẩn hoá mọi response JSON trả về từ route."""

    @staticmethod
    def success(data=None, status_code=200):
        return {
            "status": "success",
            "data": data,
            "status_code": status_code,
        }

    @staticmethod
    def error(message="", status_code=400, code=None):
        """`code`: mã lỗi máy đọc được (xem helpers/errors.py). Không truyền → suy ra từ status_code
        (400 → VALIDATION_ERROR, 401 → UNAUTHORIZED, 404 → NOT_FOUND, 500 → INTERNAL_ERROR...)."""
        return {
            "status": "error",
            "code": code or DEFAULT_CODE_BY_STATUS.get(status_code, ErrorCode.INTERNAL_ERROR),
            "message": message,
            "status_code": status_code,
        }

    @staticmethod
    def from_exception(exc, status_code):
        """Response lỗi từ 1 exception: AppError mang sẵn `code`; ValueError/Exception thường dùng
        code mặc định theo status_code."""
        code = exc.code if isinstance(exc, AppError) else None
        # AppError có mã gắn với HTTP status rõ nghĩa (403/404/409...) → dùng status đó thay cho 400
        # chung mà route truyền vào; route nào đã trả 5xx thì giữ nguyên.
        if isinstance(exc, AppError) and status_code < 500 and exc.http_status:
            status_code = exc.http_status
        message = str(exc)
        if status_code >= 500 and not isinstance(exc, AppError):
            # Lỗi bất ngờ (SQL, đường dẫn file, thư viện...) chứa chi tiết nội bộ — chỉ ghi log, người dùng
            # nhận thông báo chung.
            logging.getLogger(__name__).error("Lỗi không lường trước: %s", message, exc_info=exc)
            message = "Hệ thống đang gặp sự cố, vui lòng thử lại sau."
        return ApiResponseHelper.error(message=message, status_code=status_code, code=code)


    @staticmethod
    def error_response(exc, status_code):
        """(jsonify(body), status) cho 1 exception — status thật khớp với body (AppError có thể
        nâng 400 → 403/404/409, xem from_exception). Dùng ở route thay cho
        `jsonify(apiHelper.from_exception(e, 400)), 400`."""
        body = ApiResponseHelper.from_exception(exc, status_code)
        return jsonify(body), body["status_code"]


apiHelper = ApiResponseHelper()
