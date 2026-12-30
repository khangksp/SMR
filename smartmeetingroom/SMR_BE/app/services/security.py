"""Tự phát hiện hành vi tấn công và tự chặn IP (quytacbaomat.md, mục 2).

Ba loại dấu hiệu, đếm theo IP trong Redis (dùng chung mọi tiến trình, không dùng biến trong RAM):
  - ATTACK: đường dẫn / query có chuỗi tấn công (SQLi, ../, <script, ${jndi:…) hoặc User-Agent của công cụ dò quét.
    Yêu cầu đó bị từ chối ngay (403); quá SECURITY_ATTACK_LIMIT lần trong 1 giờ thì chặn IP.
  - TRAP: chạm đường dẫn bẫy (/.env, /.git, /phpmyadmin, /wp-admin, tệp sao lưu…). nginx trả 404 và báo về đây
    (POST nội bộ /api/v1/security/trap); quá SECURITY_TRAP_LIMIT lần trong 1 giờ thì chặn.
  - FAIL: phản hồi lỗi 400/401/403/404/405 cho yêu cầu KHÔNG kèm phiên đăng nhập; quá SECURITY_FAIL_LIMIT lần
    trong SECURITY_FAIL_WINDOW giây thì chặn (dò API, thử token bừa).

IP bị chặn nhận 403 cho mọi API và không mở được kết nối realtime, trong SECURITY_BAN_SECONDS (mặc định 7 ngày).
Không bao giờ chặn: SECURITY_WHITELIST, và IP nội bộ khi SECURITY_BAN_PRIVATE=false (xem config.py).
Quản trị viên xem / gỡ ở Quản trị → Bảo mật; gỡ khẩn cấp: `python scripts/unban_ip.py --all`.
Tắt hẳn khi cần: SECURITY_ENABLED=false.
"""

import ipaddress
import json
import os
import re
import threading
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import unquote_plus

from flask import g, has_request_context, jsonify, request

from app.helpers.logger import setup_logger
from app.services import opsSettings
from config import Config

log = setup_logger()

EVENTS_KEEP = 1000  # số sự kiện gần nhất giữ lại để xem và làm thư tóm tắt
HOUR = 3600

KIND_LABEL = {
    "ATTACK": "Chuỗi tấn công",
    "SCANNER": "Công cụ dò quét",
    "TRAP": "Chạm đường dẫn bẫy",
    "FAIL": "Nhiều lỗi khi chưa đăng nhập",
    "BAN": "Tự chặn IP",
    "MANUAL_BAN": "Quản trị viên chặn",
    "UNBAN": "Gỡ chặn",
}

# ---------------------------------------------------------------- nhận dạng

_ATTACK = re.compile(
    r"(\.\./|\.\.\\|/etc/passwd|/etc/shadow|/proc/self/|win\.ini|boot\.ini"
    r"|union(\s|/\*.*?\*/|\+)+(all(\s|\+)+)?select|information_schema|sleep\(\s*\d|benchmark\(|load_file\(|into\s+outfile"
    r"|xp_cmdshell|waitfor\s+delay|'\s*or\s*'?\d*'?\s*=\s*'?\d|\bor\s+1\s*=\s*1\b|;\s*drop\s+table"
    r"|<script|javascript:|onerror\s*=|onload\s*=|document\.cookie|<svg[^>]*on\w+\s*="
    r"|\$\{jndi:|\$\{env:|\{\{\s*\d+\s*\*\s*\d+\s*\}\}|<\?php|php://|expect://|base64_decode\("
    # lệnh hệ thống chỉ tính khi đi kèm dấu nối lệnh — chữ "powershell" trần có thể là tên tài liệu ai đó tìm
    r"|/bin/(ba)?sh\b|[;|`]\s*(wget|curl|cmd(\.exe)?|powershell|nc|bash|sh)\s)",
    re.IGNORECASE,
)
_SCANNER_UA = re.compile(
    r"(sqlmap|nikto|nuclei|acunetix|wpscan|dirbuster|gobuster|feroxbuster|ffuf|masscan|nmap scripting|zgrab|"
    r"jaeles|whatweb|openvas|nessus|netsparker|havij|commix|xsstrike)",
    re.IGNORECASE,
)
# Đường dẫn bẫy khi lọt tới API (nginx đã chặn phần lớn ở ngoài vùng /api/)
TRAP_PATH = re.compile(
    r"(/\.(env|git|svn|hg|ht|aws|docker|ssh|vscode|idea|DS_Store)|/(phpmyadmin|pma|myadmin|adminer|wp-admin|wp-login|"
    r"wp-content|wp-includes|xmlrpc\.php|cgi-bin|vendor/phpunit|actuator|server-status|solr|jenkins|manager/html)"
    r"|\.(bak|old|orig|swp|sql|sql\.gz|tar|tar\.gz|tgz|zip|rar|7z|php|asp|aspx|jsp|cgi)$|/(config|settings|"
    r"database|db|backup|dump)\.(php|ya?ml|json|ini|xml|sql|bak)$)",
    re.IGNORECASE,
)


