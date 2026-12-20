import requests as _requests
from cachecontrol import CacheControl
from google.auth import exceptions as google_auth_exceptions
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token

from datetime import datetime, timedelta, timezone

from flask_jwt_extended import create_access_token, create_refresh_token, decode_token

from app.helpers.errors import AppError, ErrorCode
from app.helpers.logger import setup_logger
from app.models import db
from app.models.DonVi import DonVi
from app.models.RevokedToken import RevokedToken
from app.models.User import User
from app.services.user import is_guest_email
from config import Config

logger = setup_logger()
# Chứng chỉ công khai của Google (dùng để verify ID token) được cache theo header Cache-Control của
# Google (~vài giờ) — không phải ra Internet ở mỗi lần đăng nhập. Không cache thì mỗi login = 1 request
# tới googleapis.com, mạng chậm/IPv6 hỏng là login treo hàng chục giây.
_google_request = google_requests.Request(session=CacheControl(_requests.Session()))


def login_with_google(data):
    """Xác thực bằng Google ID token — nguồn đăng nhập DUY NHẤT của hệ thống.
    Chấp nhận BẤT KỲ email Google đã xác minh nào (không chặn theo domain); email không thuộc
    Config.GOOGLE_ALLOWED_DOMAINS được đăng nhập nhưng đánh dấu is_guest=True (tài khoản khách —
    xem User.is_guest). Tự tạo User ở lần đăng nhập đầu tiên (không có luồng đăng ký riêng)."""
    token = data.get("id_token")
    if not token:
        raise ValueError("id_token là bắt buộc.")

    if not Config.GOOGLE_CLIENT_ID:
        raise Exception("Server chưa cấu hình GOOGLE_CLIENT_ID.")

    try:
        # clock_skew_in_seconds: chấp nhận đồng hồ server lệch vài chục giây so với Google — nếu không,
        # máy chậm giờ vài giây sẽ bị "Token used too early" ngay sau khi Google phát token.
        claims = google_id_token.verify_oauth2_token(
            token, _google_request, Config.GOOGLE_CLIENT_ID, clock_skew_in_seconds=60
        )
    except (ValueError, google_auth_exceptions.GoogleAuthError) as e:
        # Ghi lý do thật (sai audience, hết hạn, lệch giờ, không tải được cert Google...) để debug —
        # message trả về client giữ chung chung ở production, chỉ kèm chi tiết khi development.
        logger.warning(f"Xác thực Google ID token thất bại: {e}")
        detail = f" ({e})" if Config.ENVIRONMENT == "development" else ""
        raise AppError(ErrorCode.GOOGLE_TOKEN_INVALID, f"Token Google không hợp lệ hoặc đã hết hạn.{detail}")

    if not claims.get("email_verified"):
        raise ValueError("Email Google chưa được xác minh.")

    email = (claims.get("email") or "").strip().lower()
    is_guest = is_guest_email(email)

    user = User.query.filter_by(email=email).first()

    if user and not user.is_active:
        err = AppError(ErrorCode.ACCOUNT_LOCKED, "Tài khoản đã bị khoá.")
        err.email = email  # để lịch sử đăng nhập (trang Truy cập) ghi được ai bị chặn
        raise err

    try:
        if not user:
            user = User(email=email, ho_va_ten=claims.get("name") or email, is_guest=is_guest)
            db.session.add(user)
        else:
            if claims.get("name") and claims["name"] != user.ho_va_ten:
                user.ho_va_ten = claims["name"]
            # domain cho phép có thể đổi theo thời gian (cấu hình GOOGLE_ALLOWED_DOMAINS) — đồng bộ
            # lại is_guest mỗi lần đăng nhập thay vì chỉ chốt 1 lần lúc tạo tài khoản.
            user.is_guest = is_guest
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi đăng nhập bằng Google: {str(e)}")

    return user, issue_tokens(user)


