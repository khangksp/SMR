"""Thông báo đẩy bảo mật về máy quản trị viên (Quản trị → Bảo mật → "Thông báo đẩy về máy này").

- Gửi qua Web Push của trình duyệt (helpers/WebPushHelper.py): Edge/Chrome trên Windows, Chrome trên Android… không
  cần cài app, không cần Firebase. Nếu máy chủ có cấu hình Firebase thì gửi thêm tới app điện thoại (services/push.py).
- CHỈ quản trị viên: bật được ở API có assert_admin, và lúc gửi lọc lại theo quyền hiện tại — ai bị gỡ quyền quản trị
  hay bị khoá tài khoản thì thôi nhận, dù trình duyệt cũ vẫn còn đăng ký.
- Không dồn dập: IP bị chặn đầu tiên báo ngay; các IP bị chặn tiếp trong SECURITY_PUSH_BATCH_SECONDS gom thành MỘT
  thông báo "đã chặn thêm N IP". Tối đa SECURITY_PUSH_MAX_PER_HOUR thông báo mỗi giờ; chạm mức thì báo một lần
  "tạm dừng" rồi thôi tới giờ sau (mọi thứ vẫn có ở trang Bảo mật và thư tóm tắt).
- Gom dùng Redis (services/security.store()) nên đúng cả khi chạy nhiều tiến trình gunicorn.
"""

import hashlib
import json
import re
import threading
from datetime import datetime, timedelta, timezone

from flask import current_app, has_app_context

from app.helpers import WebPushHelper
from app.helpers.logger import setup_logger
from config import Config

log = setup_logger()

VAPID_SETTING_KEY = "webpush_vapid"
QUEUE = "push:bans"
LEADER = "push:leader"
HOUR_COUNTER = "push:hour"
SENSITIVE_COUNTER = "push:sensitive"
MAX_DEVICES_PER_USER = 10
URL_SECURITY = "/admin/security"

_vapid_lock = threading.Lock()
_vapid_cache = {}


def _batch_seconds():
    return max(5, int(Config.SECURITY_PUSH_BATCH_SECONDS))


def _max_per_hour():
    return max(1, int(Config.SECURITY_PUSH_MAX_PER_HOUR))


def _store():
    from app.services import security

    return security.store()


def _now():
    return datetime.now(timezone.utc)


def _vn(iso):
    try:
        return (datetime.fromisoformat(iso) + timedelta(hours=7)).strftime("%H:%M %d/%m")
    except Exception:
        return iso


# ---------------------------------------------------------------- khoá VAPID (tự tạo một lần, lưu trong CSDL)


def _vapid():
    """(khoá bí mật, khoá công khai base64url). Ưu tiên WEBPUSH_VAPID_PRIVATE_KEY trong .env; không có thì tự tạo lần
    đầu và lưu ở bảng system_setting — đổi khoá thì mọi trình duyệt đã bật phải bật lại."""
    if _vapid_cache.get("key") is not None:
        return _vapid_cache["key"], _vapid_cache["pub"]
    with _vapid_lock:
        if _vapid_cache.get("key") is not None:
            return _vapid_cache["key"], _vapid_cache["pub"]
        pem = (Config.WEBPUSH_VAPID_PRIVATE_KEY or "").replace("\\n", "\n").strip()
        if not pem:
            pem = _stored_pem()
        key = WebPushHelper.load_private_key(pem)
        _vapid_cache["key"], _vapid_cache["pub"] = key, WebPushHelper.public_key_b64(key)
        return _vapid_cache["key"], _vapid_cache["pub"]


def _stored_pem():
    from sqlalchemy.exc import IntegrityError

    from app.models import db
    from app.models.SystemSetting import SystemSetting

    row = db.session.get(SystemSetting, VAPID_SETTING_KEY)
    if row and isinstance(row.gia_tri, dict) and row.gia_tri.get("private_pem"):
        return row.gia_tri["private_pem"]
    pem = WebPushHelper.generate_vapid_private_pem()
    try:
        db.session.add(SystemSetting(khoa=VAPID_SETTING_KEY, gia_tri={"private_pem": pem}))
        db.session.commit()
        return pem
    except IntegrityError:  # tiến trình khác vừa tạo trước → dùng khoá của nó
        db.session.rollback()
        return db.session.get(SystemSetting, VAPID_SETTING_KEY).gia_tri["private_pem"]


def reset_for_tests():
    _vapid_cache.clear()


def _subject():
    base = (Config.WEB_BASE_URL or "").strip()
    return base if base.startswith("https://") else "https://smr.invalid"


# ---------------------------------------------------------------- thiết bị của quản trị viên