def _decoded(s):
    """Giải mã URL 2 lần (kẻ tấn công hay mã hoá lồng %252e%252e); dấu + trong query là dấu cách."""
    once = unquote_plus(s or "")
    return once + " " + unquote_plus(once)


def attack_in_request():
    """Mô tả ngắn nếu yêu cầu hiện tại có dấu hiệu tấn công, ngược lại None. CHỈ xét đường dẫn, query và
    User-Agent — không xét thân yêu cầu (nội dung cuộc họp, biên bản có thể chứa chữ bất kỳ)."""
    raw = request.full_path if request.query_string else request.path
    m = _ATTACK.search(_decoded(raw))
    if m:
        return "ATTACK", m.group(0)[:80]
    ua = request.headers.get("User-Agent", "")
    m = _SCANNER_UA.search(ua)
    if m:
        return "SCANNER", m.group(0)[:80]
    return None


# ---------------------------------------------------------------- nơi lưu (Redis, dự phòng bộ nhớ khi chạy test)


class _MemoryStore:
    """Chỉ dùng cho test / máy không có Redis — mỗi tiến trình một bản riêng."""

    def __init__(self):
        self._kv, self._exp, self._list, self._windows = {}, {}, [], {}
        self._lock = threading.Lock()

    def _alive(self, k):
        e = self._exp.get(k)
        if e is not None and e < time.time():
            self._kv.pop(k, None)
            self._exp.pop(k, None)
        return k in self._kv

    def incr(self, key, ttl):
        with self._lock:
            if not self._alive(key):
                self._kv[key] = 0
                self._exp[key] = time.time() + ttl
            self._kv[key] += 1
            return self._kv[key]

    def set(self, key, value, ttl):
        with self._lock:
            self._kv[key] = value
            self._exp[key] = time.time() + ttl

    def get(self, key):
        with self._lock:
            return self._kv.get(key) if self._alive(key) else None

    def delete(self, key):
        with self._lock:
            self._kv.pop(key, None)
            self._exp.pop(key, None)

    def keys(self, prefix):
        with self._lock:
            return [k for k in list(self._kv) if k.startswith(prefix) and self._alive(k)]

    def hit(self, key, window):
        """Cửa sổ trượt: ghi 1 lần, trả về số lần trong `window` giây gần nhất."""
        now = time.time()
        with self._lock:
            q = self._windows.setdefault(key, [])
            q[:] = [t for t in q if now - t < window]
            q.append(now)
            return len(q)

    def set_nx(self, key, value, ttl):
        """Đặt khoá nếu chưa có — trả về True nếu mình là người đặt (dùng làm khoá "ai đang gửi")."""
        with self._lock:
            if self._alive(key):
                return False
            self._kv[key] = value
            self._exp[key] = time.time() + ttl
            return True

    def qpush(self, key, raw, ttl):
        with self._lock:
            q = self._windows.setdefault("q:" + key, [])
            q.append(raw)

    def qdrain(self, key):
        with self._lock:
            q = self._windows.get("q:" + key) or []
            out = list(q)
            q.clear()
            return out

    def qlen(self, key):
        with self._lock:
            return len(self._windows.get("q:" + key) or [])

    def push_event(self, raw):
        with self._lock:
            self._list.insert(0, raw)
            del self._list[EVENTS_KEEP:]

    def events(self, n):
        with self._lock:
            return list(self._list[:n])

    def clear(self):
        with self._lock:
            self._kv.clear()
            self._exp.clear()
            self._list.clear()
            self._windows.clear()


