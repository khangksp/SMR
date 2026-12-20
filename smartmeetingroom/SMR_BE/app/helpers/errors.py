"""Mã lỗi máy đọc được cho client (web/mobile) — đi kèm `message` tiếng Việt trong mọi response lỗi:

    {"status": "error", "code": "NOT_MEETING_PARTICIPANT", "message": "...", "status_code": 400}

Client switch theo `code` thay vì so khớp chuỗi tiếng Việt (dễ vỡ khi BE đổi câu chữ).

Quy ước:
- `AppError(code, message)` kế thừa ValueError → mọi `except ValueError` sẵn có ở route vẫn bắt được,
  không phải sửa hàng loạt; route dùng `apiHelper.from_exception(exc, status_code)` để lấy `code`.
- ValueError thường (validate input lặt vặt) → code mặc định theo HTTP status
  (400 → VALIDATION_ERROR, 404 → NOT_FOUND, ...), xem ApiResponseHelper.
"""


class ErrorCode:
    # chung
    VALIDATION_ERROR = "VALIDATION_ERROR"
    NOT_FOUND = "NOT_FOUND"
    FORBIDDEN = "FORBIDDEN"
    UNAUTHORIZED = "UNAUTHORIZED"
    INTERNAL_ERROR = "INTERNAL_ERROR"
    # auth
    TOKEN_MISSING = "TOKEN_MISSING"
    TOKEN_INVALID = "TOKEN_INVALID"
    TOKEN_EXPIRED = "TOKEN_EXPIRED"
    TOKEN_REVOKED = "TOKEN_REVOKED"
    GOOGLE_TOKEN_INVALID = "GOOGLE_TOKEN_INVALID"
    ACCOUNT_LOCKED = "ACCOUNT_LOCKED"
    # meeting / participant
    MEETING_NOT_FOUND = "MEETING_NOT_FOUND"
    NOT_MEETING_PARTICIPANT = "NOT_MEETING_PARTICIPANT"
    ROLE_NOT_ALLOWED = "ROLE_NOT_ALLOWED"
    GUEST_NOT_ALLOWED = "GUEST_NOT_ALLOWED"
    RATE_LIMITED = "RATE_LIMITED"  # gọi quá nhiều lần trong thời gian ngắn
    INVALID_STATE = "INVALID_STATE"  # thao tác không hợp lệ ở trạng thái hiện tại (tài liệu, cuộc họp, biên bản...)
    # tài liệu
    DOCUMENT_DEADLINE_PASSED = "DOCUMENT_DEADLINE_PASSED"  # quá hạn nộp / hạn duyệt tài liệu
    # seating
    SEAT_TAKEN = "SEAT_TAKEN"
    SEAT_NOT_IN_LAYOUT = "SEAT_NOT_IN_LAYOUT"
    # voting
    VOTING_ALREADY_OPEN = "VOTING_ALREADY_OPEN"
    # media
    SCREEN_SHARE_BUSY = "SCREEN_SHARE_BUSY"
    FLOOR_LOCKED = "FLOOR_LOCKED"  # chưa được cho phát biểu / chưa tới lượt → không mở mic, chia sẻ được

    ROOM_BUSY = "ROOM_BUSY"  # phòng đã có cuộc họp khác trùng giờ
    CHAIR_BUSY = "CHAIR_BUSY"  # chủ trì đang chủ trì cuộc họp khác trùng giờ
    ATTENDANCE_LOCKED = "ATTENDANCE_LOCKED"  # Thư ký/Chủ trì đã khoá điểm danh


DEFAULT_CODE_BY_STATUS = {
    400: ErrorCode.VALIDATION_ERROR,
    401: ErrorCode.UNAUTHORIZED,
    403: ErrorCode.FORBIDDEN,
    404: ErrorCode.NOT_FOUND,
    500: ErrorCode.INTERNAL_ERROR,
}


# Mã lỗi nghiệp vụ → HTTP status "đúng nghĩa". Route thường bắt ValueError rồi trả 400 chung; với
# AppError có mã trong bảng này, ApiResponseHelper.from_exception sẽ ưu tiên status ở đây (403 cho
# thiếu quyền, 409 cho xung đột, 404 cho không tìm thấy) để client/proxy/log phân biệt được.
HTTP_STATUS_BY_CODE = {
    ErrorCode.NOT_FOUND: 404,
    ErrorCode.MEETING_NOT_FOUND: 404,
    ErrorCode.FORBIDDEN: 403,
    ErrorCode.NOT_MEETING_PARTICIPANT: 403,
    ErrorCode.ROLE_NOT_ALLOWED: 403,
    ErrorCode.GUEST_NOT_ALLOWED: 403,
    ErrorCode.RATE_LIMITED: 429,
    ErrorCode.ACCOUNT_LOCKED: 403,
    ErrorCode.UNAUTHORIZED: 401,
    ErrorCode.TOKEN_MISSING: 401,
    ErrorCode.TOKEN_INVALID: 401,
    ErrorCode.TOKEN_EXPIRED: 401,
    ErrorCode.TOKEN_REVOKED: 401,
    ErrorCode.SEAT_TAKEN: 409,
    ErrorCode.VOTING_ALREADY_OPEN: 409,
    ErrorCode.SCREEN_SHARE_BUSY: 409,
    ErrorCode.FLOOR_LOCKED: 403,
    ErrorCode.ROOM_BUSY: 409,
    ErrorCode.CHAIR_BUSY: 409,
    ErrorCode.ATTENDANCE_LOCKED: 409,
    ErrorCode.DOCUMENT_DEADLINE_PASSED: 409,
}


class AppError(ValueError):
    """Lỗi nghiệp vụ có mã. Kế thừa ValueError để tương thích với toàn bộ route hiện có."""

    @property
    def http_status(self):
        """HTTP status gợi ý theo mã (None nếu mã không có trong HTTP_STATUS_BY_CODE)."""
        return HTTP_STATUS_BY_CODE.get(self.code)

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