def device_name(ua):
    """Tên ngắn cho trình duyệt, đoán từ User-Agent: "Edge · Windows", "Chrome · Android"…"""
    ua = ua or ""
    browser = next(
        (name for pat, name in (
            (r"Edg(e|A|iOS)?/", "Edge"), (r"OPR/|Opera", "Opera"), (r"SamsungBrowser", "Samsung Internet"),
            (r"Firefox/|FxiOS", "Firefox"), (r"Chrome/|CriOS", "Chrome"), (r"Safari/", "Safari"),
        ) if re.search(pat, ua)),
        "Trình duyệt",
    )
    system = next(
        (name for pat, name in (
            (r"Android", "Android"), (r"iPhone|iPad|iOS", "iPhone/iPad"), (r"Windows", "Windows"),
            (r"Mac OS X|Macintosh", "macOS"), (r"CrOS", "ChromeOS"), (r"Linux", "Linux"),
        ) if re.search(pat, ua)),
        "",
    )
    return f"{browser} · {system}" if system else browser


def _hash(endpoint):
    return hashlib.sha256(endpoint.encode("utf-8")).hexdigest()


def status(uid):
    from app.models.WebPushSubscription import WebPushSubscription
    from app.services.admin import assert_admin

    assert_admin(uid)
    _, pub = _vapid()
    devices = (
        WebPushSubscription.query.filter_by(user_id=uid).order_by(WebPushSubscription.last_seen_at.desc()).all()
    )
    return {
        "public_key": pub,
        "devices": [d.to_dict() for d in devices],
        "batch_seconds": _batch_seconds(),
        "max_per_hour": _max_per_hour(),
        "mobile_push": _fcm_available(),
    }


def subscribe(uid, body, user_agent=""):
    from app.models import db
    from app.models.WebPushSubscription import WebPushSubscription
    from app.services.admin import assert_admin

    assert_admin(uid)
    sub = body.get("subscription") if isinstance(body.get("subscription"), dict) else body
    endpoint = str(sub.get("endpoint") or "").strip()
    keys = sub.get("keys") if isinstance(sub.get("keys"), dict) else {}
    p256dh, auth = str(keys.get("p256dh") or "").strip(), str(keys.get("auth") or "").strip()
    if not endpoint or len(endpoint) > 1024 or not WebPushHelper.endpoint_allowed(endpoint):
        raise ValueError("Địa chỉ nhận thông báo của trình duyệt không hợp lệ.")
    try:
        ok = len(WebPushHelper.b64u_decode(p256dh)) == 65 and len(WebPushHelper.b64u_decode(auth)) >= 16
    except Exception:
        ok = False
    if not ok or len(p256dh) > 128 or len(auth) > 64:
        raise ValueError("Khoá của trình duyệt không hợp lệ.")

    now = _now()
    h = _hash(endpoint)
    row = WebPushSubscription.query.filter_by(endpoint_hash=h).first()
    if row:
        row.user_id, row.p256dh, row.auth, row.last_seen_at = uid, p256dh, auth, now
        row.ten_thiet_bi = device_name(user_agent)[:120]
    else:
        mine = WebPushSubscription.query.filter_by(user_id=uid).order_by(WebPushSubscription.last_seen_at.asc()).all()
        for old in mine[: max(0, len(mine) - MAX_DEVICES_PER_USER + 1)]:
            db.session.delete(old)  # quá 10 trình duyệt: bỏ cái lâu không dùng nhất
        row = WebPushSubscription(
            user_id=uid, endpoint=endpoint, endpoint_hash=h, p256dh=p256dh, auth=auth,
            ten_thiet_bi=device_name(user_agent)[:120], created_at=now, last_seen_at=now,
        )
        db.session.add(row)
    try:
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Không lưu được thiết bị nhận thông báo: {e}")
    return row.to_dict()


def unsubscribe(uid, body):
    from app.models import db
    from app.models.WebPushSubscription import WebPushSubscription
    from app.services.admin import assert_admin

    assert_admin(uid)
    q = WebPushSubscription.query.filter_by(user_id=uid)
    if body.get("id") is not None:
        try:
            q = q.filter_by(id=int(body["id"]))
        except (TypeError, ValueError):
            raise ValueError("Mã thiết bị không hợp lệ.")
    elif body.get("endpoint"):
        q = q.filter_by(endpoint_hash=_hash(str(body["endpoint"]).strip()))
    else:
        raise ValueError("Thiếu thiết bị cần tắt.")
    n = q.delete(synchronize_session=False)
    db.session.commit()
    return {"removed": n}