class _RedisStore:
    PREFIX = "sec:"

    def __init__(self, client):
        self.r = client

    def incr(self, key, ttl):
        p = self.r.pipeline()
        p.incr(self.PREFIX + key)
        p.expire(self.PREFIX + key, ttl, nx=True)
        return p.execute()[0]

    def set(self, key, value, ttl):
        self.r.set(self.PREFIX + key, value, ex=max(1, int(ttl)))

    def get(self, key):
        return self.r.get(self.PREFIX + key)

    def delete(self, key):
        self.r.delete(self.PREFIX + key)

    def keys(self, prefix):
        n = len(self.PREFIX)
        return [k[n:] for k in self.r.scan_iter(match=self.PREFIX + prefix + "*", count=500)]

    def hit(self, key, window):
        now = time.time()
        k = self.PREFIX + key
        p = self.r.pipeline()
        p.zremrangebyscore(k, 0, now - window)
        p.zadd(k, {f"{now:.6f}:{os.urandom(3).hex()}": now})
        p.zcard(k)
        p.expire(k, int(window) + 1)
        return p.execute()[2]

    def set_nx(self, key, value, ttl):
        return bool(self.r.set(self.PREFIX + key, value, ex=max(1, int(ttl)), nx=True))

    def qpush(self, key, raw, ttl):
        p = self.r.pipeline()
        p.rpush(self.PREFIX + "q:" + key, raw)
        p.expire(self.PREFIX + "q:" + key, max(1, int(ttl)))
        p.execute()

    def qdrain(self, key):
        p = self.r.pipeline()  # MULTI/EXEC: đọc hết rồi xoá trong một bước, không mất mục chen vào giữa
        p.lrange(self.PREFIX + "q:" + key, 0, -1)
        p.delete(self.PREFIX + "q:" + key)
        return p.execute()[0]

    def qlen(self, key):
        return self.r.llen(self.PREFIX + "q:" + key)

    def push_event(self, raw):
        p = self.r.pipeline()
        p.lpush(self.PREFIX + "events", raw)
        p.ltrim(self.PREFIX + "events", 0, EVENTS_KEEP - 1)
        p.execute()

    def events(self, n):
        return self.r.lrange(self.PREFIX + "events", 0, n - 1)

    def clear(self):
        for k in self.r.scan_iter(match=self.PREFIX + "*", count=500):
            self.r.delete(k)


_store = None
_store_lock = threading.Lock()


def store():
    global _store
    if _store is None:
        with _store_lock:
            if _store is None:
                if Config.SECURITY_STORE == "memory":
                    _store = _MemoryStore()
                else:
                    from app.extensions import redis_client

                    try:
                        redis_client.ping()
                        _store = _RedisStore(redis_client)
                    except Exception as e:  # không có Redis: vẫn chạy, nhưng chỉ đếm trong tiến trình này
                        log.warning(f"security: không kết nối được Redis ({e}) — tạm đếm trong bộ nhớ.")
                        _store = _MemoryStore()
    return _store


def reset_for_tests():
    store().clear()
    opsSettings.invalidate()
    from app.services import securityPush

    securityPush.reset_for_tests()


