"""Cài đặt bảo mật + vận hành: một chỗ đọc cho mọi phần (tự chặn IP, thư cảnh báo, giới hạn tần suất nginx, sao lưu).

- Ngưỡng bảo mật (tự chặn IP, thư cảnh báo, giới hạn tần suất, IP miễn chặn) CỐ ĐỊNH theo cấu hình: mặc định trong
  config.py, đổi khi triển khai bằng SECURITY_* trong SMR_BE/.env. Ít khi phải chỉnh nên không đưa lên trang.
- Lịch sao lưu (EDITABLE) thì quản trị viên đổi trên trang Quản trị → Sao lưu; lưu ở bảng system_setting (khoá
  "security"), đọc lại từ CSDL tối đa 10 giây một lần.

Phần nginx (giới hạn tần suất, IP miễn giới hạn) và lịch sao lưu nằm ở container khác: services/opsFiles.py ghi tệp
cho gateway / dịch vụ backup đọc.
"""

import ipaddress
import re
import threading
import time

from app.helpers.logger import setup_logger
from config import Config

log = setup_logger()

SETTING_KEY = "security"
_CACHE_SECONDS = 10
_EMAIL = re.compile(r"^[^@\s<>\"',;]+@[^@\s<>\"',;]+\.[^@\s<>\"',;]+$")


def _env_whitelist():
    return [p.strip() for p in (Config.SECURITY_WHITELIST or "").split(",") if p.strip()]


