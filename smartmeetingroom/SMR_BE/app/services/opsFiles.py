"""Áp cài đặt trên trang Quản trị sang các container khác, và đọc bản sao lưu / nhật ký nginx cho trang Quản trị.

Các container trao đổi qua thư mục dùng chung (docker-compose.yml), không container nào gọi lệnh của container khác:

- Gateway nginx (OPS_GATEWAY_DIR, trong gateway là /etc/nginx/smr-dynamic): BE ghi các tệp .conf nhỏ (giới hạn tần
  suất, IP miễn giới hạn), cuối cùng ghi .version. gateway/smr/start.sh thấy đổi thì kiểm tra (`nginx -t`) rồi nạp
  lại, ghi kết quả ra .status. Cấu hình lỗi thì nginx giữ nguyên cấu hình cũ đang chạy.
- Dịch vụ backup (OPS_BACKUP_DIR, trong container backup là /backups): BE ghi .smr-backup.conf (giờ sao lưu, số ngày
  giữ), .run-now (sao lưu ngay), .restore-request (khôi phục bản nào). ops/backup.sh xem mỗi 10 giây, ghi kết quả
  ra .status.
- Nhật ký truy cập nginx (OPS_GATEWAY_LOG_DIR): chỉ đọc.
"""

import hashlib
import os
import re
import tempfile
import time
from datetime import datetime, timezone

from app.helpers.logger import setup_logger
from app.services import opsSettings
from config import Config

log = setup_logger()

GATEWAY_FILES = ("zones.conf", "whitelist.conf", "limit_api.conf", "limit_web.conf", "limit_auth.conf",
                 "limit_conn.conf")
_GW_HEADER = "# Do BE ghi theo cấu hình (SECURITY_WHITELIST, opsSettings.py). Đừng sửa tay: BE ghi đè mỗi 5 phút.\n"
_BK_HEADER = "# Do BE ghi theo Quản trị → Sao lưu. Đừng sửa tay: lần lưu sau trên trang sẽ ghi đè.\n"

# smr_db_20261207_0200.sql.gz (bản cũ), smr_db_20261207_020015.sql.gz, smr_db_20261207_101500_truoc-khoi-phuc.sql.gz
BACKUP_RE = re.compile(r"^smr_db_(\d{8})_(\d{4})(\d{2})?(?:_([a-z0-9-]{1,40}))?\.sql\.gz$")
BACKUP_EXT = ".sql.gz"
LOG_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.log$")
BACKUP_CONF = ".smr-backup.conf"
RUN_NOW = ".run-now"
RESTORE_REQUEST = ".restore-request"
STATUS = ".status"

# Dịch vụ backup ghi .status ít nhất mỗi phút; quá chừng này không thấy cập nhật = coi như không chạy
_BACKUP_ALIVE_SECONDS = 180
TAIL_MAX_BYTES = 4 * 1024 * 1024
TAIL_MAX_LINES = 2000


# ---------------------------------------------------------------- tiện ích


def _write_atomic(path, text):
    """Ghi tệp trọn vẹn (ghi tệp tạm rồi đổi tên — bên đọc không bao giờ thấy tệp ghi dở). Trả về False nếu nội
    dung đã y hệt (không ghi, tránh làm gateway nạp lại vô ích)."""
    try:
        with open(path, encoding="utf-8") as f:
            if f.read() == text:
                return False
    except (FileNotFoundError, UnicodeDecodeError):
        pass
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".tmp-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        os.chmod(tmp, 0o644)
        os.replace(tmp, path)
    except Exception:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise
    return True


def _read_kv(path):
    """Đọc tệp dạng khoá=giá trị (tệp trạng thái do script shell ghi)."""
    out = {}
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            for line in f:
                if "=" in line and not line.lstrip().startswith("#"):
                    k, v = line.rstrip("\r\n").split("=", 1)
                    out[k.strip()] = v.strip()
    except (FileNotFoundError, NotADirectoryError, PermissionError):
        return {}
    return out