# ---------------------------------------------------------------- IP


def client_ip():
    """IP người dùng. Gateway nginx GHI ĐÈ X-Real-IP bằng IP thật (đã xử lý Cloudflare/proxy tin cậy ở gateway),
    nên người dùng không tự khai IP khác được. Chỉ tin X-Real-IP khi yêu cầu tới từ mạng nội bộ (chính gateway trong
    mạng Docker); ai gọi thẳng vào BE từ Internet thì lấy địa chỉ kết nối thật, header tự khai bị bỏ qua.
    Chạy dev không qua gateway (Vite proxy + Cloudflare tunnel) thì lấy CF-Connecting-IP — cũng chỉ khi tới từ máy
    nội bộ; qua gateway thì X-Real-IP luôn có nên header này không được dùng."""
    remote = (request.remote_addr or "").strip()
    real = (request.headers.get("X-Real-IP") or request.headers.get("CF-Connecting-IP") or "").strip()
    if real and (not remote or is_private(remote)):
        return real[:64]
    return remote[:64]


def settings():
    """Ngưỡng bảo mật đang dùng — cố định theo cấu hình máy chủ (.env / config.py), xem services/opsSettings.py."""
    return opsSettings.get()


def _networks(items):
    out = []
    for part in items or []:
        try:
            out.append(ipaddress.ip_network(str(part).strip(), strict=False))
        except ValueError:
            log.warning(f"security: danh sách miễn chặn có mục không hợp lệ: {part!r}")
    return out


def is_whitelisted(ip):
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        return False
    if addr.is_loopback:
        return True
    return any(addr in net for net in _networks(settings()["whitelist"]))


def is_private(ip):
    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return False
    return a.is_private or a.is_loopback or a.is_link_local


def can_ban(ip):
    if not ip or is_whitelisted(ip):
        return False
    return settings()["ban_private"] or not is_private(ip)


# ---------------------------------------------------------------- sự kiện + chặn


def _now():
    return datetime.now(timezone.utc)


def record_event(kind, ip, detail="", path=None, user_agent=None, extra=None):
    ev = {
        "at": _now().isoformat(),
        "kind": kind,
        "ip": ip,
        "detail": (detail or "")[:200],
        "path": (path if path is not None else (request.full_path if has_request_context() else ""))[:300].rstrip("?"),
        "ua": (
            user_agent
            if user_agent is not None
            else (request.headers.get("User-Agent", "") if has_request_context() else "")
        )[:200],
    }
    if extra:
        ev.update(extra)
    try:
        store().push_event(json.dumps(ev, ensure_ascii=False))
    except Exception as e:
        log.error(f"security: không ghi được sự kiện: {e}")
    log.warning(f"[bảo mật] {kind} ip={ip} {ev['detail']} {ev['path']}")
    return ev


def ban_info(ip):
    raw = store().get(f"ban:{ip}")
    if not raw:
        return None
    try:
        return json.loads(raw)
    except ValueError:
        return {"ip": ip}


# Tái phạm: IP bị tự chặn lại trong vòng 90 ngày kể từ lần đầu thì lần sau chặn lâu gấp 4 (7 ngày → 28 ngày → 90 ngày)
OFFENSE_MEMORY = 90 * 86400
OFFENSE_FACTOR = 4
OFFENSE_MAX_SECONDS = 90 * 86400


def escalated_seconds(base, offense):
    """Thời gian chặn cho lần tự chặn thứ `offense` (1 = lần đầu)."""
    if offense <= 1:
        return int(base)
    return int(min(base * OFFENSE_FACTOR ** (offense - 1), max(base, OFFENSE_MAX_SECONDS)))


