"""Theo dõi truy cập cho khu quản trị (trang "Truy cập"): ai đang dùng, đăng nhập, phiên truy cập, trang hay xem, giờ cao
điểm, thiết bị, và tình trạng máy chủ.

- ĐANG TRỰC TUYẾN = kết nối Socket.IO đang mở. Web đăng nhập xong là nối socket (để nhận thông báo), app cũng vậy,
  nên đây là con số thật, không phải ước lượng. Giữ trong bộ nhớ tiến trình (gunicorn 1 worker).
- PHIÊN TRUY CẬP (AccessSession) = một lần dùng liên tục trên một trình duyệt / app. Mở thêm tab, tải lại trang,
  rớt mạng dưới GOP_PHIEN thì vẫn tính chung một phiên — không thì mỗi lần F5 lại thành một "lượt truy cập".
- LƯỢT XEM TRANG (PageView): web/app báo qua socket "presence" mỗi khi đổi trang / màn hình.
- SỐ LIỆU MÁY CHỦ (số yêu cầu mỗi phút, thời gian xử lý, lỗi 5xx): chỉ trong bộ nhớ, tính từ lúc máy chủ khởi động.

Cố ý KHÔNG ghi: nội dung thao tác (đã có Nhật ký hệ thống), dữ liệu người chưa đăng nhập, nội dung trang đang xem
(chỉ ghi đường dẫn).
"""

import logging
import os
import re
import shutil
import threading
import time
from collections import deque
from datetime import datetime, timedelta, timezone

from flask import g, request
from sqlalchemy import func

from app.helpers import S3Storage
from app.models import db
from app.models.AccessLog import AccessSession, LoginLog, PageView
from app.models.User import User

log = logging.getLogger(__name__)

VN = timedelta(hours=7)
# Mất kết nối rồi vào lại trong khoảng này (F5, đổi mạng, khoá màn hình ngắn) → nối tiếp phiên cũ.
GOP_PHIEN = timedelta(minutes=5)
# Báo cùng một trang trong khoảng này (vd socket nối lại) thì không tính thêm lượt xem.
LAP_TRANG = timedelta(seconds=30)
# Cập nhật "lần cuối thấy" của phiên xuống DB tối đa mỗi phút một lần.
GHI_LAST_SEEN = timedelta(seconds=60)
# Giữ lượt xem trang bao lâu (bảng lớn nhanh nhất); đăng nhập + phiên giữ lâu hơn.
GIU_LUOT_XEM_NGAY = int(os.getenv("ACCESS_PAGEVIEW_RETENTION_DAYS", "180"))
GIU_PHIEN_NGAY = int(os.getenv("ACCESS_SESSION_RETENTION_DAYS", "400"))


def _utcnow():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def client_ip():
    """IP thật của người dùng — gateway nginx xác định (kể cả sau Cloudflare tunnel) và ghi đè X-Real-IP; header
    người dùng tự khai (X-Forwarded-For, CF-Connecting-IP) không được tin. Xem services/security.py."""
    from app.services.security import client_ip as _ip

    return _ip() or None


# ---------------- Nhận dạng thiết bị ----------------


def parse_user_agent(ua):
    """(trình duyệt, hệ điều hành, loại thiết bị) từ User-Agent — đủ cho thống kê, không cần thư viện ngoài."""
    s = (ua or "").lower()
    if "coc_coc" in s or "coccoc" in s:
        browser = "Cốc Cốc"
    elif "edg/" in s or "edga/" in s or "edgios" in s:
        browser = "Edge"
    elif "opr/" in s or "opera" in s:
        browser = "Opera"
    elif "samsungbrowser" in s:
        browser = "Samsung Internet"
    elif "zalo" in s:
        browser = "Zalo"
    elif "firefox/" in s or "fxios" in s:
        browser = "Firefox"
    elif "; wv)" in s:
        browser = "WebView (trong app)"
    elif "chrome/" in s or "crios" in s:
        browser = "Chrome"
    elif "safari/" in s:
        browser = "Safari"
    elif not s:
        browser = None
    else:
        browser = "Khác"

    if "windows" in s:
        os_name = "Windows"
    elif "android" in s:
        os_name = "Android"
    elif "iphone" in s or "ipad" in s or "ipod" in s:
        os_name = "iOS"
    elif "mac os x" in s or "macintosh" in s:
        os_name = "macOS"
    elif "cros" in s:
        os_name = "ChromeOS"
    elif "linux" in s:
        os_name = "Linux"
    else:
        os_name = None

    if "ipad" in s or "tablet" in s or ("android" in s and "mobile" not in s):
        device = "tablet"
    elif "mobi" in s or "iphone" in s:
        device = "phone"
    else:
        device = "desktop"
    return browser, os_name, device