def issue_tokens(user):
    """Cặp access (ngắn hạn) + refresh (dài hạn) cho 1 user. identity lưu dạng string (xem
    helpers/AuthHelper.py)."""
    identity = str(user.id)
    return {
        "access_token": create_access_token(identity=identity),
        "refresh_token": create_refresh_token(identity=identity),
    }


def _jwt_expires_at(payload):
    exp = payload.get("exp")
    return datetime.fromtimestamp(exp, tz=timezone.utc).replace(tzinfo=None) if exp else datetime.utcnow()


def revoke_token(payload):
    """Đưa 1 token (đã decode) vào blocklist theo jti — idempotent."""
    jti = payload.get("jti")
    if not jti or db.session.get(RevokedToken, jti):
        return
    db.session.add(
        RevokedToken(
            jti=jti,
            token_type=payload.get("type", "access"),
            user_id=int(payload.get("sub", 0) or 0),
            expires_at=_jwt_expires_at(payload),
        )
    )


def is_token_revoked(jti):
    if not jti:
        return False
    return db.session.get(RevokedToken, jti) is not None


def refresh_tokens(refresh_payload):
    """Cấp cặp token mới từ refresh token hợp lệ (route đã @jwt_required(refresh=True) kiểm tra
    chữ ký/hạn/blocklist). Xoay vòng: thu hồi refresh token cũ ngay để 1 refresh token chỉ dùng
    được đúng 1 lần — bị lộ cũng không dùng lại được."""
    user = get_user_by_id(int(refresh_payload["sub"]))
    if not user.is_active:
        raise AppError(ErrorCode.ACCOUNT_LOCKED, "Tài khoản đã bị khoá.")
    try:
        revoke_token(refresh_payload)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi gia hạn phiên đăng nhập: {str(e)}")
    return user, issue_tokens(user)


def logout(access_payload, refresh_token=None):
    """Thu hồi access token hiện tại + refresh token (nếu client gửi kèm) và dọn các dòng blocklist
    đã quá hạn. refresh_token sai/hết hạn thì bỏ qua (logout vẫn thành công)."""
    try:
        revoke_token(access_payload)
        if refresh_token:
            try:
                payload = decode_token(refresh_token, allow_expired=True)
                if payload.get("type") == "refresh" and payload.get("sub") == access_payload.get("sub"):
                    revoke_token(payload)
            except Exception:
                pass
        purge_expired_revoked_tokens()
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi đăng xuất: {str(e)}")


def revoke_refresh_only(refresh_token):
    """Đăng xuất khi access token đã hết hạn (web): chỉ thu hồi refresh token — phải đúng chữ ký của hệ thống."""
    try:
        payload = decode_token(refresh_token, allow_expired=True)
    except Exception:
        return
    if payload.get("type") != "refresh":
        return
    try:
        revoke_token(payload)
        purge_expired_revoked_tokens()
        db.session.commit()
    except Exception:
        db.session.rollback()
        raise


def purge_expired_revoked_tokens():
    """Xoá dòng blocklist của token đã tự hết hạn (không còn cần chặn). Không tự commit."""
    RevokedToken.query.filter(RevokedToken.expires_at < datetime.utcnow() - timedelta(minutes=5)).delete(
        synchronize_session=False
    )


def get_user_by_id(user_id):
    user = db.session.get(User, user_id)
    if not user:
        raise ValueError("Không tìm thấy người dùng.")
    return user


def update_my_profile(user_id, data):
    """Cập nhật hồ sơ của chính người đang đăng nhập — hiện chỉ cho tự gán đơn vị (User.don_vi_id,
    xem models/DonVi.py). "don_vi_id": null để bỏ gán."""
    user = get_user_by_id(user_id)

    if "don_vi_id" in data:
        don_vi_id = data["don_vi_id"]
        if don_vi_id is not None and not db.session.get(DonVi, don_vi_id):
            raise ValueError("Đơn vị không tồn tại.")
        user.don_vi_id = don_vi_id

    try:
        db.session.commit()
        return user
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi cập nhật hồ sơ: {str(e)}")