def ban(ip, reason, seconds=None, by=None, kind="BAN"):
    """Chặn IP. Trả về thông tin lệnh chặn (None nếu IP thuộc diện không được chặn)."""
    if not can_ban(ip) and kind == "BAN":
        return None
    offense = 0
    if kind == "BAN" and not seconds:
        offense = store().incr(f"offense:{ip}", OFFENSE_MEMORY)
        seconds = escalated_seconds(settings()["ban_hours"] * 3600, offense)
        if offense > 1:
            reason = f"{reason} (bị chặn lần thứ {offense} gần đây, chặn lâu hơn)"
    seconds = int(seconds or settings()["ban_hours"] * 3600)
    until = _now() + timedelta(seconds=seconds)
    info = {"ip": ip, "reason": reason[:200], "at": _now().isoformat(), "until": until.isoformat(), "by": by, "kind": kind}
    if offense:
        info["offense"] = offense
    store().set(f"ban:{ip}", json.dumps(info, ensure_ascii=False), seconds)
    record_event(kind, ip, reason, extra={"until": info["until"], "by": by})
    if kind == "BAN":
        _audit_auto_ban(info, seconds)
        _alert_ban(info)
        _push_ban(info)
    return info


def _push_ban(info):
    """Thông báo đẩy về máy quản trị viên (gom lại khi nhiều IP bị chặn dồn dập) — services/securityPush.py."""
    try:
        from app.services import securityPush

        securityPush.notify_ban(info)
    except Exception as e:
        log.error(f"security: không xếp được thông báo đẩy: {e}")


def _audit_auto_ban(info, seconds):
    """Tự chặn cũng hiện trong Nhật ký hệ thống (nhóm Bảo mật) cạnh thao tác của người dùng — chặn tay đã có dòng
    nhật ký riêng do API ghi."""
    from app.services import auditLog

    hours = seconds / 3600
    span = f"{hours:g} giờ" if hours < 48 else f"{hours / 24:g} ngày"
    auditLog.write_system(
        "BAO_MAT", auditLog.AUTO_BAN, f"Tự chặn IP {info['ip']} trong {span} — {info['reason']}", ip=info["ip"]
    )


def unban(ip, by=None):
    existed = store().get(f"ban:{ip}") is not None
    store().delete(f"ban:{ip}")
    store().delete(f"offense:{ip}")  # quản trị viên gỡ = chặn nhầm → lần sau tính lại từ đầu
    for kind in ("ATTACK", "TRAP", "FAIL"):
        store().delete(f"cnt:{kind}:{ip}")
    if existed:
        record_event("UNBAN", ip, f"Gỡ chặn{' bởi ' + by if by else ''}", path="", user_agent="")
    return existed


def unban_all(by=None):
    n = 0
    for key in store().keys("ban:"):
        if unban(key[len("ban:"):], by=by):
            n += 1
    return n


def list_bans():
    out = []
    for key in store().keys("ban:"):
        info = ban_info(key[len("ban:"):])
        if info:
            out.append(info)
    out.sort(key=lambda b: b.get("at") or "", reverse=True)
    return out


def recent_events(n=200):
    out = []
    for raw in store().events(n):
        try:
            out.append(json.loads(raw))
        except ValueError:
            continue
    return out


def _count(kind, ip, window):
    return store().incr(f"cnt:{kind}:{ip}", window)


def strike(kind, ip, detail):
    """Ghi 1 dấu hiệu; đủ ngưỡng thì chặn. Trả về thông tin chặn nếu vừa chặn."""
    cfg = settings()
    limits = {
        "ATTACK": (cfg["attack_limit"], HOUR),
        "SCANNER": (cfg["attack_limit"], HOUR),
        "TRAP": (cfg["trap_limit"], HOUR),
        "FAIL": (cfg["fail_limit"], cfg["fail_window_minutes"] * 60),
    }
    limit, window = limits[kind]
    counter = "ATTACK" if kind == "SCANNER" else kind
    n = _count(counter, ip, window)
    if kind != "FAIL":  # lỗi 4xx lẻ tẻ không ghi từng cái, chỉ ghi khi đủ ngưỡng
        uid = _session_uid()
        record_event(kind, ip, detail, extra={"uid": uid} if uid else None)
    if n >= limit and not ban_info(ip):
        return ban(ip, f"{KIND_LABEL[kind]}: {n} lần — {detail}")
    return None