def describe_client(payload, ua):
    """Thông tin thiết bị từ socket auth / thân yêu cầu đăng nhập: app tự khai (`client: "app"`, hệ điều hành, đời
    máy) vì User-Agent của app không nói được gì; web thì đọc User-Agent."""
    payload = payload if isinstance(payload, dict) else {}
    if payload.get("client") == "app":
        os_raw = str(payload.get("os") or "").strip().lower()
        os_name = {"android": "Android", "ios": "iOS"}.get(os_raw, os_raw.title() or None)
        version = str(payload.get("os_version") or "").strip()
        device = "tablet" if payload.get("device_type") == "tablet" else "phone"
        model = str(payload.get("model") or "").strip()[:30]
        return {
            "client": "app",
            "trinh_duyet": f"App SMR{f' · {model}' if model else ''}"[:40],
            "he_dieu_hanh": f"{os_name} {version}".strip()[:40] if os_name else None,
            "thiet_bi": device,
        }
    browser, os_name, device = parse_user_agent(ua)
    return {"client": "web", "trinh_duyet": browser, "he_dieu_hanh": os_name, "thiet_bi": device}


_NUM = re.compile(r"/\d+(?=/|$)")


def page_key(path):
    """Gộp đường dẫn để thống kê: "/meetings/84?tab=documents&x=1" → "/meetings/:id?tab=documents"."""
    path = (path or "").strip()
    base, _, query = path.partition("?")
    base = _NUM.sub("/:id", base.rstrip("/") or "/")
    tab = re.search(r"(?:^|&)tab=([\w-]{1,30})", query)
    return (base + (f"?tab={tab.group(1)}" if tab else ""))[:120]


# ---------------- Đang trực tuyến (bộ nhớ) ----------------

# Ai giữ khoá này còn phải truy vấn CSDL. Người chờ khoá mà vẫn ôm kết nối thì cả phòng cùng vào họp sẽ hết kết nối và
# treo 30 giây, nên trước mỗi lần chờ phải trả kết nối đang giữ; chỉ đọc bộ nhớ thì chép dict ra, không chờ khoá này.
_lock = threading.RLock()
# Số liệu API: mọi yêu cầu đều ghi lúc còn giữ kết nối CSDL → khoá riêng, trong khoá không được đụng tới CSDL.
_metrics_lock = threading.Lock()
# sid → {user_id, session_id, client, thiet_bi, trinh_duyet, he_dieu_hanh, ip, tu_luc, trang, trang_luc, hien, hoat_dong}
_presence: dict[str, dict] = {}
# session_id → (đường dẫn đã ghi cuối, lúc ghi, lúc ghi last_seen cuối)
_session_state: dict[int, dict] = {}
_cleaned = {"dangling": False, "prune_day": None}


def reset_for_tests():
    with _lock:
        _presence.clear()
        _session_state.clear()
        _cleaned.update(dangling=False, prune_day=None)
        _metrics_reset()


def _close_dangling():
    """Máy chủ vừa khởi động: phiên nào còn "đang mở" trong DB là đã đứt theo tiến trình cũ — chốt giờ kết thúc
    bằng lần cuối thấy."""
    if _cleaned["dangling"]:
        return
    _cleaned["dangling"] = True
    live = {p["session_id"] for p in _presence.values()}
    q = AccessSession.query.filter(AccessSession.ended_at.is_(None))
    if live:
        q = q.filter(AccessSession.id.notin_(live))
    for s in q.all():
        s.ended_at = s.last_seen_at
    db.session.commit()


