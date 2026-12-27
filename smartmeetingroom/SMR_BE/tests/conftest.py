import os
import tempfile

# Khoá ký riêng cho test (BE từ chối khởi động nếu khoá yếu) — khác hẳn khoá thật trong .env
os.environ["SECRET_KEY"] = "test-flask-secret-key-0123456789-abcdefghijklmnop"
os.environ["JWT_SECRET_KEY"] = "test-jwt-secret-key-0123456789-abcdefghijklmnopq"
# Test không được phụ thuộc .env thật của máy: quyền quản lý phòng + camera để trống, test nào cần tự đặt.
os.environ["EMAIL_DNS_CHECK"] = "false"  # test không được phụ thuộc mạng; test kiểm tra DNS tự bật lại
os.environ["ROOM_ADMIN_EMAILS"] = ""
os.environ["ALLOW_GUEST_INVITE"] = "true"  # test cũ có mời khách; test riêng tự tắt
os.environ["CAMERA_CREDENTIALS"] = ""
os.environ["CAMERA_ALLOWED_HOSTS"] = ""
# Chạy trên MySQL: đặt TEST_DATABASE_URI. Mỗi test XOÁ SẠCH bảng nên chỉ nhận DB có tên bắt đầu bằng smr_test.
_test_db = os.environ.get("TEST_DATABASE_URI") or "sqlite:///:memory:"
if not _test_db.startswith("sqlite") and not _test_db.rsplit("/", 1)[-1].startswith("smr_test"):
    raise SystemExit("TEST_DATABASE_URI phải trỏ vào DB tên smr_test..., không được dùng DB thật.")
os.environ["SQLALCHEMY_DATABASE_URI"] = _test_db
os.environ["UPLOAD_DIR"] = tempfile.mkdtemp(prefix="smr_be_test_uploads_")
os.environ["S3_BUCKET"] = ""  # test lưu trên đĩa; test S3 tự đặt kho giả
os.environ["SOCKETIO_MESSAGE_QUEUE"] = ""  # flask_socketio.test_client không hỗ trợ message queue
os.environ["GOOGLE_CLIENT_ID"] = "test-client-id.apps.googleusercontent.com"
# Giờ họp trong các test cũ nằm ở QUÁ KHỨ — tắt hạn tài liệu mặc định, test hạn tự đặt hạn riêng.
os.environ["DOCUMENT_SUBMIT_LEAD_HOURS"] = "0"
os.environ["DOCUMENT_REVIEW_LEAD_HOURS"] = "0"
# Bộ đếm chặn IP / giới hạn tần suất trong bộ nhớ (test không cần Redis); không gửi thư cảnh báo bảo mật.
os.environ["SECURITY_STORE"] = "memory"
os.environ["SECURITY_ALERT_EMAILS"] = ""
os.environ["SECURITY_WHITELIST"] = ""
os.environ["JWT_COOKIE_SECURE"] = "false"

import pytest
from flask_jwt_extended import create_access_token

from app import create_app
from app.models import db as _db
from tests.helpers import create_user


@pytest.fixture(autouse=True)
def _reset_rate_limits():
    from app.helpers import RateLimiter

    RateLimiter.reset()
    yield


@pytest.fixture(autouse=True)
def _reset_room_memory():
    """Ai đang ở phòng trực tuyến / đã báo lượt cho ai: nằm trong bộ nhớ, mà DB mỗi test lại đánh số id từ 1 → phải dọn."""
    from app.helpers import FloorBroadcast
    from app.sockets import meeting_room

    for d in (meeting_room._online_participants, meeting_room._sid_meetings, meeting_room._sid_user, meeting_room._sid_media, FloorBroadcast._announced):
        d.clear()
    yield


@pytest.fixture()
def app():
    flask_app = create_app()
    flask_app.config.update(TESTING=True, MAIL_SUPPRESS_SEND=True)

    with flask_app.app_context():
        _db.create_all()
        yield flask_app
        _db.session.remove()
        _db.drop_all()


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.fixture()
def make_user(app):
    """Tạo user trực tiếp trong DB + mint JWT — bỏ qua luồng Google OAuth thật (luồng thật được
    test riêng ở tests/routes/test_auth.py bằng cách mock verify_oauth2_token)."""

    def _make_user(email="user@example.com", ho_va_ten="Nguoi Dung", is_guest=False):
        user = create_user(email, ho_va_ten, is_guest=is_guest)
        token = create_access_token(identity=str(user.id))
        return user.to_dict(), {"Authorization": f"Bearer {token}"}

    return _make_user