# ---------------------------------------------------------------- thư báo


def alert_recipients():
    """Người nhận thư cảnh báo: SECURITY_ALERT_EMAILS trong cấu hình máy chủ. Để trống = không gửi thư, sự kiện
    vẫn ghi lại và xem được ở Quản trị → Bảo mật."""
    return sorted({e.lower() for e in settings()["alert_emails"]})


def send_alert(subject, lines, counter="alert:hour", recipients=None, force=False):
    """Thư cảnh báo chung (chặn IP, thao tác nhạy cảm). Tối đa alert_max_per_hour thư mỗi giờ cho mỗi loại; vượt
    thì thôi gửi — mọi thứ vẫn có trong nhật ký và thư tóm tắt. `recipients` để gửi tới danh sách khác. `force`
    bỏ qua giới hạn mỗi giờ (đổi lịch sao lưu, khôi phục CSDL — việc phải biết ngay)."""
    try:
        recipients = sorted(set(recipients)) if recipients is not None else alert_recipients()
        if not recipients:
            return False
        if not force and store().incr(counter, HOUR) > settings()["alert_max_per_hour"]:
            return False
        from app.helpers.EmailHelper import send_email_async

        body = "\n".join(lines) + f"\n\nXem chi tiết: {Config.WEB_BASE_URL}/admin/security"
        html = "".join(f"<p>{_esc(x)}</p>" for x in lines if x) + (
            f'<p><a href="{Config.WEB_BASE_URL}/admin/security">Mở Quản trị → Bảo mật</a></p>'
        )
        send_email_async(f"[SMR] {subject}", recipients, body, html)
        return True
    except Exception as e:
        log.error(f"security: không gửi được thư cảnh báo: {e}")
        return False


def _alert_ban(info):
    """Thư báo ngay khi tự chặn."""
    send_alert(
        f"Đã tự chặn IP {info['ip']}",
        [
            f"Hệ thống phòng họp thông minh vừa tự chặn IP {info['ip']}.",
            f"Lý do: {info['reason']}",
            f"Chặn đến: {_vn(info['until'])}",
            "Nếu chặn nhầm, vào Quản trị → Bảo mật để gỡ chặn.",
        ],
    )


