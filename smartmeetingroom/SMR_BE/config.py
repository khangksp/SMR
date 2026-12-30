import os

from dotenv import load_dotenv

load_dotenv()

# Thư mục chứa config.py (SMR_BE/) — dùng làm gốc cho các đường dẫn tương đối trong Config, KHÔNG
# dùng CWD (os.getcwd()) vì CWD phụ thuộc vào nơi tiến trình được khởi chạy (IDE run config, service
# manager...) — có thể khác thư mục SMR_BE, khiến UPLOAD_DIR trỏ sai chỗ dù file vẫn nằm đúng vị trí.
BASE_DIR = os.path.dirname(os.path.abspath(__file__))


# Giá trị mặc định/ví dụ ai cũng biết (nằm trong config.py, .env.example, GitHub...) — dùng làm khoá ký
# JWT thì ai cũng TỰ KÝ được token của bất kỳ người dùng nào (vd user id 1 = Chủ trì) mà không cần
# đăng nhập. Nên khoá phải do máy chủ tự sinh ngẫu nhiên, dài >= 32 ký tự.
_WEAK_SECRETS = {"", "change-me", "changeme", "secret", "password", "your-secret-key"}
MIN_SECRET_LENGTH = 32


class Config:
    # Tài khoản camera phòng họp — BE dùng để kéo luồng RTSP (services/cameraRelay.py), KHÔNG bao giờ
    # gửi ra web. Dạng "host=tài_khoản:mật_khẩu", nhiều camera cách nhau dấu phẩy.
    CAMERA_CREDENTIALS = os.getenv("CAMERA_CREDENTIALS", "")
    # Chặn tạo/dời cuộc họp khi người chủ trì đang chủ trì cuộc họp khác trùng giờ.
    # Trùng PHÒNG thì luôn chặn, không tắt được.
    CHECK_CHAIR_SCHEDULE_CONFLICT = os.getenv("CHECK_CHAIR_SCHEDULE_CONFLICT", "true").lower() in ("1", "true", "yes")
    # Thư ký quét thẻ điểm danh (QR trong thư mời) được từ bao nhiêu phút TRƯỚC giờ họp — người dự hay đến sớm,
    # Thư ký đứng cửa quét trong lúc Chủ trì chưa bấm Bắt đầu.
    PASS_CHECKIN_OPEN_MINUTES = int(os.getenv("PASS_CHECKIN_OPEN_MINUTES", "30"))
    # Đến sau giờ họp quá chừng này phút mới tính là trễ.
    ATTENDANCE_LATE_GRACE_MINUTES = int(os.getenv("ATTENDANCE_LATE_GRACE_MINUTES", "5"))
    """Nơi DUY NHẤT đọc os.getenv(...). Toàn bộ code còn lại chỉ import Config và dùng Config.XXX."""

    ENVIRONMENT = os.getenv("ENVIRONMENT", "development")
    # Email được quản lý phòng họp (tạo/sửa/xoá phòng, xoay token TV, xem địa chỉ camera). Để trống = mọi
    # tài khoản nội bộ (không phải khách) đều quản lý được — chỉ nên để trống khi chạy thử.
    ROOM_ADMIN_EMAILS = [e.strip().lower() for e in os.getenv("ROOM_ADMIN_EMAILS", "").split(",") if e.strip()]
    # Cho mời người ngoài trường (email ngoài GOOGLE_ALLOWED_DOMAINS → tài khoản khách) hay không. Tắt thì chỉ
    # email trường mới được mời và hiện trong danh bạ.
    ALLOW_GUEST_INVITE = os.getenv("ALLOW_GUEST_INVITE", "false").lower() in ("1", "true", "yes")
    # Mời email chưa có tài khoản: kiểm tra tên miền có nhận được thư không (tra MX qua DNS). Tắt khi chạy offline.
    EMAIL_DNS_CHECK = os.getenv("EMAIL_DNS_CHECK", "true").lower() in ("1", "true", "yes")
    INVITE_LIMIT_PER_HOUR = int(os.getenv("INVITE_LIMIT_PER_HOUR", "20"))
    # Chống tạo cuộc họp hàng loạt để chiếm phòng / làm phiền người khác (xem services/meeting.py)
    MEETING_CREATE_LIMIT_PER_HOUR = int(os.getenv("MEETING_CREATE_LIMIT_PER_HOUR", "10"))
    MAX_ACTIVE_MEETINGS_PER_USER = int(os.getenv("MAX_ACTIVE_MEETINGS_PER_USER", "30"))
    MAX_PARTICIPANTS_PER_MEETING = int(os.getenv("MAX_PARTICIPANTS_PER_MEETING", "100"))
    MAX_MEETING_HOURS = int(os.getenv("MAX_MEETING_HOURS", "12"))
    MAX_BOOK_AHEAD_DAYS = int(os.getenv("MAX_BOOK_AHEAD_DAYS", "365"))
    # Camera được phép gắn vào phòng: ngoài các host đã khai trong CAMERA_CREDENTIALS, có thể khai thêm
    # host camera không cần tài khoản ở đây (phân tách bằng dấu phẩy). Chặn người quản lý phòng trỏ
    # camera_url sang địa chỉ tuỳ ý (BE sẽ tự kết nối tới địa chỉ đó → SSRF).
    CAMERA_ALLOWED_HOSTS = [h.strip() for h in os.getenv("CAMERA_ALLOWED_HOSTS", "").split(",") if h.strip()]
    SECRET_KEY = os.getenv("SECRET_KEY", "change-me")

    # Database
    DB_HOST = os.getenv("DB_HOST", "localhost")
    DB_PORT = os.getenv("DB_PORT", "3306")
    DB_USER = os.getenv("DB_USER", "root")
    DB_PASSWORD = os.getenv("DB_PASSWORD", "")
    DB_NAME = os.getenv("DB_NAME", "smr_db")
    SQLALCHEMY_DATABASE_URI = os.getenv(
        "SQLALCHEMY_DATABASE_URI",
        f"mysql+pymysql://{DB_USER}:{DB_PASSWORD}@{DB_HOST}:{DB_PORT}/{DB_NAME}",
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    # Mặc định chỉ 15 kết nối, cả phòng họp cùng vào là phải xếp hàng. Thay kết nối cũ mỗi 30 phút để không dùng phải
    # kết nối MySQL đã tự đóng sau thời gian dài không ai dùng.
    SQLALCHEMY_ENGINE_OPTIONS = (
        {"pool_size": 10, "max_overflow": 20, "pool_recycle": 1800}
        if SQLALCHEMY_DATABASE_URI.startswith("mysql")
        else {}
    )

    # JWT — access token ngắn (mặc định 30 phút) + refresh token dài (mặc định 30 ngày, xoay vòng mỗi
    # lần dùng, thu hồi được khi logout — xem services/auth.py). Client (web/mobile) tự gọi
    # POST /auth/refresh khi nhận 401 thay vì bắt người dùng đăng nhập Google lại.
    JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY", "change-me")
    JWT_ACCESS_TOKEN_EXPIRES = int(os.getenv("JWT_ACCESS_TOKEN_EXPIRES", "1800"))
    JWT_REFRESH_TOKEN_EXPIRES = int(os.getenv("JWT_REFRESH_TOKEN_EXPIRES", str(30 * 24 * 3600)))
    # Web giữ phiên bằng COOKIE HttpOnly (JS không đọc được token → lỗi XSS không lấy cắp được phiên); app điện
    # thoại vẫn gửi `Authorization: Bearer`. Cookie kèm chống CSRF kiểu double-submit: web gửi lại giá trị cookie
    # csrf_* (đọc được) trong header X-CSRF-TOKEN ở mọi yêu cầu ghi. Xem helpers/AuthCookies.py.
    JWT_TOKEN_LOCATION = ["headers", "cookies"]
    JWT_COOKIE_CSRF_PROTECT = True
    JWT_COOKIE_SAMESITE = os.getenv("JWT_COOKIE_SAMESITE", "Strict")
    # Secure = chỉ gửi qua https. Mặc định theo WEB_BASE_URL; chạy thử bằng http://IP-LAN thì phải để false.
    JWT_COOKIE_SECURE = os.getenv(
        "JWT_COOKIE_SECURE", "true" if os.getenv("WEB_BASE_URL", "").startswith("https://") else "false"
    ).lower() in ("1", "true", "yes")
    JWT_ACCESS_COOKIE_PATH = "/"
    JWT_REFRESH_COOKIE_PATH = "/api/v1/auth/"
    JWT_ACCESS_CSRF_COOKIE_PATH = "/"
    JWT_REFRESH_CSRF_COOKIE_PATH = "/"
    JWT_SESSION_COOKIE = False  # cookie sống theo hạn token, không mất khi đóng trình duyệt

    # Google OAuth — đăng nhập DUY NHẤT qua Google. KHÔNG còn dùng để CHẶN đăng nhập: bất kỳ email
    # Google đã xác minh nào cũng đăng nhập được, danh sách domain này chỉ dùng để phân loại tài
    # khoản @bdu.edu.vn/@student.bdu.edu.vn là nội bộ, còn lại là "khách" (User.is_guest — xem
    # services/auth.py) — khách chỉ tham dự được cuộc họp khi được mời, không tự tạo cuộc họp được.
    GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "")
    GOOGLE_ALLOWED_DOMAINS = [
        d.strip().lower()
        for d in os.getenv("GOOGLE_ALLOWED_DOMAINS", "bdu.edu.vn,student.bdu.edu.vn").split(",")
        if d.strip()
    ]

    # Push notification (FCM) — đường dẫn file service account JSON của Firebase; để trống = tắt push
    # (xem helpers/FCMHelper.py). Đường dẫn tương đối tính từ BASE_DIR.
    FIREBASE_CREDENTIALS_FILE = os.getenv("FIREBASE_CREDENTIALS_FILE", "")
    if FIREBASE_CREDENTIALS_FILE and not os.path.isabs(FIREBASE_CREDENTIALS_FILE):
        FIREBASE_CREDENTIALS_FILE = os.path.join(BASE_DIR, FIREBASE_CREDENTIALS_FILE)

    # Tích hợp hệ sinh thái CĐS của trường (xem helpers/AIMeetingClient.py):
    # - AI Meeting (STT_pipeline): nhận từng lượt nói → transcript → sinh biên bản .docx.
    # - Chatbot/BCTM (chatbotGV): kéo biên bản từ STT về, cắt đoạn, BCTM map người → RACI (giao việc).
    # Để trống AI_MEETING_STT_URL = tắt toàn bộ tích hợp (upload ghi âm vẫn hoạt động như cũ).
    AI_MEETING_STT_URL = os.getenv("AI_MEETING_STT_URL", "https://cds.bdu.edu.vn/speech_to_text").rstrip("/")
    # Trùng với MEETING_API_KEY bên AI Meeting; để trống nếu bên đó chưa bật kiểm tra khoá.
    AI_MEETING_API_KEY = os.getenv("AI_MEETING_API_KEY", "")
    AI_CHATBOT_URL = os.getenv("AI_CHATBOT_URL", "https://cds.bdu.edu.vn/bdu_chatbot").rstrip("/")
    # STT file dài chạy nhiều phút (server gửi heartbeat khoảng trắng giữ kết nối) → timeout đọc rộng.
    AI_STT_TIMEOUT = int(os.getenv("AI_STT_TIMEOUT", "900"))
    # Tiền tố mã cuộc họp gửi sang AI Meeting khi cuộc họp chưa gắn mã sự kiện CBGV (Meeting.ai_meeting_id)
    # — tránh đụng ID số của App CBGV đang dùng chung server STT.
    AI_MEETING_ID_PREFIX = os.getenv("AI_MEETING_ID_PREFIX", "SMR-")

    # Hạn tài liệu trước giờ họp (yêu cầu của CBHD 17/10/2026): tài liệu phải NỘP trước giờ họp ít
    # nhất DOCUMENT_SUBMIT_LEAD_HOURS giờ và phải DUYỆT/CHỐT xong trước giờ họp ít nhất
    # DOCUMENT_REVIEW_LEAD_HOURS giờ — đây là giá trị MẶC ĐỊNH khi lập cuộc họp, Thư ký đặt khác được
    # lúc lập, sau đó chỉ Chủ trì gia hạn (có lý do, lưu lịch sử). 0 = không tự đặt hạn.
    DOCUMENT_SUBMIT_LEAD_HOURS = float(os.getenv("DOCUMENT_SUBMIT_LEAD_HOURS", "72"))
    DOCUMENT_REVIEW_LEAD_HOURS = float(os.getenv("DOCUMENT_REVIEW_LEAD_HOURS", "24"))

    # Mail
    MAIL_SERVER = os.getenv("MAIL_SERVER", "smtp.gmail.com")
    MAIL_PORT = int(os.getenv("MAIL_PORT", "587"))
    MAIL_USE_TLS = os.getenv("MAIL_USE_TLS", "True") == "True"
    MAIL_USERNAME = os.getenv("MAIL_USERNAME", "")
    MAIL_PASSWORD = os.getenv("MAIL_PASSWORD", "")
    # Tên hiện ở ô "Người gửi" trong hộp thư người nhận; địa chỉ gửi là MAIL_USERNAME.
    MAIL_SENDER_NAME = os.getenv("MAIL_SENDER_NAME", "Smart Meeting Room BDU")
    MAIL_DEFAULT_SENDER = (MAIL_SENDER_NAME, MAIL_USERNAME) if MAIL_USERNAME else None
    # Hộp thư thử khi phát triển: có giá trị thì KHÔNG gửi thật mà lưu mỗi thư thành 1 file .html trong
    # thư mục này (đường dẫn tương đối tính từ SMR_BE/) — xem trước mẫu thư mà chưa cần tài khoản gửi.
    MAIL_OUTBOX_DIR = os.getenv("MAIL_OUTBOX_DIR", "")
    if MAIL_OUTBOX_DIR and not os.path.isabs(MAIL_OUTBOX_DIR):
        MAIL_OUTBOX_DIR = os.path.join(BASE_DIR, MAIL_OUTBOX_DIR)
    # Địa chỉ trang web — dùng dựng đường dẫn "Mở cuộc họp" trong email. Đổi khi chạy qua tunnel/deploy.
    WEB_BASE_URL = os.getenv("WEB_BASE_URL", "http://localhost:5173")
    # Nhắc lịch họp qua email + thông báo: các mốc (phút) trước giờ họp, cách nhau dấu phẩy.
    MEETING_REMINDER_MINUTES = [
        int(x) for x in os.getenv("MEETING_REMINDER_MINUTES", "1440,30").split(",") if x.strip()
    ]
    # Nhắc Chủ trì/Thư ký khi còn chừng này phút tới hạn duyệt mà tài liệu chưa chốt hết.
    DOCUMENT_DEADLINE_REMINDER_MINUTES = int(os.getenv("DOCUMENT_DEADLINE_REMINDER_MINUTES", "120"))

    # Redis — mặc định 127.0.0.1 thay vì "localhost": dưới eventlet, "localhost" resolve ra ::1 (IPv6)
    # trước, và Redis chạy trong Docker Desktop trên Windows không trả lời ::1 → mỗi lần kết nối lần
    # đầu (vd socketio.emit đầu tiên sau khi khởi động) treo ~20s chờ timeout rồi mới fallback IPv4.
    REDIS_HOST = os.getenv("REDIS_HOST", "127.0.0.1")
    REDIS_PORT = int(os.getenv("REDIS_PORT", "6379"))
    REDIS_DB = int(os.getenv("REDIS_DB", "0"))
    REDIS_CHANNEL = os.getenv("REDIS_CHANNEL", "smr_channel")
    REDIS_URL = f"redis://{REDIS_HOST}:{REDIS_PORT}/{REDIS_DB}"

    # SocketIO dùng Redis làm message queue để broadcast được across nhiều worker process.
    # Rỗng ("") để tắt hẳn message queue — bắt buộc khi chạy test (flask_socketio.test_client
    # không tương thích với message queue).
    SOCKETIO_MESSAGE_QUEUE = os.getenv("SOCKETIO_MESSAGE_QUEUE", REDIS_URL)

    # CORS — chạy thật (production) mà không khai thì chỉ cho đúng địa chỉ web, không mở "*".
    CORS_ORIGINS = os.getenv(
        "CORS_ORIGINS",
        os.getenv("WEB_BASE_URL", "*") if os.getenv("ENVIRONMENT") == "production" and os.getenv("WEB_BASE_URL") else "*",
    )
    # Nhiều địa chỉ cách nhau dấu phẩy phải tách ra: Socket.IO coi cả chuỗi là một địa chỉ rồi từ chối kết nối.
    if CORS_ORIGINS != "*":
        CORS_ORIGINS = [o.strip() for o in CORS_ORIGINS.split(",") if o.strip()]

    # ---------------- Tự phát hiện tấn công + chặn IP (services/security.py) ----------------
    # Ngưỡng đặt theo lưu lượng thật của site và GIỮ KÍN (chỉ nằm trong .env, không trả ra API).
    SECURITY_ENABLED = os.getenv("SECURITY_ENABLED", "true").lower() in ("1", "true", "yes")
    SECURITY_BAN_SECONDS = int(os.getenv("SECURITY_BAN_SECONDS", str(7 * 24 * 3600)))
    # Phản hồi lỗi (400/401/403/404/405) khi CHƯA đăng nhập: quá FAIL_LIMIT lần trong FAIL_WINDOW giây → chặn
    SECURITY_FAIL_LIMIT = int(os.getenv("SECURITY_FAIL_LIMIT", "60"))
    SECURITY_FAIL_WINDOW = int(os.getenv("SECURITY_FAIL_WINDOW", "600"))
    # Yêu cầu có chuỗi tấn công (SQLi, ../, <script, ${jndi:…): quá ATTACK_LIMIT lần trong 1 giờ → chặn
    SECURITY_ATTACK_LIMIT = int(os.getenv("SECURITY_ATTACK_LIMIT", "2"))
    # Chạm đường dẫn bẫy (/.env, /phpmyadmin, /wp-admin…): quá TRAP_LIMIT lần trong 1 giờ → chặn
    SECURITY_TRAP_LIMIT = int(os.getenv("SECURITY_TRAP_LIMIT", "3"))
    # IP / dải IP không bao giờ bị chặn, cách nhau dấu phẩy — IP chung của Trường ra Internet, máy quản trị…
    SECURITY_WHITELIST = os.getenv("SECURITY_WHITELIST", "")
    # IP nội bộ (10.x, 172.16–31.x, 192.168.x, 127.x): mặc định chỉ ghi nhận, KHÔNG chặn — chạy Docker Desktop thì
    # mọi người dùng đều hiện 1 IP nội bộ, chặn nhầm là khoá cả hệ thống. Triển khai trong mạng LAN có IP thật thì bật.
    SECURITY_BAN_PRIVATE = os.getenv("SECURITY_BAN_PRIVATE", "false").lower() in ("1", "true", "yes")
    # Thư báo: ngoài quản trị viên còn gửi thêm cho các địa chỉ này; tối đa N thư báo chặn mỗi giờ (còn lại gom
    # vào thư tóm tắt hằng ngày)
    SECURITY_ALERT_EMAILS = [e.strip() for e in os.getenv("SECURITY_ALERT_EMAILS", "").split(",") if e.strip()]
    SECURITY_ALERT_MAX_PER_HOUR = int(os.getenv("SECURITY_ALERT_MAX_PER_HOUR", "6"))
    # Thư tóm tắt hằng ngày (giờ địa phương), chỉ gửi khi có IP bị chặn hoặc số sự kiện >= ngưỡng
    SECURITY_DIGEST_HOUR = int(os.getenv("SECURITY_DIGEST_HOUR", "7"))
    SECURITY_DIGEST_MIN_EVENTS = int(os.getenv("SECURITY_DIGEST_MIN_EVENTS", "50"))
    # Thông báo đẩy về trình duyệt / máy của quản trị viên khi tự chặn IP (services/securityPush.py): IP đầu tiên
    # báo ngay, các IP bị chặn tiếp trong BATCH giây gom thành một thông báo; tối đa MAX_PER_HOUR thông báo mỗi giờ.
    SECURITY_PUSH_BATCH_SECONDS = int(os.getenv("SECURITY_PUSH_BATCH_SECONDS", "120"))
    SECURITY_PUSH_MAX_PER_HOUR = int(os.getenv("SECURITY_PUSH_MAX_PER_HOUR", "20"))
    # Khoá VAPID (PEM, EC P-256) để ký thông báo đẩy. Để trống: máy chủ tự tạo lần đầu và lưu trong CSDL.
    WEBPUSH_VAPID_PRIVATE_KEY = os.getenv("WEBPUSH_VAPID_PRIVATE_KEY", "")
    # "redis" (dùng chung giữa các tiến trình — mặc định) hoặc "memory" (chỉ dùng khi chạy test)
    SECURITY_STORE = os.getenv("SECURITY_STORE", "redis")

    # Thư mục dùng chung với các container khác (docker-compose.yml đặt sẵn; chạy dev không Docker thì để trống →
    # trang Quản trị báo "chưa nối" cho phần tương ứng):
    #   OPS_GATEWAY_DIR      BE ghi giới hạn tần suất + IP miễn chặn cho nginx (gateway tự nạp lại sau vài giây)
    #   OPS_BACKUP_DIR       thư mục bản sao lưu CSDL (đọc/xoá/tải; ghi yêu cầu "sao lưu ngay"/"khôi phục")
    #   OPS_GATEWAY_LOG_DIR  nhật ký truy cập nginx theo tháng (chỉ đọc)
    OPS_GATEWAY_DIR = os.getenv("OPS_GATEWAY_DIR", "")
    OPS_BACKUP_DIR = os.getenv("OPS_BACKUP_DIR", "")
    OPS_GATEWAY_LOG_DIR = os.getenv("OPS_GATEWAY_LOG_DIR", "")
    # Mặc định ban đầu của lịch sao lưu (docker-compose.yml chuyển từ .env gốc vào); đổi trên trang thì theo trang
    BACKUP_HOUR = int(os.getenv("BACKUP_HOUR", "2"))
    BACKUP_KEEP_DAYS = int(os.getenv("BACKUP_KEEP_DAYS", "14"))
    LOG_KEEP_DAYS = int(os.getenv("LOG_KEEP_DAYS", "400"))

    # Server
    PORT = int(os.getenv("PORT", "5000"))

    # File storage (tài liệu, ghi âm cuộc họp) — nếu UPLOAD_DIR (mặc định hoặc từ .env) là đường dẫn
    # tương đối, quy về tuyệt đối dựa trên BASE_DIR thay vì để Flask tự resolve theo CWD lúc chạy.
    UPLOAD_DIR = os.getenv("UPLOAD_DIR", "uploads")
    if not os.path.isabs(UPLOAD_DIR):
        UPLOAD_DIR = os.path.join(BASE_DIR, UPLOAD_DIR)
    # Chạy trên AWS: khai S3_BUCKET thì tệp lưu lâu dài trên S3, UPLOAD_DIR chỉ còn là chỗ để tạm (xem
    # helpers/S3Storage.py). Để trống = lưu hẳn trên đĩa như cũ. Quyền lấy từ vai trò IAM, không khai khoá ở đây.
    S3_BUCKET = os.getenv("S3_BUCKET", "").strip()
    S3_REGION = os.getenv("S3_REGION", "").strip()
    MAX_CONTENT_LENGTH = int(os.getenv("MAX_CONTENT_LENGTH", str(200 * 1024 * 1024)))  # 200MB
    # Kho tài liệu cá nhân: tổng dung lượng tối đa của mỗi người (MB)
    PERSONAL_DOCS_QUOTA_MB = int(os.getenv("PERSONAL_DOCS_QUOTA_MB", "500"))


def weak_secret_names():
    """Tên các khoá bí mật còn yếu (mặc định/quá ngắn). Rỗng = ổn."""
    return [
        name
        for name in ("SECRET_KEY", "JWT_SECRET_KEY")
        if getattr(Config, name) in _WEAK_SECRETS or len(getattr(Config, name)) < MIN_SECRET_LENGTH
    ]