def send_test(uid):
    """Gửi thử về mọi trình duyệt của chính quản trị viên này (chạy ngay, chờ kết quả để báo trên trang)."""
    from app.services.admin import assert_admin

    assert_admin(uid)
    result = _deliver(
        {
            "title": "SMR: thử thông báo bảo mật",
            "body": "Máy này đã nhận được thông báo. Khi hệ thống tự chặn IP, bạn sẽ thấy tin như thế này.",
            "url": URL_SECURITY,
            "tag": "smr-test",
        },
        only_uid=uid,
    )
    if not result["devices"]:
        raise ValueError("Chưa có trình duyệt nào bật thông báo. Bấm \"Bật trên máy này\" trước.")
    return result


# ---------------------------------------------------------------- gửi


def _admin_ids():
    from sqlalchemy import func, or_

    from app.models.User import User

    rows = (
        User.query.with_entities(User.id)
        .filter(User.is_active.is_(True), or_(User.is_admin.is_(True), func.lower(User.email).in_(Config.ROOM_ADMIN_EMAILS)))
        .all()
    )
    return {r.id for r in rows}


def _fcm_available():
    try:
        from app.helpers import FCMHelper

        return FCMHelper.is_available()
    except Exception:
        return False


def _deliver(message, only_uid=None, exclude_uid=None, post=None):
    """Gửi `message` ({title, body, url, tag}) tới trình duyệt của quản trị viên. Cần app context. Trả về số đã gửi."""
    from app.models import db
    from app.models.WebPushSubscription import WebPushSubscription

    admins = _admin_ids()
    if only_uid is not None:
        admins &= {only_uid}
    if exclude_uid is not None:
        admins.discard(exclude_uid)
    out = {"devices": 0, "ok": 0, "gone": 0, "error": 0}
    if not admins:
        return out
    key, _ = _vapid()
    subs = WebPushSubscription.query.filter(WebPushSubscription.user_id.in_(admins)).all()
    payload = {
        "title": message["title"][:120],
        "body": message["body"][:400],
        "url": message.get("url") or URL_SECURITY,
        "tag": message.get("tag") or "smr-security",
        "at": _now().isoformat(),
    }
    gone, ok = [], []
    for s in subs:
        r = WebPushHelper.send(
            s.endpoint, s.p256dh, s.auth, payload, key, _subject(), topic=payload["tag"], post=post,
        )
        out["devices"] += 1
        out[r] += 1
        if r == "gone":
            gone.append(s.id)
        elif r == "ok":
            ok.append(s.id)
        else:
            log.warning(f"securityPush: dịch vụ đẩy từ chối thông báo cho thiết bị #{s.id}")
    try:
        if gone:
            WebPushSubscription.query.filter(WebPushSubscription.id.in_(gone)).delete(synchronize_session=False)
        if ok:
            WebPushSubscription.query.filter(WebPushSubscription.id.in_(ok)).update(
                {"last_ok_at": _now().replace(tzinfo=None)}, synchronize_session=False
            )
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        log.error(f"securityPush: không cập nhật được danh sách thiết bị: {e}")

    # App điện thoại (FCM) — chỉ khi máy chủ đã cấu hình Firebase
    if only_uid is None and _fcm_available():
        try:
            from app.services.push import _send

            _send(current_app._get_current_object(), admins, payload["title"], payload["body"],
                  {"type": "SECURITY_ALERT", "url": payload["url"]})
        except Exception as e:
            log.error(f"securityPush: không gửi được tới app điện thoại: {e}")
    if out["devices"]:
        log.info(f"securityPush '{payload['title']}': {out['ok']}/{out['devices']} trình duyệt nhận")
    return out


def _within_hour_cap():
    """True = được gửi. Chạm mức đúng lần đầu thì gửi một thông báo "tạm dừng" thay cho thông báo thường."""
    n = _store().incr(HOUR_COUNTER, 3600)
    cap = _max_per_hour()
    if n <= cap:
        return True, False
    return False, n == cap + 1


def _ban_message(items):
    if len(items) == 1:
        b = items[0]
        return {
            "title": f"SMR: đã tự chặn IP {b['ip']}",
            "body": f"{b.get('reason', '')}. Chặn đến {_vn(b.get('until', ''))}. Chặn nhầm thì vào Quản trị → Bảo mật để gỡ.",
            "url": URL_SECURITY,
            "tag": "smr-ban",
        }
    ips = [b["ip"] for b in items]
    kinds = {}
    for b in items:
        k = (b.get("reason") or "").split(":", 1)[0]
        kinds[k] = kinds.get(k, 0) + 1
    main = max(kinds.items(), key=lambda kv: kv[1])[0] if kinds else ""
    shown = ", ".join(ips[:4]) + (f" và {len(ips) - 4} IP khác" if len(ips) > 4 else "")
    return {
        "title": f"SMR: đã tự chặn thêm {len(items)} IP",
        "body": f"{shown}. Phần lớn vì: {main}." if main else f"{shown}.",
        "url": URL_SECURITY,
        "tag": "smr-ban",
    }