def _esc(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _vn(iso):
    try:
        return (datetime.fromisoformat(iso) + timedelta(hours=7)).strftime("%H:%M %d/%m/%Y")
    except Exception:
        return iso


def daily_digest(now=None):
    """Thư tóm tắt 24 giờ qua — CHỈ gửi khi có IP bị chặn hoặc số dấu hiệu >= digest_min_events.
    Trả về True nếu đã xếp gửi."""
    if not settings()["digest_enabled"]:
        return False
    now = now or _now()
    since = now - timedelta(hours=24)
    evs = [e for e in recent_events(EVENTS_KEEP) if e.get("at") and datetime.fromisoformat(e["at"]) >= since]
    bans = [e for e in evs if e.get("kind") == "BAN"]
    signals = [e for e in evs if e.get("kind") in ("ATTACK", "SCANNER", "TRAP")]
    if not bans and len(signals) < settings()["digest_min_events"]:
        return False
    recipients = alert_recipients()
    if not recipients:
        return False
    by_kind, by_ip = {}, {}
    for e in signals:
        by_kind[e["kind"]] = by_kind.get(e["kind"], 0) + 1
        by_ip[e["ip"]] = by_ip.get(e["ip"], 0) + 1
    top = sorted(by_ip.items(), key=lambda x: -x[1])[:10]
    lines = [f"- {KIND_LABEL.get(k, k)}: {n}" for k, n in by_kind.items()]
    ban_lines = [f"- {b['ip']}: {b.get('detail', '')}" for b in bans]
    top_lines = [f"- {ip}: {n} lần" for ip, n in top]
    body = (
        "Tóm tắt bảo mật 24 giờ qua của hệ thống phòng họp thông minh.\n\n"
        + (("Dấu hiệu tấn công:\n" + "\n".join(lines) + "\n\n") if lines else "")
        + (("IP bị tự chặn:\n" + "\n".join(ban_lines) + "\n\n") if ban_lines else "")
        + (("IP xuất hiện nhiều nhất:\n" + "\n".join(top_lines) + "\n\n") if top_lines else "")
        + f"Chi tiết: {Config.WEB_BASE_URL}/admin/security"
    )
    html = "<pre style=\"font:14px/1.5 sans-serif;white-space:pre-wrap\">" + _esc(body) + "</pre>"
    from app.helpers.EmailHelper import send_email_async

    send_email_async(f"[SMR] Tóm tắt bảo mật {now.astimezone(timezone(timedelta(hours=7))):%d/%m/%Y}", recipients, body, html)
    return True


# ---------------------------------------------------------------- móc vào Flask


def _json_error(status, code, message):
    return jsonify({"status": "error", "status_code": status, "code": code, "message": message}), status


def _session_uid():
    """Mã người dùng của phiên đăng nhập kèm yêu cầu (kể cả token vừa hết hạn đang chờ gia hạn), None nếu không có.
    Token phải đúng chữ ký của hệ thống; gắn bừa một cookie/header giả thì coi như chưa đăng nhập."""
    if not has_request_context():
        return None
    auth = request.headers.get("Authorization", "")
    raw = auth[7:].strip() if auth.lower().startswith("bearer ") else None
    raw = raw or request.cookies.get("access_token_cookie") or request.cookies.get("refresh_token_cookie")
    if not raw:
        return None
    try:
        from flask_jwt_extended import decode_token

        return int(decode_token(raw, allow_expired=True).get("sub"))
    except Exception:
        return None


def _has_session():
    """Yêu cầu của người dùng thật — không tính vào "lỗi khi chưa đăng nhập"."""
    return _session_uid() is not None


def _before():
    if request.method == "OPTIONS" or not settings()["enabled"]:
        return None
    ip = client_ip()
    g.sec_ip = ip
    if request.endpoint == "security.trap_route":
        return None
    if ban_info(ip) and not is_whitelisted(ip):
        return _json_error(
            403, "IP_BANNED",
            "Địa chỉ IP của bạn đang bị tạm chặn vì có dấu hiệu tấn công. Nếu nhầm, hãy liên hệ quản trị viên.",
        )
    if TRAP_PATH.search(request.path):
        strike("TRAP", ip, request.path[:120])
        return _json_error(404, "NOT_FOUND", "Không tìm thấy.")
    hit = attack_in_request()
    if hit:
        kind, detail = hit
        strike(kind, ip, detail)
        return _json_error(403, "REQUEST_BLOCKED", "Yêu cầu bị từ chối.")
    return None


def _after(resp):
    try:
        if (
            resp.status_code in (400, 401, 403, 404, 405)
            and request.method != "OPTIONS"
            and settings()["enabled"]
            and not _has_session()
            and request.endpoint not in ("security.trap_route", "health.health_check")
        ):
            ip = getattr(g, "sec_ip", None) or client_ip()
            if not ban_info(ip):
                strike("FAIL", ip, f"{resp.status_code} {request.method} {request.path[:100]}")
    except Exception as e:
        log.error(f"security: lỗi khi đếm phản hồi lỗi: {e}")
    return resp


def setup_security(app):
    app.before_request(_before)
    app.after_request(_after)


def socket_allowed():
    """Kết nối realtime từ IP đang bị chặn thì từ chối."""
    if not settings()["enabled"]:
        return True
    ip = client_ip()
    return is_whitelisted(ip) or not ban_info(ip)