# tên → (kiểu, mặc định (hàm, đọc Config lúc gọi), nhỏ nhất, lớn nhất, nhóm, nhãn)
FIELDS = {
    # Tự chặn IP
    "enabled": ("bool", lambda: Config.SECURITY_ENABLED, None, None, "Tự chặn IP", "Bật tự phát hiện và tự chặn IP"),
    "ban_hours": ("int", lambda: max(1, Config.SECURITY_BAN_SECONDS // 3600), 1, 8760, "Tự chặn IP", "Chặn trong (giờ)"),
    "attack_limit": ("int", lambda: Config.SECURITY_ATTACK_LIMIT, 1, 1000, "Tự chặn IP",
                     "Chuỗi tấn công / công cụ dò quét: số lần trong 1 giờ thì chặn"),
    "trap_limit": ("int", lambda: Config.SECURITY_TRAP_LIMIT, 1, 1000, "Tự chặn IP",
                   "Chạm đường dẫn bẫy: số lần trong 1 giờ thì chặn"),
    "fail_limit": ("int", lambda: Config.SECURITY_FAIL_LIMIT, 5, 100000, "Tự chặn IP",
                   "Lỗi khi chưa đăng nhập: số lần"),
    "fail_window_minutes": ("int", lambda: max(1, Config.SECURITY_FAIL_WINDOW // 60), 1, 1440, "Tự chặn IP",
                            "… trong bao nhiêu phút"),
    "ban_private": ("bool", lambda: Config.SECURITY_BAN_PRIVATE, None, None, "Tự chặn IP",
                    "Tự chặn cả IP nội bộ (mạng LAN)"),
    # Miễn chặn
    "whitelist": ("ip_list", _env_whitelist, 0, 200, "Miễn chặn",
                  "IP / dải IP không bao giờ bị chặn và không bị giới hạn tần suất"),
    # Thư cảnh báo
    "alert_emails": ("email_list", lambda: list(Config.SECURITY_ALERT_EMAILS), 0, 20, "Thư cảnh báo",
                     "Địa chỉ nhận thư cảnh báo"),
    "alert_max_per_hour": ("int", lambda: Config.SECURITY_ALERT_MAX_PER_HOUR, 0, 100, "Thư cảnh báo",
                           "Tối đa bao nhiêu thư cảnh báo mỗi giờ (0 = không gửi thư ngay)"),
    "digest_enabled": ("bool", lambda: True, None, None, "Thư cảnh báo", "Gửi thư tóm tắt mỗi sáng"),
    "digest_hour": ("int", lambda: Config.SECURITY_DIGEST_HOUR, 0, 23, "Thư cảnh báo", "Giờ gửi thư tóm tắt"),
    "digest_min_events": ("int", lambda: Config.SECURITY_DIGEST_MIN_EVENTS, 1, 100000, "Thư cảnh báo",
                          "Chỉ gửi tóm tắt khi có IP bị chặn hoặc từ chừng này dấu hiệu"),
    # Giới hạn tần suất ở nginx
    # Cả phòng họp chung một wifi là chung một IP: mức dưới đây đủ cho 45 người cùng mở trang, đăng nhập, vào họp
    "rate_api_per_sec": ("int", lambda: 200, 1, 1000, "Giới hạn tần suất", "API: số yêu cầu mỗi giây / IP"),
    "burst_api": ("int", lambda: 1500, 1, 10000, "Giới hạn tần suất", "API: cho dồn tối đa"),
    "rate_web_per_sec": ("int", lambda: 200, 1, 1000, "Giới hạn tần suất", "Trang web: số yêu cầu mỗi giây / IP"),
    "burst_web": ("int", lambda: 1500, 1, 10000, "Giới hạn tần suất", "Trang web: cho dồn tối đa"),
    "rate_auth_per_min": ("int", lambda: 60, 1, 600, "Giới hạn tần suất",
                          "Đăng nhập, gia hạn phiên, mời người dùng: số lần mỗi phút / IP"),
    "burst_auth": ("int", lambda: 150, 1, 1000, "Giới hạn tần suất", "Đăng nhập…: cho dồn tối đa"),
    "conn_per_ip": ("int", lambda: 1000, 10, 100000, "Giới hạn tần suất", "Số kết nối cùng lúc tối đa / IP"),
    # Sao lưu + nhật ký máy chủ web
    "backup_enabled": ("bool", lambda: True, None, None, "Sao lưu", "Tự sao lưu CSDL mỗi đêm"),
    "backup_hour": ("int", lambda: Config.BACKUP_HOUR, 0, 23, "Sao lưu", "Giờ sao lưu"),
    "backup_keep_days": ("int", lambda: Config.BACKUP_KEEP_DAYS, 1, 3650, "Sao lưu", "Giữ bản sao lưu bao nhiêu ngày"),
    "log_keep_days": ("int", lambda: Config.LOG_KEEP_DAYS, 7, 3650, "Sao lưu", "Giữ nhật ký máy chủ web bao nhiêu ngày"),
}

# Mục đổi được trên trang. Mục khác dù có giá trị cũ lưu trong CSDL cũng bị bỏ qua — luôn theo cấu hình.
EDITABLE = ("backup_enabled", "backup_hour", "backup_keep_days", "log_keep_days")

_cache = {"at": 0.0, "overrides": None, "ok": True}
_lock = threading.Lock()


def invalidate():
    with _lock:
        _cache["at"] = 0.0
        _cache["overrides"] = None
        _cache["ok"] = True


def _load_overrides():
    from app.models import db
    from app.models.SystemSetting import SystemSetting

    try:
        row = db.session.get(SystemSetting, SETTING_KEY)
        return (dict(row.gia_tri) if row and isinstance(row.gia_tri, dict) else {}), True
    except Exception as e:  # CSDL tạm lỗi: dùng mặc định, không làm hỏng yêu cầu
        log.warning(f"opsSettings: không đọc được cài đặt ({e}) — dùng mặc định.")
        try:
            db.session.rollback()
        except Exception:
            pass
        return {}, False


def _overrides():
    now = time.monotonic()
    with _lock:
        if _cache["overrides"] is not None and now - _cache["at"] < _CACHE_SECONDS:
            return _cache["overrides"]
    data, ok = _load_overrides()
    with _lock:
        _cache["overrides"], _cache["at"], _cache["ok"] = data, now, ok
    return data


def loaded_from_db():
    """False nếu lần đọc gần nhất không tới được CSDL (đang dùng tạm mặc định) — khi đó đừng ghi cài đặt ra tệp
    cho gateway / sao lưu, kẻo đè mất cài đặt quản trị viên đã lưu."""
    _overrides()
    with _lock:
        return _cache["ok"]


def defaults():
    return {k: f[1]() for k, f in FIELDS.items()}


def get():
    """Cài đặt đang dùng: theo cấu hình, riêng mục EDITABLE lấy giá trị quản trị viên đã lưu (lưu hỏng thì bỏ qua)."""
    out = defaults()
    for k, v in _overrides().items():
        if k in EDITABLE:
            try:
                out[k] = _clean(k, v)
            except ValueError:
                pass
    return out


def value(name):
    return get()[name]


def _clean(name, v):
    kind, _, lo, hi, _, label = FIELDS[name]
    if kind == "bool":
        if not isinstance(v, bool):
            raise ValueError(f"{label}: phải là bật/tắt.")
        return v
    if kind == "int":
        if isinstance(v, bool) or not isinstance(v, (int, float, str)):
            raise ValueError(f"{label}: phải là số.")
        if isinstance(v, float) and not v.is_integer():
            raise ValueError(f"{label}: phải là số nguyên.")
        try:
            n = int(v)
        except (TypeError, ValueError):
            raise ValueError(f"{label}: phải là số nguyên.")
        if not lo <= n <= hi:
            raise ValueError(f"{label}: phải từ {lo} đến {hi}.")
        return n
    if not isinstance(v, list):
        raise ValueError(f"{label}: phải là danh sách.")
    items = []
    for raw in v:
        s = str(raw).strip()
        if not s:
            continue
        if kind == "ip_list":
            try:
                net = ipaddress.ip_network(s, strict=False)
            except ValueError:
                raise ValueError(f"{label}: “{s[:60]}” không phải địa chỉ IP hay dải IP hợp lệ.")
            # gõ nhầm 0.0.0.0/0 là bỏ hết bảo vệ cho cả Internet — chặn dải quá rộng
            if net.prefixlen < (8 if net.version == 4 else 32):
                raise ValueError(f"{label}: dải “{s[:60]}” quá rộng (IPv4 tối thiểu /8, IPv6 tối thiểu /32).")
            s = str(net)
        else:
            s = s.lower()
            if len(s) > 254 or not _EMAIL.match(s):
                raise ValueError(f"{label}: “{s[:60]}” không phải địa chỉ email hợp lệ.")
        if s not in items:
            items.append(s)
    if len(items) > hi:
        raise ValueError(f"{label}: tối đa {hi} mục.")
    return items


def save(user_id, data):
    """Lưu các trường gửi lên (trường không gửi giữ nguyên). Trả về (cài đặt cũ, cài đặt mới, các trường đổi)."""
    from app.models import db
    from app.models.SystemSetting import SystemSetting

    if not isinstance(data, dict):
        raise ValueError("Dữ liệu cài đặt không hợp lệ.")
    unknown = [k for k in data if k not in FIELDS]
    if unknown:
        raise ValueError(f"Không có cài đặt: {', '.join(unknown[:5])}.")
    fixed = [FIELDS[k][5] for k in data if k not in EDITABLE]
    if fixed:
        raise ValueError(f"Mục này cố định trong cấu hình, không đổi trên trang: {'; '.join(fixed[:3])}.")
    cleaned = {k: _clean(k, v) for k, v in data.items()}
    before = get()
    row = db.session.get(SystemSetting, SETTING_KEY)
    if row is None:
        row = SystemSetting(khoa=SETTING_KEY, gia_tri={})
        db.session.add(row)
    row.gia_tri = {**(row.gia_tri or {}), **cleaned}
    row.updated_by = user_id
    db.session.commit()
    invalidate()
    after = get()
    changed = [k for k in FIELDS if before[k] != after[k]]
    return before, after, changed


def reset(user_id, names=None):
    """Đưa các trường (mặc định: tất cả mục đổi được) về mặc định của cấu hình."""
    if names is not None and any(n not in EDITABLE for n in names):
        raise ValueError("Chỉ đặt lại được các mục đổi trên trang.")
    from app.models import db
    from app.models.SystemSetting import SystemSetting

    before = get()
    row = db.session.get(SystemSetting, SETTING_KEY)
    if row is not None:
        keep = {} if names is None else {k: v for k, v in (row.gia_tri or {}).items() if k not in names}
        row.gia_tri = keep
        row.updated_by = user_id
        db.session.commit()
    invalidate()
    after = get()
    return before, after, [k for k in FIELDS if before[k] != after[k]]


def overridden():
    """Các mục quản trị viên đã đổi trên trang (còn lại đang theo cấu hình)."""
    return sorted(k for k in _overrides() if k in EDITABLE)


def describe():
    """Mô tả trường cho trang quản trị: kiểu, giới hạn, nhóm, nhãn."""
    return [
        {"name": k, "type": f[0], "min": f[2], "max": f[3], "group": f[4], "label": f[5]}
        for k, f in FIELDS.items()
        if k in EDITABLE
    ]


def updated_info():
    from app.models import db
    from app.models.SystemSetting import SystemSetting
    from app.models.User import User

    row = db.session.get(SystemSetting, SETTING_KEY)
    if not row or not row.gia_tri:
        return None
    user = db.session.get(User, row.updated_by) if row.updated_by else None
    return {"at": row.to_dict()["updated_at"], "by": user.ho_va_ten if user else None}
