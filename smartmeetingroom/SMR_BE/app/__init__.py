from flask import Flask
from flask_cors import CORS

from config import Config, weak_secret_names
from app.models import db
from app.extensions import mail, socketio
from app.helpers.JWTHelper import setup_jwt
from app.helpers.logger import setup_logger
from app.routes.health import health_bp
from app.routes.auth import auth_bp
from app.routes.meeting import meeting_bp
from app.routes.meetingParticipant import meeting_participant_bp
from app.routes.agendaItem import agenda_item_bp
from app.routes.document import document_bp
from app.routes.seatingChart import seating_chart_bp
from app.routes.notification import notification_bp
from app.routes.attendance import attendance_bp
from app.routes.personalNote import personal_note_bp
from app.routes.speakingRequest import speaking_request_bp
from app.routes.screenShare import screen_share_bp
from app.routes.micState import mic_state_bp
from app.routes.meetingRecording import meeting_recording_bp
from app.routes.votingSession import voting_session_bp
from app.routes.meetingMinutes import meeting_minutes_bp
from app.routes.meetingLookup import meeting_lookup_bp
from app.routes.opinion import opinion_bp
from app.routes.user import user_bp
from app.routes.room import room_bp
from app.routes.supportRequest import support_request_bp
from app.routes.admin import admin_bp
from app.routes.donVi import don_vi_bp
from app.routes.aiMeeting import ai_meeting_bp
from app.routes.opinionPoll import opinion_poll_bp
from app.routes.roomCamera import room_camera_bp
from app.routes.auditLog import audit_log_bp
from app.routes.personalDocs import personal_docs_bp
from app.routes.ops import ops_bp
from app.routes.security import security_bp
from app.services.accessLog import setup_access_metrics
from app.services.auditLog import setup_audit
from app.services.security import setup_security
from app import sockets as _sockets  # noqa: F401  # import để đăng ký @socketio.on(...) handler


def create_app():
    weak = weak_secret_names()
    if weak:
        raise RuntimeError(
            f"{', '.join(weak)} đang là giá trị mặc định/quá ngắn (cần >= 32 ký tự ngẫu nhiên) — ai cũng giả mạo "
            "được đăng nhập. Sinh khoá mới:  python -c \"import secrets; print(secrets.token_urlsafe(48))\"  "
            "rồi đặt vào .env."
        )
    app = Flask(__name__)
    app.config.from_object(Config)

    setup_logger()

    @app.after_request
    def _security_headers(resp):
        resp.headers.setdefault("X-Content-Type-Options", "nosniff")
        resp.headers.setdefault("X-Frame-Options", "DENY")
        resp.headers.setdefault("Referrer-Policy", "no-referrer")
        return resp

    # Chặn IP có dấu hiệu tấn công — đăng ký TRƯỚC mọi hook khác để yêu cầu bị chặn không chạm tới DB (services/security.py)
    setup_security(app)

    db.init_app(app)
    mail.init_app(app)
    setup_jwt(app)
    socketio.init_app(
        app,
        message_queue=Config.SOCKETIO_MESSAGE_QUEUE or None,
        cors_allowed_origins=Config.CORS_ORIGINS,
    )

    app.register_blueprint(health_bp, url_prefix="/api/v1")
    app.register_blueprint(room_camera_bp, url_prefix="/api/v1")
    app.register_blueprint(auth_bp, url_prefix="/api/v1/auth")
    app.register_blueprint(meeting_bp, url_prefix="/api/v1/meetings")
    app.register_blueprint(meeting_participant_bp, url_prefix="/api/v1/meetings")
    app.register_blueprint(agenda_item_bp, url_prefix="/api/v1/meetings")
    app.register_blueprint(document_bp, url_prefix="/api/v1/meetings")
    app.register_blueprint(seating_chart_bp, url_prefix="/api/v1/meetings")
    app.register_blueprint(notification_bp, url_prefix="/api/v1/notifications")
    app.register_blueprint(attendance_bp, url_prefix="/api/v1/meetings")
    app.register_blueprint(personal_note_bp, url_prefix="/api/v1/meetings")
    app.register_blueprint(speaking_request_bp, url_prefix="/api/v1/meetings")
    app.register_blueprint(screen_share_bp, url_prefix="/api/v1/meetings")
    app.register_blueprint(mic_state_bp, url_prefix="/api/v1/meetings")
    app.register_blueprint(meeting_recording_bp, url_prefix="/api/v1/meetings")
    app.register_blueprint(voting_session_bp, url_prefix="/api/v1/meetings")
    app.register_blueprint(meeting_minutes_bp, url_prefix="/api/v1/meetings")
    app.register_blueprint(meeting_lookup_bp, url_prefix="/api/v1/meetings")
    app.register_blueprint(opinion_bp, url_prefix="/api/v1/meetings")
    app.register_blueprint(user_bp, url_prefix="/api/v1/users")
    app.register_blueprint(room_bp, url_prefix="/api/v1/rooms")
    app.register_blueprint(support_request_bp, url_prefix="/api/v1/meetings")
    app.register_blueprint(don_vi_bp, url_prefix="/api/v1/don-vi")
    app.register_blueprint(admin_bp, url_prefix="/api/v1/admin")
    app.register_blueprint(ai_meeting_bp, url_prefix="/api/v1/meetings")
    # Lấy ý kiến NGOÀI cuộc họp — không nằm dưới /meetings vì phiếu sống độc lập với cuộc họp.
    app.register_blueprint(opinion_poll_bp, url_prefix="/api/v1/opinion-polls")
    from app.routes.meetingTask import task_bp

    app.register_blueprint(task_bp, url_prefix="/api/v1")
    app.register_blueprint(audit_log_bp, url_prefix="/api/v1/meetings")
    app.register_blueprint(personal_docs_bp, url_prefix="/api/v1/personal-docs")
    app.register_blueprint(security_bp, url_prefix="/api/v1")
    app.register_blueprint(ops_bp, url_prefix="/api/v1")
    # Nhật ký thao tác: ghi tự động sau mỗi API thay đổi dữ liệu thành công (xem services/auditLog.py)
    setup_audit(app)
    # Số yêu cầu / thời gian xử lý / lỗi của API cho trang Truy cập (chỉ trong bộ nhớ)
    setup_access_metrics(app)
    # app.register_blueprint(xxx_bp, url_prefix="/api/v1/xxx")  # đăng ký blueprint mới tại đây

    # expose_headers: cần lộ Content-Range/Accept-Ranges/Content-Length ra JS phía FE (pdfjs) để
    # nó nhận biết server hỗ trợ range request và tải tài liệu lớn theo từng phần thay vì tải hết
    # 1 lần — mặc định flask-cors ẩn hết các header này khi request cross-origin.
    CORS(
        app,
        origins=Config.CORS_ORIGINS,
        expose_headers=["Content-Range", "Accept-Ranges", "Content-Length", "Content-Disposition"],
        # Cho gửi cookie phiên khác origin CHỈ khi đã khai origin cụ thể. Với "*", flask-cors phản chiếu mọi origin —
        # bật credentials lúc đó là để trang cùng tên miền gốc (vd một trang con khác của trường) đọc được dữ liệu.
        # Chạy qua gateway / Vite proxy là cùng origin, không cần CORS.
        supports_credentials=Config.CORS_ORIGINS != "*",
    )

    return app
