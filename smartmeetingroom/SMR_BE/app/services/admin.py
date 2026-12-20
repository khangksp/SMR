"""Trang Quản trị: gán người quản trị và trưởng đơn vị ngay trên web, không phải sửa file cấu hình hay DB."""

from sqlalchemy import func, or_

from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.DonVi import DonVi
from app.models.User import User
from app.services.user import is_room_admin
from config import Config


def assert_admin(current_user_id):
    if not is_room_admin(current_user_id):
        raise AppError(ErrorCode.FORBIDDEN, "Chỉ quản trị viên mới thực hiện được thao tác này.")


def _from_config(user):
    return (user.email or "").lower() in Config.ROOM_ADMIN_EMAILS


def _admin_dict(user):
    return {
        "id": user.id,
        "ho_va_ten": user.ho_va_ten,
        "email": user.email,
        "don_vi": user.don_vi.to_dict() if user.don_vi else None,
        # Khai báo trong ROOM_ADMIN_EMAILS: chốt an toàn, không gỡ được trên web.
        "from_config": _from_config(user),
    }


def list_admins(current_user_id):
    assert_admin(current_user_id)
    users = (
        User.query.filter(or_(User.is_admin.is_(True), func.lower(User.email).in_(Config.ROOM_ADMIN_EMAILS)))
        .order_by(User.ho_va_ten)
        .all()
    )
    return [_admin_dict(u) for u in users]


def set_admin(current_user_id, user_id, is_admin):
    assert_admin(current_user_id)
    user = db.session.get(User, user_id)
    if not user or not user.is_active:
        raise ValueError("Không tìm thấy người dùng.")
    if is_admin:
        if user.is_guest:
            raise AppError(ErrorCode.GUEST_NOT_ALLOWED, "Tài khoản khách không làm quản trị viên được.")
    else:
        if user.id == current_user_id:
            raise ValueError("Không tự gỡ quyền quản trị của chính mình được, hãy nhờ quản trị viên khác.")
        if _from_config(user):
            raise ValueError("Người này được khai báo trong cấu hình hệ thống nên không gỡ được trên web.")
    user.is_admin = bool(is_admin)
    db.session.commit()
    return _admin_dict(user)


def set_unit_head(current_user_id, don_vi_id, user_id):
    """Gán trưởng đơn vị; `user_id` rỗng là bỏ trống. Một người được làm trưởng nhiều đơn vị."""
    assert_admin(current_user_id)
    don_vi = db.session.get(DonVi, don_vi_id)
    if not don_vi:
        raise ValueError("Không tìm thấy đơn vị.")
    if user_id is not None:
        user = db.session.get(User, user_id)
        if not user or not user.is_active:
            raise ValueError("Không tìm thấy người dùng.")
        if user.is_guest:
            raise AppError(ErrorCode.GUEST_NOT_ALLOWED, "Tài khoản khách không làm trưởng đơn vị được.")
    don_vi.truong_don_vi_user_id = user_id
    db.session.commit()
    return don_vi


# ---------------- Khu quản trị: tổng quan, người dùng, đơn vị ----------------


def _local_now():
    from datetime import datetime, timedelta, timezone

    return datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(hours=7)