def _iso(epoch):
    try:
        return datetime.fromtimestamp(int(float(epoch)), timezone.utc).isoformat()
    except (TypeError, ValueError, OverflowError, OSError):
        return None


def _dir(path):
    return path if path and os.path.isdir(path) else None


def gateway_dir():
    return _dir(Config.OPS_GATEWAY_DIR)


def backup_dir():
    return _dir(Config.OPS_BACKUP_DIR)


def log_dir():
    return _dir(Config.OPS_GATEWAY_LOG_DIR)


# ---------------------------------------------------------------- gateway nginx


def render_gateway(cfg):
    """Nội dung các tệp cấu hình động của nginx (xem gateway/smr/http.conf, locations.conf)."""
    whitelist = "".join(f"{net} 1;\n" for net in cfg["whitelist"])
    return {
        "zones.conf": _GW_HEADER + (
            f"limit_req_zone $smr_limit_key zone=smr_api:20m  rate={cfg['rate_api_per_sec']}r/s;\n"
            f"limit_req_zone $smr_limit_key zone=smr_auth:10m rate={cfg['rate_auth_per_min']}r/m;\n"
            f"limit_req_zone $smr_limit_key zone=smr_web:10m  rate={cfg['rate_web_per_sec']}r/s;\n"
        ),
        "whitelist.conf": _GW_HEADER + whitelist,
        "limit_api.conf": _GW_HEADER + f"limit_req zone=smr_api burst={cfg['burst_api']} nodelay;\n",
        "limit_web.conf": _GW_HEADER + f"limit_req zone=smr_web burst={cfg['burst_web']} nodelay;\n",
        "limit_auth.conf": _GW_HEADER + f"limit_req zone=smr_auth burst={cfg['burst_auth']} nodelay;\n",
        "limit_conn.conf": _GW_HEADER + f"limit_conn smr_conn {cfg['conn_per_ip']};\n",
    }


def _version(files):
    h = hashlib.sha256()
    for name in sorted(files):
        h.update(name.encode() + b"\0" + files[name].encode("utf-8") + b"\0")
    return h.hexdigest()[:16]


def sync_gateway(cfg=None):
    """Ghi cấu hình động cho gateway. Trả về mã phiên bản, hoặc None nếu chưa nối thư mục gateway."""
    d = gateway_dir()
    if not d:
        return None
    files = render_gateway(cfg or opsSettings.get())
    for name, text in files.items():
        _write_atomic(os.path.join(d, name), text)
    version = _version(files)
    _write_atomic(os.path.join(d, ".version"), version + "\n")  # ghi sau cùng: gateway nhìn tệp này để nạp lại
    return version


def gateway_status():
    """Gateway đã áp dụng cài đặt đang lưu chưa: off | unknown | pending | ok | error."""
    d = gateway_dir()
    if not d:
        return {"state": "off", "message": "Chưa nối với gateway (chỉ có khi chạy bằng docker compose)."}
    expected = _version(render_gateway(opsSettings.get()))
    st = _read_kv(os.path.join(d, STATUS))
    if not st:
        return {"state": "unknown", "message": "Gateway chưa báo trạng thái (đang khởi động, hoặc chưa chạy bằng "
                                               "gateway/smr/start.sh)."}
    out = {"at": _iso(st.get("at")), "message": st.get("message") or ""}
    if st.get("version") != expected:
        out["state"] = "pending"
        out["message"] = "Đang chờ gateway nạp cấu hình mới (vài giây)."
    elif st.get("state") == "error":
        out["state"] = "error"
        out["message"] = out["message"] or "Gateway không nạp được cấu hình mới — vẫn chạy theo cấu hình cũ."
    else:
        out["state"] = "ok"
    return out


# ---------------------------------------------------------------- sao lưu