def on_connect(sid, user_id, auth):
    """Socket vừa xác thực xong: ghi nhận đang trực tuyến + mở (hoặc nối tiếp) phiên truy cập."""
    ua = (request.headers.get("User-Agent") or "")[:400]
    ip = client_ip()
    info = describe_client(auth, ua)
    now = _utcnow()
    db.session.rollback()  # trả kết nối CSDL trước khi chờ khoá, xem _lock
    with _lock:
        _close_dangling()
        same = lambda p: p["user_id"] == user_id and p["client"] == info["client"] and p["ua"] == ua  # noqa: E731
        session_id = next((p["session_id"] for p in _presence.values() if same(p)), None)
        if session_id is None:
            s = (
                AccessSession.query.filter(
                    AccessSession.user_id == user_id,
                    AccessSession.client == info["client"],
                    AccessSession.user_agent == ua,
                    AccessSession.ended_at >= now - GOP_PHIEN,
                )
                .order_by(AccessSession.ended_at.desc())
                .first()
            )
            if s:
                s.ended_at = None
                s.last_seen_at = now
                s.ip = ip
            else:
                s = AccessSession(user_id=user_id, user_agent=ua, ip=ip, started_at=now, last_seen_at=now, **info)
                db.session.add(s)
            db.session.commit()
            session_id = s.id
        _presence[sid] = {
            "user_id": user_id,
            "session_id": session_id,
            "ua": ua,
            "ip": ip,
            "tu_luc": now,
            "trang": None,
            "hien": True,
            "hoat_dong": now,
            **info,
        }
        # web/app gửi kèm trang đang mở ngay lúc nối → danh sách "đang trực tuyến" có ngay, không chờ sự kiện sau
        if isinstance(auth, dict) and auth.get("path"):
            on_presence(sid, {"path": auth.get("path"), "visible": auth.get("visible", True)})


def on_presence(sid, data):
    """Web/app báo đang ở trang nào, tab có đang hiện không. Đổi trang → thêm một lượt xem."""
    data = data if isinstance(data, dict) else {}
    now = _utcnow()
    db.session.rollback()  # trả kết nối CSDL trước khi chờ khoá, xem _lock
    with _lock:
        p = _presence.get(sid)
        if not p:
            return
        if "visible" in data:
            p["hien"] = bool(data["visible"])
        p["hoat_dong"] = now
        path = str(data.get("path") or "").strip()[:255]
        st = _session_state.setdefault(p["session_id"], {"path": None, "at": None, "seen": None})
        s = None
        if path and path.startswith("/"):
            p["trang"] = path
            fresh = st["path"] == path and st["at"] and now - st["at"] < LAP_TRANG
            if not fresh:
                db.session.add(PageView(user_id=p["user_id"], session_id=p["session_id"], trang=page_key(path), duong_dan=path, created_at=now))
                s = db.session.get(AccessSession, p["session_id"])
                if s:
                    s.so_trang = (s.so_trang or 0) + 1
                    s.trang_cuoi = path
            st["path"], st["at"] = path, now
        if s is not None or not st["seen"] or now - st["seen"] >= GHI_LAST_SEEN:
            s = s or db.session.get(AccessSession, p["session_id"])
            if s:
                s.last_seen_at = now
            st["seen"] = now
        db.session.commit()


def on_disconnect(sid):
    """Đóng tab / mất mạng: tab cuối cùng của phiên đóng thì chốt giờ kết thúc (vào lại trong GOP_PHIEN sẽ mở lại)."""
    now = _utcnow()
    db.session.rollback()  # trả kết nối CSDL trước khi chờ khoá, xem _lock
    with _lock:
        p = _presence.pop(sid, None)
        if not p:
            return
        if any(o["session_id"] == p["session_id"] for o in _presence.values()):
            return
        _session_state.pop(p["session_id"], None)
        s = db.session.get(AccessSession, p["session_id"])
        if s:
            s.ended_at = now
            s.last_seen_at = now
            db.session.commit()


def _live_session_ids():
    return {p["session_id"] for p in list(_presence.values())}


def online_users():
    """Ai đang trực tuyến: gộp các kết nối theo người (một người mở web + app là 2 kết nối)."""
    from app.models.Meeting import Meeting

    conns = [dict(p) for p in list(_presence.values())]
    by_user: dict[int, list] = {}
    for c in conns:
        by_user.setdefault(c["user_id"], []).append(c)
    if not by_user:
        return []
    users = {u.id: u for u in User.query.filter(User.id.in_(by_user)).all()}
    # "Đang xem cuộc họp nào": đọc tên cuộc họp từ đường dẫn /meetings/<id> (web) hoặc /meeting/<id> (app)
    meeting_ids = set()
    for c in conns:
        m = re.match(r"^/(?:meetings|meeting|minutes)/(\d+)", c.get("trang") or "")
        if m:
            meeting_ids.add(int(m.group(1)))
    titles = dict(db.session.query(Meeting.id, Meeting.tieu_de).filter(Meeting.id.in_(meeting_ids)).all()) if meeting_ids else {}

    out = []
    for uid, items in by_user.items():
        u = users.get(uid)
        if not u:
            continue
        items.sort(key=lambda c: c["hoat_dong"], reverse=True)
        ket_noi = []
        for c in items:
            m = re.match(r"^/(?:meetings|meeting|minutes)/(\d+)", c.get("trang") or "")
            ket_noi.append(
                {
                    "client": c["client"],
                    "thiet_bi": c["thiet_bi"],
                    "trinh_duyet": c["trinh_duyet"],
                    "he_dieu_hanh": c["he_dieu_hanh"],
                    "ip": c["ip"],
                    "tu_luc": _iso(c["tu_luc"]),
                    "hoat_dong": _iso(c["hoat_dong"]),
                    "trang": c["trang"],
                    "trang_key": page_key(c["trang"]) if c["trang"] else None,
                    "cuoc_hop": titles.get(int(m.group(1))) if m else None,
                    "dang_hien": c["hien"],
                }
            )
        out.append(
            {
                "user_id": uid,
                "ho_va_ten": u.ho_va_ten,
                "email": u.email,
                "don_vi": u.don_vi.ten_don_vi if u.don_vi else None,
                "is_guest": u.is_guest,
                "tu_luc": _iso(min(c["tu_luc"] for c in items)),
                "hoat_dong": _iso(items[0]["hoat_dong"]),
                "dang_hien": any(c["hien"] for c in items),
                "ket_noi": ket_noi,
            }
        )
    out.sort(key=lambda u: (not u["dang_hien"], u["ho_va_ten"] or ""))
    return out