def overview(current_user_id):
    """Số liệu + tình trạng các dịch vụ đi kèm cho trang Tổng quan của khu quản trị."""
    from datetime import timedelta

    from app.helpers import FCMHelper
    from app.models.AuditLog import AuditLog
    from app.models.DeviceToken import DeviceToken
    from app.models.Document.document import Document
    from app.models.Meeting import Meeting
    from app.models.MeetingTask import MeetingTask
    from app.models.Room import Room
    from app.services.accessLog import online_user_ids

    assert_admin(current_user_id)
    now_local = _local_now()
    day_start = now_local.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(hours=7)
    month_start = now_local.replace(day=1, hour=0, minute=0, second=0, microsecond=0) - timedelta(hours=7)

    users = dict(
        tong=User.query.count(),
        hoat_dong=User.query.filter(User.is_active.is_(True)).count(),
        bi_khoa=User.query.filter(User.is_active.is_(False)).count(),
        khach=User.query.filter(User.is_guest.is_(True)).count(),
        quan_tri=User.query.filter(
            or_(User.is_admin.is_(True), func.lower(User.email).in_(Config.ROOM_ADMIN_EMAILS))
        ).count(),
        co_app=db.session.query(func.count(func.distinct(DeviceToken.user_id))).scalar() or 0,
    )
    by_status = dict(db.session.query(Meeting.trang_thai, func.count(Meeting.id)).group_by(Meeting.trang_thai).all())
    meetings = dict(
        tong=sum(by_status.values()),
        theo_trang_thai=by_status,
        thang_nay=Meeting.query.filter(Meeting.thoi_gian_bat_dau >= month_start).count(),
    )
    today = now_local.date()
    tasks = dict(
        tong=MeetingTask.query.count(),
        chua_xong=MeetingTask.query.filter(MeetingTask.trang_thai != "HOAN_THANH").count(),
        qua_han=MeetingTask.query.filter(MeetingTask.trang_thai != "HOAN_THANH", MeetingTask.thoi_han < today).count(),
    )
    mail_mode = "outbox" if Config.MAIL_OUTBOX_DIR else ("smtp" if Config.MAIL_USERNAME and Config.MAIL_PASSWORD else "off")
    services = [
        {
            "key": "mail",
            "ten": "Gửi thư (thư mời, nhắc lịch)",
            "ok": mail_mode == "smtp",
            "mo_ta": {
                "smtp": f"Gửi thật qua {Config.MAIL_SERVER}",
                "outbox": "Đang ghi thư ra thư mục (chế độ thử), KHÔNG gửi thật",
                "off": "Chưa cấu hình tài khoản gửi thư",
            }[mail_mode],
        },
        {
            "key": "push",
            "ten": "Thông báo đẩy lên app",
            "ok": FCMHelper.is_available(),
            "mo_ta": "Firebase đã cấu hình" if FCMHelper.is_available() else "Chưa cấu hình Firebase",
        },
        {
            "key": "ai",
            "ten": "AI Meeting (chép lời, dự thảo biên bản)",
            "ok": bool(Config.AI_MEETING_STT_URL),
            "mo_ta": Config.AI_MEETING_STT_URL or "Chưa cấu hình",
        },
        {
            "key": "google",
            "ten": "Đăng nhập Google",
            "ok": bool(Config.GOOGLE_CLIENT_ID),
            "mo_ta": "Tên miền trường: " + ", ".join(Config.GOOGLE_ALLOWED_DOMAINS) if Config.GOOGLE_CLIENT_ID else "Chưa cấu hình",
        },
    ]
    return {
        "nguoi_dung": users,
        "don_vi": DonVi.query.count(),
        "phong_hop": Room.query.count(),
        "cuoc_hop": meetings,
        "tai_lieu": Document.query.count(),
        "cong_viec": tasks,
        "thao_tac_hom_nay": AuditLog.query.filter(AuditLog.created_at >= day_start).count(),
        "truc_tuyen": len(online_user_ids()),
        "dich_vu": services,
        "gan_day": [a.to_dict() for a in AuditLog.query.order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(8)],
    }


def _user_admin_dict(user):
    return {
        "id": user.id,
        "email": user.email,
        "ho_va_ten": user.ho_va_ten,
        "so_dien_thoai": user.so_dien_thoai,
        "don_vi_id": user.don_vi_id,
        "don_vi": {"id": user.don_vi.id, "ten_don_vi": user.don_vi.ten_don_vi} if user.don_vi else None,
        "is_active": user.is_active,
        "is_guest": user.is_guest,
        "is_admin": bool(user.is_admin or _from_config(user)),
        "admin_from_config": _from_config(user),
        "created_at": _iso(user.created_at),
    }


def _iso(value):
    from app.helpers.DateTimeHelper import to_iso_utc

    return to_iso_utc(value)


def list_users(current_user_id, args):
    """Danh sách người dùng cho khu quản trị — kể cả tài khoản đã khoá (khác ô tìm người thường)."""
    from app.helpers.PaginationHelper import paginate, parse_pagination

    assert_admin(current_user_id)
    q = User.query
    text = (args.get("q") or "").strip()
    if text:
        like = f"%{text}%"
        q = q.filter(or_(User.ho_va_ten.ilike(like), User.email.ilike(like), User.so_dien_thoai.ilike(like)))
    if args.get("don_vi_id"):
        if args["don_vi_id"] == "none":
            q = q.filter(User.don_vi_id.is_(None))
        else:
            try:
                q = q.filter(User.don_vi_id == int(args["don_vi_id"]))
            except ValueError:
                raise ValueError("don_vi_id phải là số.")
    status = args.get("trang_thai")
    if status == "active":
        q = q.filter(User.is_active.is_(True))
    elif status == "locked":
        q = q.filter(User.is_active.is_(False))
    elif status == "guest":
        q = q.filter(User.is_guest.is_(True))
    elif status == "admin":
        q = q.filter(or_(User.is_admin.is_(True), func.lower(User.email).in_(Config.ROOM_ADMIN_EMAILS)))
    page, page_size = parse_pagination(args)
    data = paginate(q.order_by(User.ho_va_ten, User.id), page, page_size, _user_admin_dict)
    # Lần cuối dùng hệ thống + đang trực tuyến (trang Truy cập ghi nhận)
    from app.services.accessLog import last_seen_map, online_user_ids

    seen = last_seen_map([u["id"] for u in data["items"]])
    online = online_user_ids()
    for u in data["items"]:
        u["hoat_dong_gan_nhat"] = seen.get(u["id"])
        u["dang_truc_tuyen"] = u["id"] in online
    return data


