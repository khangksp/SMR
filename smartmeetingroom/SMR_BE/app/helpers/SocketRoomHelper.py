def meeting_room_name(meeting_id):
    """1 room Socket.IO cho mỗi cuộc họp — dùng chung giữa app/sockets/ và app/scheduler/."""
    return f"meeting_{meeting_id}"


def user_room_name(user_id):
    """1 room riêng cho mỗi user (join ngay lúc connect — xem sockets/auth.py) để đẩy sự kiện CÁ NHÂN
    (thông báo mới, yêu cầu hỗ trợ cần mình xử lý...) không phụ thuộc user đang mở cuộc họp nào."""
    return f"user_{user_id}"