def render_backup(cfg):
    return _BK_HEADER + (
        f"BACKUP_ENABLED={1 if cfg['backup_enabled'] else 0}\n"
        f"BACKUP_HOUR={cfg['backup_hour']}\n"
        f"BACKUP_KEEP_DAYS={cfg['backup_keep_days']}\n"
        f"LOG_KEEP_DAYS={cfg['log_keep_days']}\n"
    )


def sync_backup(cfg=None):
    d = backup_dir()
    if not d:
        return False
    _write_atomic(os.path.join(d, BACKUP_CONF), render_backup(cfg or opsSettings.get()))
    return True


def sync_all(cfg=None):
    """Ghi cài đặt ra cho gateway + dịch vụ backup. Lỗi ghi tệp không làm hỏng việc lưu cài đặt — trả về lỗi để
    trang hiển thị."""
    if cfg is None:
        cfg = opsSettings.get()
        if not opsSettings.loaded_from_db():
            return ["Chưa đọc được cài đặt từ CSDL — tạm chưa ghi cấu hình cho gateway / sao lưu."]
    errors = []
    for name, fn in (("gateway", sync_gateway), ("sao lưu", sync_backup)):
        try:
            fn(cfg)
        except Exception as e:
            log.exception("opsFiles: không ghi được cấu hình %s", name)
            errors.append(f"Không ghi được cấu hình {name}: {e}")
    return errors


def _backup_item(d, name):
    m = BACKUP_RE.match(name)
    st = os.stat(os.path.join(d, name))
    return {
        "id": name[: -len(BACKUP_EXT)],  # trên đường dẫn API dùng mã (không đuôi .sql.gz — đuôi đó là bẫy dò quét)
        "name": name,
        "size": st.st_size,
        "created_at": _iso(st.st_mtime),
        "kind": "truoc_khoi_phuc" if (m and m.group(4) == "truoc-khoi-phuc") else "thuong",
    }


def list_backups():
    d = backup_dir()
    if not d:
        return None
    items = []
    for name in os.listdir(d):
        if BACKUP_RE.match(name) and os.path.isfile(os.path.join(d, name)):
            try:
                items.append(_backup_item(d, name))
            except OSError:
                continue
    items.sort(key=lambda x: x["name"], reverse=True)
    return items


def backup_name(backup_id):
    """Mã trên đường dẫn API (smr_db_20261207_020015) → tên tệp; nhận cả tên tệp đầy đủ."""
    if not isinstance(backup_id, str):
        return None
    return backup_id if backup_id.endswith(BACKUP_EXT) else backup_id + BACKUP_EXT


def backup_path(backup_id):
    """Đường dẫn bản sao lưu theo mã / tên — chỉ nhận đúng mẫu tên, không đi ra ngoài thư mục sao lưu."""
    d = backup_dir()
    name = backup_name(backup_id)
    if not d or not name or not BACKUP_RE.match(name):
        raise LookupError("Không có bản sao lưu này.")
    path = os.path.join(d, name)
    if not os.path.isfile(path):
        raise LookupError("Không có bản sao lưu này.")
    return path


def _pending_restore(d):
    try:
        with open(os.path.join(d, RESTORE_REQUEST), encoding="utf-8") as f:
            return f.readline().strip() or None
    except (FileNotFoundError, UnicodeDecodeError):
        return None


def backup_status():
    d = backup_dir()
    if not d:
        return {"state": "off", "message": "Chưa nối với dịch vụ sao lưu (chỉ có khi chạy bằng docker compose)."}
    st = _read_kv(os.path.join(d, STATUS))
    try:
        age = time.time() - int(st.get("at", "0"))
    except ValueError:
        age = None
    alive = bool(st) and age is not None and age < _BACKUP_ALIVE_SECONDS
    out = {
        "alive": alive,
        "state": (st.get("state") or "idle") if alive else "down",
        "action": st.get("action") or None,
        "detail": st.get("detail") or "",
        "at": _iso(st.get("at")),
        "last_ok_at": _iso(st.get("last_ok_at")),
        "last_ok_file": st.get("last_ok_file") or None,
        "last_error_at": _iso(st.get("last_error_at")),
        "last_error": st.get("last_error") or None,
        "pending_backup": os.path.exists(os.path.join(d, RUN_NOW)),
        "pending_restore": _pending_restore(d),
    }
    if not alive:
        out["message"] = ("Dịch vụ sao lưu không chạy (container backup đã dừng?). Yêu cầu sao lưu/khôi phục sẽ "
                          "chờ tới khi dịch vụ chạy lại.")
    return out