def online_user_ids():
    return {p["user_id"] for p in list(_presence.values())}


# ---------------- Đăng nhập ----------------


def record_login(user=None, email=None, ok=True, reason=None, payload=None):
    """Ghi một lần đăng nhập. Không bao giờ được làm hỏng chính việc đăng nhập."""
    try:
        ua = (request.headers.get("User-Agent") or "")[:400]
        info = describe_client(payload, ua)
        db.session.add(
            LoginLog(
                user_id=user.id if user else None,
                email=(user.email if user else email or None),
                thanh_cong=ok,
                ly_do=(reason or None) and str(reason)[:255],
                ip=client_ip(),
                user_agent=ua,
                **info,
            )
        )
        db.session.commit()
    except Exception:
        db.session.rollback()
        log.exception("accessLog: không ghi được lần đăng nhập")


# ---------------- Số liệu máy chủ (bộ nhớ) ----------------

_STARTED = _utcnow()
_metrics = {}


def _metrics_reset():
    _metrics.clear()
    _metrics.update(
        tong=0,
        loi_4xx=0,
        loi_5xx=0,
        # phút (epoch // 60) → [số yêu cầu, số lỗi 5xx, tổng ms]
        theo_phut={},
        # "GET /meetings/:meeting_id" → [số lần, số lỗi 5xx, tổng ms, max ms]
        theo_api={},
        gan_day=deque(maxlen=2000),
        loi_gan_day=deque(maxlen=20),
    )


_metrics_reset()


_RULE_ARG = re.compile(r"<(?:\w+:)?(\w+)>")


def _route_label():
    """"GET /meetings/:meeting_id/documents" — gộp theo mẫu đường dẫn, không theo từng id."""
    rule = request.url_rule.rule if request.url_rule else request.path
    rule = _RULE_ARG.sub(r":\1", rule.replace("/api/v1", "", 1))
    return f"{request.method} {rule}"[:120]


def _before_metrics():
    g._t0 = time.perf_counter()


