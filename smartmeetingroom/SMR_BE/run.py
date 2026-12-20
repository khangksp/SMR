# PHẢI đứng trước mọi import khác: Flask-SocketIO chạy trên eventlet, và Redis message queue
# (SOCKETIO_MESSAGE_QUEUE) chỉ hoạt động khi socket/threading của stdlib đã được eventlet vá —
# nếu không, mọi client Socket.IO sẽ lỗi ngay lúc connect:
# "RuntimeError: Redis requires a monkey patched socket library to work with eventlet".
import eventlet

eventlet.monkey_patch()

import os  # noqa: E402

# Ép urllib3/requests chỉ dùng IPv4 khi gọi ra ngoài (tải chứng chỉ Google lúc đăng nhập, FCM...).
# Nhiều mạng (router nhà) quảng bá IPv6 nhưng không có đường ra thật → Python kết nối IPv6 trước và
# treo tới hết timeout (30s) rồi mới fallback IPv4; trình duyệt có Happy Eyeballs nên không thấy.
import urllib3.util.connection as _urllib3_conn  # noqa: E402

_urllib3_conn.HAS_IPV6 = False

from app import create_app  # noqa: E402
from app.extensions import scheduler, socketio  # noqa: E402
from app.redis.subcriber import start_redis_thread  # noqa: E402
from config import Config  # noqa: E402

app = create_app()

if os.environ.get("WERKZEUG_RUN_MAIN") != "true":
    start_redis_thread(app)
    scheduler.start()
    # Nhắc lịch họp + nhắc hạn duyệt tài liệu qua email/chuông, quét mỗi phút
    from app.scheduler.reminder_scheduler import start_reminder_scheduler

    start_reminder_scheduler(app, scheduler)
    # Thư tóm tắt bảo mật mỗi sáng (chỉ gửi khi có IP bị chặn / nhiều dấu hiệu tấn công)
    from app.scheduler.security_scheduler import start_security_scheduler

    start_security_scheduler(app, scheduler)
    # Ghi cài đặt trên trang Quản trị (giới hạn tần suất nginx, lịch sao lưu) ra cho gateway + dịch vụ backup
    from app.services.opsFiles import sync_all

    with app.app_context():
        for err in sync_all():
            app.logger.warning(err)
    # start_xxx_scheduler(app)  # đăng ký job định kỳ tại đây khi có (xem app/scheduler/)

if __name__ == "__main__":
    socketio.run(app, host="0.0.0.0", port=Config.PORT)