def _pause_message():
    return {
        "title": "SMR: đang bị dò quét dồn dập",
        "body": "Hệ thống vẫn tự chặn bình thường. Tạm ngưng thông báo đẩy trong khoảng một giờ tới; "
                "danh sách đầy đủ ở Quản trị → Bảo mật.",
        "url": URL_SECURITY,
        "tag": "smr-ban",
    }


def flush_bans(post=None):
    """Lấy hết IP đang chờ trong hàng và gửi MỘT thông báo. Trả về số IP đã lấy ra."""
    raw = _store().qdrain(QUEUE)
    items = []
    for r in raw:
        try:
            items.append(json.loads(r))
        except ValueError:
            continue
    if not items:
        return 0
    allowed, pause = _within_hour_cap()
    if allowed:
        _deliver(_ban_message(items), post=post)
    elif pause:
        _deliver(_pause_message(), post=post)
    return len(items)


def _flush_loop(app, sleep):
    """Người giữ khoá LEADER: gửi ngay, rồi cứ mỗi đợt gom lại gửi tiếp cho tới khi một đợt trôi qua không có IP mới."""
    st = _store()
    with app.app_context():
        try:
            while True:
                st.set(LEADER, "1", _batch_seconds() * 3)  # gia hạn khoá trong lúc còn chạy
                if flush_bans():
                    sleep(_batch_seconds())
                    continue
                st.delete(LEADER)
                # IP chen vào đúng lúc vừa nhả khoá: ai giành được khoá thì gửi tiếp
                if not st.qlen(QUEUE) or not st.set_nx(LEADER, "1", _batch_seconds() * 3):
                    break
        except Exception:
            log.exception("securityPush: lỗi khi gửi thông báo chặn IP")
            st.delete(LEADER)
        finally:
            try:
                from app.models import db

                db.session.remove()
            except Exception:
                pass


def _background(fn, *args):
    """Chạy nền (eventlet khi chạy thật). Test thay hàm này để chạy ngay."""
    from app.extensions import socketio

    socketio.start_background_task(fn, *args)


def _spawn(app):
    from app.extensions import socketio

    _background(_flush_loop, app, socketio.sleep)


def _has_receivers(exclude_uid=None):
    """Có quản trị viên nào (khác exclude_uid) đã bật trên trình duyệt không — không có thì khỏi chạy nền."""
    from app.models.WebPushSubscription import WebPushSubscription

    admins = _admin_ids()
    admins.discard(exclude_uid)
    if not admins:
        return False
    if _fcm_available():
        return True
    return WebPushSubscription.query.filter(WebPushSubscription.user_id.in_(admins)).first() is not None


def notify_ban(info):
    """Gọi khi hệ thống tự chặn một IP (services/security.ban). Không chặn yêu cầu đang chạy."""
    if not has_app_context() or not _has_receivers():
        return
    st = _store()
    st.qpush(QUEUE, json.dumps({k: info.get(k) for k in ("ip", "reason", "until", "at")}, ensure_ascii=False), 3600)
    if st.set_nx(LEADER, "1", _batch_seconds() * 3):
        _spawn(current_app._get_current_object())


def notify_sensitive(entry):
    """Thao tác nhạy cảm (cấp/gỡ quyền quản trị, khoá tài khoản, khôi phục CSDL…) — báo các quản trị viên KHÁC người
    vừa làm. Tối đa 10 thông báo mỗi giờ."""
    if not has_app_context() or not _has_receivers(exclude_uid=entry.user_id):
        return
    if _store().incr(SENSITIVE_COUNTER, 3600) > 10:
        return
    message = {
        "title": "SMR: thao tác nhạy cảm",
        "body": f"{entry.ten_nguoi or 'Không rõ ai'}: {entry.mo_ta or ''}"[:300]
                + (f" (IP {entry.ip})" if entry.ip else ""),
        "url": URL_SECURITY,
        "tag": "smr-sensitive",
    }
    app = current_app._get_current_object()
    actor = entry.user_id

    def run():
        with app.app_context():
            try:
                _deliver(message, exclude_uid=actor)
            except Exception:
                log.exception("securityPush: lỗi khi gửi thông báo thao tác nhạy cảm")
            finally:
                from app.models import db

                db.session.remove()

    _background(run)