def _after_metrics(resp):
    t0 = getattr(g, "_t0", None)
    if t0 is None or request.method == "OPTIONS" or not request.path.startswith("/api/"):
        return resp
    try:
        ms = (time.perf_counter() - t0) * 1000
        status = resp.status_code
        minute = int(time.time() // 60)
        label = _route_label()
        with _metrics_lock:
            m = _metrics
            m["tong"] += 1
            if 400 <= status < 500:
                m["loi_4xx"] += 1
            err = status >= 500
            if err:
                m["loi_5xx"] += 1
                m["loi_gan_day"].appendleft({"luc": _iso(_utcnow()), "api": label, "duong_dan": request.path[:200], "ma": status})
            b = m["theo_phut"].setdefault(minute, [0, 0, 0.0])
            b[0] += 1
            b[1] += int(err)
            b[2] += ms
            if len(m["theo_phut"]) > 1500:  # giữ ~24 giờ
                for k in sorted(m["theo_phut"])[:-1440]:
                    m["theo_phut"].pop(k, None)
            a = m["theo_api"].setdefault(label, [0, 0, 0.0, 0.0])
            a[0] += 1
            a[1] += int(err)
            a[2] += ms
            a[3] = max(a[3], ms)
            m["gan_day"].append(ms)
    except Exception:
        log.exception("accessLog: không ghi được số liệu API")
    return resp


def setup_access_metrics(app):
    app.before_request(_before_metrics)
    app.after_request(_after_metrics)


_storage_cache = {"at": 0.0, "data": None}


def _storage():
    """Dung lượng thư mục tải lên + ổ đĩa — tính lại tối đa 5 phút một lần (đi qua cả cây thư mục)."""
    from config import Config

    if _storage_cache["data"] and time.time() - _storage_cache["at"] < 300:
        return _storage_cache["data"]
    root = Config.UPLOAD_DIR
    used = files = 0
    if S3Storage.enabled():  # tệp nằm trên S3, đĩa chỉ là chỗ để tạm
        try:
            used, files = S3Storage.usage()
        except Exception:
            log.exception("accessLog: không đọc được dung lượng S3")
            cu = _storage_cache["data"] or {}  # giữ số lần trước, không hiện 0 như thể mất hết tệp
            used, files = cu.get("tai_len", 0), cu.get("so_file", 0)
    else:
        for dirpath, _dirs, names in os.walk(root):
            for n in names:
                try:
                    used += os.path.getsize(os.path.join(dirpath, n))
                    files += 1
                except OSError:
                    pass
    try:
        du = shutil.disk_usage(root)
        disk = {"tong": du.total, "trong": du.free}
    except OSError:
        disk = None
    data = {"tai_len": used, "so_file": files, "o_dia": disk}
    _storage_cache.update(at=time.time(), data=data)
    return data


def server_stats():
    now_min = int(time.time() // 60)
    with _metrics_lock:
        m = _metrics
        per_min = dict(m["theo_phut"])
        apis = {k: list(v) for k, v in m["theo_api"].items()}
        recent = sorted(m["gan_day"])
        errors = list(m["loi_gan_day"])
        tong, l4, l5 = m["tong"], m["loi_4xx"], m["loi_5xx"]
    series = []
    for k in range(now_min - 59, now_min + 1):
        b = per_min.get(k, [0, 0, 0.0])
        series.append({"luc": _iso(datetime.fromtimestamp(k * 60, timezone.utc).replace(tzinfo=None)), "so": b[0], "loi": b[1], "tb_ms": round(b[2] / b[0]) if b[0] else None})
    last60 = [per_min.get(k, [0, 0, 0.0]) for k in range(now_min - 59, now_min + 1)]
    last24h = [v for k, v in per_min.items() if k > now_min - 1440]
    slow = sorted(
        ({"api": k, "so": v[0], "loi": v[1], "tb_ms": round(v[2] / v[0]), "max_ms": round(v[3])} for k, v in apis.items() if v[0] >= 3),
        key=lambda x: x["tb_ms"],
        reverse=True,
    )[:8]
    busy = sorted(({"api": k, "so": v[0], "loi": v[1], "tb_ms": round(v[2] / v[0])} for k, v in apis.items()), key=lambda x: x["so"], reverse=True)[:8]
    sockets = len(_presence)
    return {
        "khoi_dong_luc": _iso(_STARTED),
        "tong_yeu_cau": tong,
        "loi_4xx": l4,
        "loi_5xx": l5,
        "yeu_cau_60_phut": sum(b[0] for b in last60),
        "loi_60_phut": sum(b[1] for b in last60),
        "yeu_cau_24_gio": sum(b[0] for b in last24h),
        "tb_ms": round(sum(recent) / len(recent)) if recent else None,
        "p95_ms": round(recent[min(len(recent) - 1, int(len(recent) * 0.95))]) if recent else None,
        "theo_phut": series,
        "cham_nhat": slow,
        "goi_nhieu": busy,
        "loi_gan_day": errors,
        "ket_noi_socket": sockets,
        "luu_tru": _storage(),
    }


# ---------------- Thống kê theo khoảng ngày ----------------


def _iso(value):
    from app.helpers.DateTimeHelper import to_iso_utc

    return to_iso_utc(value)


def _local_day(dt):
    return (dt + VN).date()


def _range(days):
    """(đầu ngày đầu tiên theo giờ VN, quy về UTC; danh sách ngày)."""
    today = _local_day(_utcnow())
    first = today - timedelta(days=days - 1)
    start_utc = datetime(first.year, first.month, first.day) - VN
    return start_utc, [first + timedelta(days=i) for i in range(days)]


def _sessions_between(start, end):
    live = _live_session_ids()
    now = _utcnow()
    rows = AccessSession.query.filter(
        AccessSession.started_at < end,
        (AccessSession.ended_at.is_(None)) | (AccessSession.ended_at >= start),
    ).all()
    out = []
    for s in rows:
        if s.ended_at is not None:
            fin = s.ended_at
        else:
            fin = now if s.id in live else s.last_seen_at
        out.append((s, s.started_at, max(fin, s.started_at)))
    return out


def _peaks(intervals, days):
    """Số NGƯỜI cùng lúc cao nhất mỗi ngày (một người mở web + app vẫn tính 1) — quét các mốc vào/ra."""
    events = []
    for uid, a, b in intervals:
        events.append((a, 1, uid))
        events.append((b, -1, uid))
    # mốc đầu mỗi ngày: người đang dùng từ hôm trước sang vẫn được tính cho ngày mới
    for d in days:
        events.append((datetime(d.year, d.month, d.day) - VN, 0, None))
    events.sort(key=lambda e: (e[0], -e[1]))
    per_user: dict[int, int] = {}
    cur = 0
    best = {d: (0, None) for d in days}
    for t, delta, uid in events:
        if uid is not None:
            before = per_user.get(uid, 0)
            per_user[uid] = before + delta
            if before == 0 and delta > 0:
                cur += 1
            elif before > 0 and per_user[uid] == 0:
                cur -= 1
        d = _local_day(t)
        if d in best and cur > best[d][0]:
            best[d] = (cur, t)
    return best


def _prune():
    """Dọn dữ liệu cũ, tối đa mỗi ngày một lần (gọi khi mở trang Truy cập)."""
    today = _local_day(_utcnow())
    if _cleaned["prune_day"] == today:
        return
    _cleaned["prune_day"] = today
    try:
        now = _utcnow()
        PageView.query.filter(PageView.created_at < now - timedelta(days=GIU_LUOT_XEM_NGAY)).delete(synchronize_session=False)
        old = now - timedelta(days=GIU_PHIEN_NGAY)
        AccessSession.query.filter(AccessSession.ended_at.isnot(None), AccessSession.ended_at < old).delete(synchronize_session=False)
        LoginLog.query.filter(LoginLog.created_at < old).delete(synchronize_session=False)
        db.session.commit()
    except Exception:
        db.session.rollback()
        log.exception("accessLog: không dọn được dữ liệu cũ")


def summary(days=7):
    """Toàn bộ số liệu cho tab Tổng quan của trang Truy cập."""
    days = max(1, min(int(days), 90))
    _prune()
    now = _utcnow()
    start, day_list = _range(days)
    today = day_list[-1]
    today_start = datetime(today.year, today.month, today.day) - VN

    sessions = _sessions_between(start, now + timedelta(seconds=1))
    prev_start = start - timedelta(days=days)
    prev_users = {s.user_id for s, _a, _b in _sessions_between(prev_start, start)}

    online = online_users()
    online_ids = {u["user_id"] for u in online}

    # --- theo ngày
    series = {d: {"nguoi": set(), "luot_truy_cap": 0, "dang_nhap": 0, "dang_nhap_loi": 0, "luot_xem": 0, "nguoi_moi": 0} for d in day_list}
    for s, a, b in sessions:
        d = _local_day(a)
        if d in series:
            series[d]["luot_truy_cap"] += 1
        # người dùng của mỗi ngày phiên trải qua
        cur = max(_local_day(a), day_list[0])
        last = min(_local_day(b), today)
        while cur <= last:
            series[cur]["nguoi"].add(s.user_id)
            cur += timedelta(days=1)
    for created, ok in db.session.query(LoginLog.created_at, LoginLog.thanh_cong).filter(LoginLog.created_at >= start).all():
        d = _local_day(created)
        if d in series:
            series[d]["dang_nhap" if ok else "dang_nhap_loi"] += 1
    for (created,) in db.session.query(PageView.created_at).filter(PageView.created_at >= start).all():
        d = _local_day(created)
        if d in series:
            series[d]["luot_xem"] += 1
    for (created,) in db.session.query(User.created_at).filter(User.created_at >= start).all():
        d = _local_day(created)
        if d in series:
            series[d]["nguoi_moi"] += 1
    peaks = _peaks([(s.user_id, a, b) for s, a, b in sessions], day_list)

    theo_ngay = [
        {
            "ngay": d.isoformat(),
            "nguoi_dung": len(v["nguoi"]),
            "luot_truy_cap": v["luot_truy_cap"],
            "dang_nhap": v["dang_nhap"],
            "dang_nhap_loi": v["dang_nhap_loi"],
            "luot_xem": v["luot_xem"],
            "nguoi_moi": v["nguoi_moi"],
            "cao_nhat": peaks[d][0],
        }
        for d, v in series.items()
    ]

    # --- giờ cao điểm: thứ (0 = Thứ Hai) × giờ, đếm lượt truy cập bắt đầu
    heat = [[0] * 24 for _ in range(7)]
    for _s, a, _b in sessions:
        if a >= start:
            local = a + VN
            heat[local.weekday()][local.hour] += 1

    # --- thiết bị
    def breakdown(attr):
        counts: dict[str, int] = {}
        for s, a, _b in sessions:
            if a >= start:
                key = getattr(s, attr) or "Không rõ"
                counts[key] = counts.get(key, 0) + 1
        return [{"ten": k, "so": v} for k, v in sorted(counts.items(), key=lambda kv: kv[1], reverse=True)]

    # --- trang xem nhiều
    hits = func.count(PageView.id)
    top_pages = [
        {"trang": trang, "so": so, "nguoi": nguoi}
        for trang, so, nguoi in db.session.query(PageView.trang, hits, func.count(func.distinct(PageView.user_id)))
        .filter(PageView.created_at >= start)
        .group_by(PageView.trang)
        .order_by(hits.desc())
        .limit(10)
        .all()
    ]

    # --- người dùng tích cực (theo tổng thời gian trong kỳ)
    per_user: dict[int, dict] = {}
    durations = []
    for s, a, b in sessions:
        a2 = max(a, start)
        minutes = max(0.0, (b - a2).total_seconds() / 60)
        if a >= start:
            durations.append((b - a).total_seconds() / 60)
        e = per_user.setdefault(s.user_id, {"phien": 0, "phut": 0.0, "lan_cuoi": b, "trang": 0})
        e["phien"] += 1
        e["phut"] += minutes
        e["trang"] += s.so_trang or 0
        e["lan_cuoi"] = max(e["lan_cuoi"], b)
    top_ids = sorted(per_user, key=lambda k: per_user[k]["phut"], reverse=True)[:10]
    names = {u.id: u for u in User.query.filter(User.id.in_(top_ids)).all()} if top_ids else {}
    top_users = [
        {
            "user_id": uid,
            "ho_va_ten": names[uid].ho_va_ten,
            "don_vi": names[uid].don_vi.ten_don_vi if names[uid].don_vi else None,
            "so_phien": per_user[uid]["phien"],
            "so_phut": round(per_user[uid]["phut"]),
            "so_trang": per_user[uid]["trang"],
            "lan_cuoi": _iso(per_user[uid]["lan_cuoi"]),
            "dang_truc_tuyen": uid in online_ids,
        }
        for uid in top_ids
        if uid in names
    ]

    users_in_range = {s.user_id for s, _a, _b in sessions}
    today_row = theo_ngay[-1]
    avg = sorted(durations)
    return {
        "so_ngay": days,
        "tu_ngay": day_list[0].isoformat(),
        "den_ngay": today.isoformat(),
        "truc_tuyen": {
            "nguoi": len(online),
            "web": sum(1 for u in online if any(c["client"] == "web" for c in u["ket_noi"])),
            "app": sum(1 for u in online if any(c["client"] == "app" for c in u["ket_noi"])),
            "danh_sach": online,
        },
        "hom_nay": {
            "nguoi_dung": today_row["nguoi_dung"],
            "luot_truy_cap": today_row["luot_truy_cap"],
            "dang_nhap": today_row["dang_nhap"],
            "dang_nhap_loi": today_row["dang_nhap_loi"],
            "luot_xem": today_row["luot_xem"],
            "cao_nhat": peaks[today][0],
            "cao_nhat_luc": _iso(peaks[today][1]) if peaks[today][1] and peaks[today][1] >= today_start else None,
        },
        "ky": {
            "nguoi_dung": len(users_in_range),
            "nguoi_dung_ky_truoc": len(prev_users),
            "luot_truy_cap": sum(r["luot_truy_cap"] for r in theo_ngay),
            "luot_xem": sum(r["luot_xem"] for r in theo_ngay),
            "nguoi_moi": sum(r["nguoi_moi"] for r in theo_ngay),
            "tb_phut_phien": round(sum(avg) / len(avg), 1) if avg else None,
            "trung_vi_phut_phien": round(avg[len(avg) // 2], 1) if avg else None,
            "tong_nguoi_dung": User.query.filter(User.is_active.is_(True)).count(),
        },
        "theo_ngay": theo_ngay,
        "gio_cao_diem": heat,
        "nen_tang": breakdown("client"),
        "thiet_bi": breakdown("thiet_bi"),
        "trinh_duyet": breakdown("trinh_duyet"),
        "he_dieu_hanh": breakdown("he_dieu_hanh"),
        "trang_xem_nhieu": top_pages,
        "nguoi_dung_tich_cuc": top_users,
    }


def _parse_day(value, end=False):
    if not value:
        return None
    try:
        d = datetime.strptime(value, "%Y-%m-%d")
    except ValueError:
        raise ValueError("Ngày phải có dạng YYYY-MM-DD.")
    return d - VN + (timedelta(days=1) if end else timedelta())


def query_logins(args):
    q = LoginLog.query
    text = (args.get("q") or "").strip()
    if text:
        like = f"%{text}%"
        q = q.outerjoin(User, User.id == LoginLog.user_id).filter(
            (LoginLog.email.ilike(like)) | (User.ho_va_ten.ilike(like)) | (LoginLog.ip.ilike(like))
        )
    if args.get("ket_qua") == "ok":
        q = q.filter(LoginLog.thanh_cong.is_(True))
    elif args.get("ket_qua") == "fail":
        q = q.filter(LoginLog.thanh_cong.is_(False))
    if args.get("client") in ("web", "app"):
        q = q.filter(LoginLog.client == args["client"])
    since, until = _parse_day(args.get("tu_ngay")), _parse_day(args.get("den_ngay"), end=True)
    if since:
        q = q.filter(LoginLog.created_at >= since)
    if until:
        q = q.filter(LoginLog.created_at < until)
    return q.order_by(LoginLog.created_at.desc(), LoginLog.id.desc())


def serialize_logins(items):
    ids = {x.user_id for x in items if x.user_id}
    users = {u.id: u for u in User.query.filter(User.id.in_(ids)).all()} if ids else {}
    out = []
    for x in items:
        d = x.to_dict()
        u = users.get(x.user_id)
        d["ho_va_ten"] = u.ho_va_ten if u else None
        out.append(d)
    return out


def query_sessions(args):
    q = AccessSession.query.join(User, User.id == AccessSession.user_id)
    text = (args.get("q") or "").strip()
    if text:
        like = f"%{text}%"
        q = q.filter((User.ho_va_ten.ilike(like)) | (User.email.ilike(like)) | (AccessSession.ip.ilike(like)))
    if args.get("client") in ("web", "app"):
        q = q.filter(AccessSession.client == args["client"])
    if args.get("user_id"):
        try:
            q = q.filter(AccessSession.user_id == int(args["user_id"]))
        except ValueError:
            raise ValueError("user_id phải là số.")
    since, until = _parse_day(args.get("tu_ngay")), _parse_day(args.get("den_ngay"), end=True)
    if since:
        q = q.filter((AccessSession.ended_at.is_(None)) | (AccessSession.ended_at >= since))
    if until:
        q = q.filter(AccessSession.started_at < until)
    return q.order_by(AccessSession.started_at.desc(), AccessSession.id.desc())


def serialize_sessions(items):
    live = _live_session_ids()
    now = _utcnow()
    ids = {x.user_id for x in items}
    users = {u.id: u for u in User.query.filter(User.id.in_(ids)).all()} if ids else {}
    out = []
    for s in items:
        is_live = s.ended_at is None and s.id in live
        fin = now if is_live else (s.ended_at or s.last_seen_at)
        u = users.get(s.user_id)
        out.append(
            {
                "id": s.id,
                "user_id": s.user_id,
                "ho_va_ten": u.ho_va_ten if u else None,
                "email": u.email if u else None,
                "client": s.client,
                "thiet_bi": s.thiet_bi,
                "trinh_duyet": s.trinh_duyet,
                "he_dieu_hanh": s.he_dieu_hanh,
                "ip": s.ip,
                "bat_dau": _iso(s.started_at),
                "ket_thuc": None if is_live else _iso(fin),
                "dang_mo": is_live,
                "so_phut": round(max(0.0, (fin - s.started_at).total_seconds()) / 60, 1),
                "so_trang": s.so_trang or 0,
                "trang_cuoi": s.trang_cuoi,
            }
        )
    return out


def last_seen_map(user_ids):
    """Lần cuối dùng hệ thống của từng người (cột "Hoạt động gần nhất" ở trang Người dùng)."""
    if not user_ids:
        return {}
    rows = (
        db.session.query(AccessSession.user_id, func.max(AccessSession.last_seen_at))
        .filter(AccessSession.user_id.in_(user_ids))
        .group_by(AccessSession.user_id)
        .all()
    )
    return {uid: _iso(t) for uid, t in rows}
