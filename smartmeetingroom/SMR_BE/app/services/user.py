import re

from app.helpers.RateLimiter import check_rate
from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.User import User
from config import Config

_EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def is_room_admin(user_id):
    """Quản trị hệ thống: được gán trên trang Quản trị, hoặc email nằm trong ROOM_ADMIN_EMAILS."""
    user = db.session.get(User, user_id)
    return bool(user and user.is_active and (user.is_admin or (user.email or "").lower() in Config.ROOM_ADMIN_EMAILS))


def is_organizer(user_id):
    """Người được lập cuộc họp, tra danh bạ và mời người: mọi tài khoản EMAIL TRƯỜNG còn hoạt động. Tài khoản
    khách (email ngoài trường) thì không. Việc chống lạm dụng nằm ở giới hạn tần suất / số lượng (services/meeting.py)."""
    user = db.session.get(User, user_id)
    return bool(user and user.is_active and not user.is_guest)


def assert_can_search_users(user_id):
    """Danh bạ người dùng (tên, email, đơn vị) chỉ cho tài khoản email trường."""
    if not is_organizer(user_id):
        raise AppError(ErrorCode.GUEST_NOT_ALLOWED, "Chỉ tài khoản email trường mới xem được danh sách người dùng.")


def assert_can_invite(user_id):
    if not is_organizer(user_id):
        raise AppError(ErrorCode.GUEST_NOT_ALLOWED, "Chỉ tài khoản email trường mới mời được người khác.")


def assert_can_organize(user_id):
    """Chỉ tài khoản email trường mới được lập cuộc họp."""
    if not is_organizer(user_id):
        raise AppError(ErrorCode.GUEST_NOT_ALLOWED, "Chỉ tài khoản email trường mới lập được cuộc họp.")


def assert_not_guest(user_id):
    """Danh bạ người dùng chỉ dành cho tài khoản nội bộ. Ai có Gmail cũng đăng nhập được (thành tài
    khoản khách), nên nếu khách cũng tra được danh bạ thì cả trường bị lộ tên/email cho người lạ."""
    user = db.session.get(User, user_id)
    if not user or not user.is_active:
        raise AppError(ErrorCode.FORBIDDEN, "Tài khoản không hợp lệ.")
    if user.is_guest:
        raise AppError(ErrorCode.GUEST_NOT_ALLOWED, "Tài khoản khách không được xem danh sách người dùng.")


def is_guest_email(email):
    """True nếu email KHÔNG thuộc Config.GOOGLE_ALLOWED_DOMAINS — dùng chung cho cả luồng đăng
    nhập Google (services/auth.py::login_with_google) và mời email chưa có tài khoản
    (find_or_create_by_email bên dưới), để 2 nơi này luôn phân loại "khách" giống hệt nhau."""
    return not any(email.endswith(f"@{domain}") for domain in Config.GOOGLE_ALLOWED_DOMAINS)


# Tên miền "mẫu"/nội bộ không bao giờ là hộp thư thật (RFC 2606, 6761) — chặn thẳng, khỏi tra DNS.
_RESERVED_DOMAINS = {"example.com", "example.org", "example.net", "localhost", "localdomain"}
_RESERVED_TLDS = {"example", "test", "invalid", "localhost", "local", "localdomain", "internal", "lan", "home"}
_STRICT_EMAIL_RE = re.compile(r"^[a-z0-9._%+\-]+@[a-z0-9\-]+(?:\.[a-z0-9\-]+)+$")


def is_guest_user(user_id):
    user = db.session.get(User, user_id)
    return bool(user and user.is_guest)