def request_backup(by):
    d = backup_dir()
    if not d:
        raise ValueError("Chưa nối với dịch vụ sao lưu.")
    if os.path.exists(os.path.join(d, RUN_NOW)):
        raise ValueError("Đã có yêu cầu sao lưu đang chờ.")
    if backup_status().get("state") == "running":
        raise ValueError("Dịch vụ sao lưu đang chạy một việc khác, chờ xong rồi thử lại.")
    _write_atomic(os.path.join(d, RUN_NOW), f"by={by}\nat={int(time.time())}\n")
    return backup_status()


def request_restore(backup_id, by):
    d = backup_dir()
    if not d:
        raise ValueError("Chưa nối với dịch vụ sao lưu.")
    name = os.path.basename(backup_path(backup_id))
    if _pending_restore(d):
        raise ValueError("Đã có yêu cầu khôi phục đang chờ.")
    status = backup_status()
    if status.get("state") == "running":
        raise ValueError("Dịch vụ sao lưu đang chạy một việc khác, chờ xong rồi thử lại.")
    if not status.get("alive"):
        raise ValueError("Dịch vụ sao lưu không chạy nên chưa khôi phục được.")
    _write_atomic(os.path.join(d, RESTORE_REQUEST), f"{name}\nby={by}\nat={int(time.time())}\n")
    return backup_status()


def delete_backup(backup_id):
    path = backup_path(backup_id)
    if _pending_restore(os.path.dirname(path)) == os.path.basename(path):
        raise ValueError("Bản này đang chờ khôi phục, chưa xoá được.")
    os.remove(path)


# ---------------------------------------------------------------- nhật ký máy chủ web (nginx)


def list_logs():
    d = log_dir()
    if not d:
        return None
    items = []
    for name in os.listdir(d):
        path = os.path.join(d, name)
        if LOG_RE.match(name) and os.path.isfile(path):
            st = os.stat(path)
            items.append({"name": name, "size": st.st_size, "updated_at": _iso(st.st_mtime)})
    items.sort(key=lambda x: x["updated_at"] or "", reverse=True)
    return items


def log_path(name):
    d = log_dir()
    if not d or not isinstance(name, str) or not LOG_RE.match(name):
        raise LookupError("Không có tệp nhật ký này.")
    path = os.path.join(d, name)
    if not os.path.isfile(path):
        raise LookupError("Không có tệp nhật ký này.")
    return path


def tail_log(name, lines=200, q=None):
    """Các dòng cuối của tệp nhật ký (đọc tối đa 4 MB cuối tệp), lọc theo chuỗi `q` nếu có (không phân biệt hoa
    thường) — đủ để tra một IP / đường dẫn gần đây mà không phải tải cả tệp."""
    path = log_path(name)
    lines = max(1, min(int(lines), TAIL_MAX_LINES))
    size = os.path.getsize(path)
    start = max(0, size - TAIL_MAX_BYTES)
    with open(path, "rb") as f:
        f.seek(start)
        raw = f.read()
    text = raw.decode("utf-8", errors="replace").splitlines()
    if start > 0 and text:
        text = text[1:]  # dòng đầu bị cắt dở
    if q:
        needle = q.strip().lower()[:200]
        if needle:
            text = [t for t in text if needle in t.lower()]
    return {"name": name, "size": size, "truncated": start > 0, "lines": text[-lines:]}