def update_user(current_user_id, user_id, data):
    """Khoá / mở khoá tài khoản, đổi đơn vị. Khoá có hiệu lực ngay (JWTHelper chặn token của người bị khoá)."""
    assert_admin(current_user_id)
    user = db.session.get(User, user_id)
    if not user:
        raise AppError(ErrorCode.NOT_FOUND, "Không tìm thấy người dùng.")
    if "is_active" in data:
        active = bool(data["is_active"])
        if not active:
            if user.id == current_user_id:
                raise ValueError("Không tự khoá tài khoản của chính mình được.")
            if _from_config(user):
                raise ValueError("Người này được khai báo trong cấu hình hệ thống nên không khoá được trên web.")
        user.is_active = active
    if "don_vi_id" in data:
        don_vi_id = data["don_vi_id"]
        if don_vi_id is not None:
            if not db.session.get(DonVi, don_vi_id):
                raise ValueError("Không tìm thấy đơn vị.")
        user.don_vi_id = don_vi_id
    db.session.commit()
    return _user_admin_dict(user)


def list_don_vi_admin(current_user_id):
    assert_admin(current_user_id)
    counts = dict(
        db.session.query(User.don_vi_id, func.count(User.id))
        .filter(User.don_vi_id.isnot(None))
        .group_by(User.don_vi_id)
        .all()
    )
    return [{**d.to_dict(), "so_nguoi": counts.get(d.id, 0)} for d in DonVi.query.order_by(DonVi.ten_don_vi).all()]


def _clean_name(data):
    name = " ".join((data.get("ten_don_vi") or "").split())
    if not name:
        raise ValueError("Tên đơn vị không được để trống.")
    if len(name) > 255:
        raise ValueError("Tên đơn vị quá dài (tối đa 255 ký tự).")
    return name


def _assert_unique_name(name, except_id=None):
    # So bằng casefold trong Python: lower() của SQL không hạ chữ có dấu ở mọi CSDL ("Đ"), danh mục đơn vị lại ít
    key = name.casefold()
    if any(d.id != except_id and d.ten_don_vi.casefold() == key for d in DonVi.query.all()):
        raise AppError(ErrorCode.INVALID_STATE, f"Đã có đơn vị tên \"{name}\".")


def create_don_vi(current_user_id, data):
    assert_admin(current_user_id)
    name = _clean_name(data)
    _assert_unique_name(name)
    don_vi = DonVi(ten_don_vi=name)
    db.session.add(don_vi)
    db.session.commit()
    return {**don_vi.to_dict(), "so_nguoi": 0}


def update_don_vi(current_user_id, don_vi_id, data):
    assert_admin(current_user_id)
    don_vi = db.session.get(DonVi, don_vi_id)
    if not don_vi:
        raise AppError(ErrorCode.NOT_FOUND, "Không tìm thấy đơn vị.")
    name = _clean_name(data)
    _assert_unique_name(name, except_id=don_vi.id)
    don_vi.ten_don_vi = name
    db.session.commit()
    return {**don_vi.to_dict(), "so_nguoi": User.query.filter_by(don_vi_id=don_vi.id).count()}


def delete_don_vi(current_user_id, don_vi_id):
    """Chỉ xoá đơn vị trống: còn người thì phải chuyển họ sang đơn vị khác trước (tránh mất đơn vị hàng loạt)."""
    assert_admin(current_user_id)
    don_vi = db.session.get(DonVi, don_vi_id)
    if not don_vi:
        raise AppError(ErrorCode.NOT_FOUND, "Không tìm thấy đơn vị.")
    members = User.query.filter_by(don_vi_id=don_vi.id).count()
    if members:
        raise AppError(ErrorCode.INVALID_STATE, f"Đơn vị còn {members} người, hãy chuyển họ sang đơn vị khác trước khi xoá.")
    db.session.delete(don_vi)
    db.session.commit()
    return {"id": don_vi_id}