def assert_deliverable_email(email):
    """Chặn email chắc chắn không thật: tên miền mẫu/nội bộ, tên miền không tồn tại hoặc không nhận thư
    (tra MX qua DNS). KHÔNG thể biết hộp thư cụ thể có tồn tại không nếu chưa gửi thử — nên việc mời
    còn bị giới hạn số lượng ở find_or_create_by_email."""
    domain = email.rsplit("@", 1)[1]
    if domain in _RESERVED_DOMAINS or domain.rsplit(".", 1)[-1] in _RESERVED_TLDS:
        raise ValueError("Email thuộc tên miền mẫu/nội bộ, không thể là hộp thư thật.")
    if not Config.EMAIL_DNS_CHECK:
        return

    import dns.exception
    import dns.resolver

    try:
        answers = dns.resolver.resolve(domain, "MX", lifetime=4)
        if all(str(r.exchange) == "." for r in answers):  # "null MX" (RFC 7505): tên miền tuyên bố không nhận thư
            raise ValueError(f"Tên miền {domain} không nhận thư.")
    except dns.resolver.NXDOMAIN:
        raise ValueError(f"Tên miền {domain} không tồn tại.")
    except dns.resolver.NoAnswer:
        try:  # không có MX thì theo RFC dùng bản ghi địa chỉ của chính tên miền
            dns.resolver.resolve(domain, "A", lifetime=4)
        except dns.exception.DNSException:
            raise ValueError(f"Tên miền {domain} không nhận thư.")
    except dns.exception.DNSException:
        raise ValueError("Chưa kiểm tra được tên miền email, vui lòng thử lại sau.")


def find_or_create_by_email(email, inviter_id=None):
    """Mời 1 email chưa từng đăng nhập vào hệ thống — tạo sẵn User (is_guest theo domain, tên tạm
    = email) để có thể thêm ngay vào cuộc họp; khi họ đăng nhập Google lần đầu bằng đúng email này,
    login_with_google() sẽ nhận diện user đã tồn tại (khớp theo email) thay vì tạo trùng, nên thấy
    ngay các cuộc họp đã được mời từ trước.

    Mỗi tài khoản mới là một dòng trong DB mà không ai xác minh được chủ hộp thư — nên: email phải đúng
    định dạng + tên miền thật, và mỗi người chỉ được tạo tối đa INVITE_LIMIT_PER_HOUR tài khoản mới/giờ."""
    email = (email or "").strip().lower()
    if len(email) > 254 or not _STRICT_EMAIL_RE.match(email):
        raise ValueError("Email không hợp lệ.")
    if is_guest_email(email) and not Config.ALLOW_GUEST_INVITE:
        domains = ", ".join("@" + d for d in Config.GOOGLE_ALLOWED_DOMAINS)
        raise ValueError(f"Chỉ mời được email của trường ({domains}).")

    user = User.query.filter_by(email=email).first()
    if user:
        return user

    assert_deliverable_email(email)
    if inviter_id is not None:
        check_rate(f"invite:{inviter_id}", Config.INVITE_LIMIT_PER_HOUR, 3600)

    try:
        user = User(email=email, ho_va_ten=email, is_guest=is_guest_email(email))
        db.session.add(user)
        db.session.commit()
        return user
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi mời email: {str(e)}")


def search_users(query=None, limit=20, don_vi_id=None):
    """Tìm người dùng theo tên/email — phục vụ các UI chọn người (chủ trì, thành viên, gán chỗ
    ngồi...). don_vi_id lọc theo đơn vị — dùng để "chọn cả đơn vị" khi thêm thành viên tham dự vào
    cuộc họp (xem CreateMeetingPage/MemberChairPicker bên FE), nên trần limit cao hơn tìm tên/email
    thường (1 đơn vị có thể có hơn 50 người)."""
    # Chỉ người điều hành mới gọi tới đây (routes/user.py → assert_can_search_users), nên mở ô chọn người là
    # thấy luôn vài người đầu danh sách; vẫn giới hạn số dòng mỗi lần + tần suất gọi để không cào được cả danh bạ.
    query = (query or "").strip()

    q = User.query.filter_by(is_active=True)
    if not Config.ALLOW_GUEST_INVITE:  # không cho mời khách thì danh bạ cũng chỉ hiện người trong trường
        q = q.filter_by(is_guest=False)

    if query:
        like = f"%{query}%"
        q = q.filter((User.ho_va_ten.ilike(like)) | (User.email.ilike(like)))

    if don_vi_id is not None:
        q = q.filter_by(don_vi_id=don_vi_id)

    max_limit = 200 if don_vi_id is not None else 20
    return q.order_by(User.ho_va_ten).limit(min(limit, max_limit)).all()
