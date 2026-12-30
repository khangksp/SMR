"""Bảo mật: điểm báo bẫy (nginx gọi vào) + trang Quản trị → Bảo mật (hoạt động: ai đang làm gì, ở đâu; chặn / gỡ
chặn IP ngay trên từng dòng)."""

import hashlib
import ipaddress
import json
import re
from datetime import datetime, timedelta, timezone

from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required

from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.services import security
from app.services.admin import assert_admin

security_bp = Blueprint("security", __name__)


@security_bp.route("/security/trap", methods=["GET", "POST", "HEAD", "PUT", "DELETE", "PATCH", "OPTIONS"])
def trap_route():
    """nginx chuyển các yêu cầu dò quét (/.env, /phpmyadmin, /wp-admin, tệp .bak…) vào đây, kèm đường dẫn gốc trong
    X-Trap-Path. Luôn trả 404. Ai tự gọi thẳng vào đây cũng chỉ tự ghi điểm cho chính IP của mình (X-Real-IP do
    gateway ghi đè), nên không cần khoá bí mật."""
    ip = security.client_ip()
    path = (request.headers.get("X-Trap-Path") or request.path)[:200]
    if security.settings()["enabled"] and not security.ban_info(ip):
        security.strike("TRAP", ip, path)
    return jsonify({"status": "error", "status_code": 404, "message": "Không tìm thấy."}), 404


def _run(fn, *args, status=200):
    try:
        return jsonify(apiHelper.success(data=fn(*args), status_code=status)), status
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


def _overview(uid, args):
    assert_admin(uid)
    try:
        limit = max(1, min(int(args.get("limit", 200)), security.EVENTS_KEEP))
    except ValueError:
        raise ValueError("limit phải là số.")
    cfg = security.settings()
    return {
        "enabled": cfg["enabled"],
        "your_ip": security.client_ip(),
        "alert_configured": bool(security.alert_recipients()),
        "bans": security.list_bans(),
        "events": security.recent_events(limit),
        "labels": security.KIND_LABEL,
        # ngưỡng tự chặn (cố định trong cấu hình máy chủ) — để trang nói rõ khi nào thì bị chặn
        "rules": {k: cfg[k] for k in ("ban_hours", "attack_limit", "trap_limit", "fail_limit", "fail_window_minutes")},
    }


def _valid_ip(raw):
    try:
        return str(ipaddress.ip_address((raw or "").strip()))
    except ValueError:
        raise ValueError("Địa chỉ IP không hợp lệ.")


def _who(uid):
    from app.models import db
    from app.models.User import User

    u = db.session.get(User, uid)
    return u.ho_va_ten if u else f"#{uid}"


def _manual_ban(uid, body):
    assert_admin(uid)
    ip = _valid_ip(body.get("ip"))
    if ip == security.client_ip():
        raise ValueError("Không tự chặn IP bạn đang dùng được.")
    if security.is_whitelisted(ip):
        raise ValueError("IP này nằm trong danh sách miễn chặn (cấu hình máy chủ), không chặn được.")
    try:
        hours = float(body.get("hours") or security.settings()["ban_hours"])
    except (TypeError, ValueError):
        raise ValueError("Số giờ chặn phải là số.")
    if not 0 < hours <= 24 * 365:
        raise ValueError("Số giờ chặn phải từ trên 0 tới 1 năm.")
    reason = (body.get("reason") or "").strip()[:200] or "Quản trị viên chặn thủ công"
    info = security.ban(ip, reason, seconds=int(hours * 3600), by=_who(uid), kind="MANUAL_BAN")
    return info


def _unban(uid, ip):
    assert_admin(uid)
    ip = _valid_ip(ip)
    if not security.unban(ip, by=_who(uid)):
        raise ValueError("IP này không bị chặn.")
    return {"ip": ip}


@security_bp.route("/admin/security", methods=["GET"])
@jwt_required()
def overview_route():
    return _run(_overview, get_current_user_id(), request.args)


@security_bp.route("/admin/security/bans", methods=["POST"])
@jwt_required()
def ban_route():
    return _run(_manual_ban, get_current_user_id(), request.get_json(silent=True) or {}, status=201)


@security_bp.route("/admin/security/bans/<path:ip>", methods=["DELETE"])
@jwt_required()
def unban_route(ip):
    return _run(_unban, get_current_user_id(), ip)


# ---------------------------------------------------------------- Hoạt động: ai đang làm gì, ở đâu

SIGNAL_KINDS = ("ATTACK", "SCANNER", "TRAP")
GROUP_GAP = timedelta(minutes=10)  # dấu hiệu cùng IP, cùng loại cách nhau dưới 10 phút gộp thành một dòng
ACK_KEY = "acks"  # {mã dòng: lúc bấm "đã xem"} — một khoá JSON, tự bỏ mục cũ hơn ACK_DAYS
ACK_DAYS = 90
ACK_MAX = 5000
NOTABLE_DAYS = 7  # đếm "chưa xem" trong chừng này ngày gần nhất
_ACK_ID = re.compile(r"^(a\d{1,12}|s[0-9a-f]{12})$")


def _aware(d):
    if d is None:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _parse_iso(raw):
    try:
        return _aware(datetime.fromisoformat(str(raw).replace("Z", "+00:00")))
    except (TypeError, ValueError):
        return None


def _iso(d):
    return _aware(d).isoformat().replace("+00:00", "Z")


def _acks():
    try:
        raw = security.store().get(ACK_KEY)
        data = json.loads(raw) if raw else {}
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _save_acks(new_ids):
    now = datetime.now(timezone.utc)
    acks = _acks()
    cutoff = now - timedelta(days=ACK_DAYS)
    acks = {k: v for k, v in acks.items() if (_parse_iso(v) or now) >= cutoff}
    for i in new_ids:
        acks[i] = _iso(now)
    if len(acks) > ACK_MAX:
        acks = dict(sorted(acks.items(), key=lambda kv: kv[1])[-ACK_MAX:])
    security.store().set(ACK_KEY, json.dumps(acks), ACK_DAYS * 86400)
    return len(new_ids)


def _notable_filter(uid):
    """Dòng nhật ký cần để mắt: tự chặn IP + thao tác nhạy cảm (cấp/gỡ quyền quản trị, khoá tài khoản, chặn IP, tải
    bản sao lưu, khôi phục…) — trừ việc chính mình vừa làm."""
    from sqlalchemy import and_, or_

    from app.models.AuditLog import AuditLog
    from app.services.auditLog import AUTO_BAN, SENSITIVE

    plain = sorted((SENSITIVE | {AUTO_BAN}) - {"admin.update_user_route"})
    return and_(
        or_(
            AuditLog.hanh_dong.in_(plain),
            and_(
                AuditLog.hanh_dong == "admin.update_user_route",
                or_(AuditLog.mo_ta.like("Khoá tài khoản%"), AuditLog.mo_ta.like("Mở khoá tài khoản%")),
            ),
        ),
        or_(AuditLog.user_id.is_(None), AuditLog.user_id != uid),
    )


def _signal_groups():
    """Dấu hiệu tấn công / dò quét (Redis) gộp theo IP + loại. Mã dòng lấy theo dấu hiệu ĐẦU TIÊN của nhóm nên giữ
    nguyên khi nhóm có thêm dấu hiệu mới."""
    groups, open_ = [], {}
    for ev in security.recent_events(security.EVENTS_KEEP):  # mới nhất trước
        kind = ev.get("kind")
        at = _parse_iso(ev.get("at"))
        if kind not in SIGNAL_KINDS or at is None:
            continue
        key = (ev.get("ip"), kind)
        grp = open_.get(key)
        if grp and grp["_first"] - at <= GROUP_GAP:
            grp["_first"], grp["_first_ev"] = at, ev
            grp["count"] += 1
            detail = ev.get("detail")
            if detail and detail not in grp["samples"] and len(grp["samples"]) < 5:
                grp["samples"].append(detail)
            grp["uid"] = grp["uid"] or ev.get("uid")
            continue
        grp = {
            "_at": at,
            "_first": at,
            "_first_ev": ev,
            "kind": kind,
            "ip": ev.get("ip"),
            "detail": ev.get("detail") or "",
            "samples": [d for d in [ev.get("detail")] if d],  # vài đường dẫn / chuỗi khác nhau trong nhóm
            "path": ev.get("path") or "",
            "ua": ev.get("ua") or "",
            "uid": ev.get("uid"),
            "count": 1,
        }
        open_[key] = grp
        groups.append(grp)
    for grp in groups:
        first = grp.pop("_first_ev")
        seed = f"{first.get('at')}|{grp['ip']}|{grp['kind']}|{first.get('path')}"
        grp["id"] = "s" + hashlib.sha1(seed.encode("utf-8")).hexdigest()[:12]
    return groups


def _signal_item(grp, acks, names):
    ack = _parse_iso(acks.get(grp["id"]))
    return {
        "id": grp["id"],
        "source": "signal",
        "at": _iso(grp["_at"]),
        "first_at": _iso(grp["_first"]),
        "count": grp["count"],
        "kind": grp["kind"],
        "nhom": "BAO_MAT",
        "hanh_dong": f"signal.{grp['kind'].lower()}",
        "action": f"{security.KIND_LABEL.get(grp['kind'], grp['kind'])}: {grp['detail']}",
        "samples": grp["samples"],
        "ua": grp["ua"],
        "user_id": grp["uid"],
        "who": names.get(grp["uid"]) if grp["uid"] else None,
        "meeting_id": None,
        "meeting_title": None,
        "method": None,
        "path": grp["path"] or None,
        "ip": grp["ip"],
        "target_ip": grp["ip"],
        "notable": True,
        # có dấu hiệu mới sau lúc bấm "đã xem" thì lại hiện là chưa xem
        "acked": bool(ack and ack >= grp["_at"]),
    }


_TARGET = re.compile(r"IP ([0-9A-Fa-f:.]{3,45})")
_TARGETED = ("security.ban_route", "security.unban_route", "security.auto_ban")


def _target_ip(row):
    """IP bị chặn / gỡ chặn trong dòng nhật ký (cột IP của dòng là máy của người bấm, không phải IP bị chặn)."""
    if row.hanh_dong not in _TARGETED:
        return None
    m = _TARGET.search(row.mo_ta or "")
    try:
        return str(ipaddress.ip_address(m.group(1))) if m else None
    except ValueError:
        return None


def _ip_states(ips, mine=None):
    mine = mine or security.client_ip()
    banned = {b.get("ip") for b in security.list_bans()}
    out = {}
    for raw in ips:
        try:
            ip = str(ipaddress.ip_address(str(raw).strip()))
        except ValueError:
            continue
        if ip == mine:
            out[ip] = "self"
        elif ip in banned:
            out[ip] = "banned"
        elif security.is_whitelisted(ip):
            out[ip] = "protected"
        else:
            out[ip] = "ok"
    return out


def _activity(uid, args):
    from app.models import db
    from app.models.AuditLog import AuditLog
    from app.models.Meeting import Meeting
    from app.models.User import User
    from app.services.accessLog import online_users
    from app.services.auditLog import NHOM, query_logs

    assert_admin(uid)
    try:
        limit = max(1, min(int(args.get("limit", 60)), 300))
    except ValueError:
        raise ValueError("limit phải là số.")
    only = args.get("only") or "all"
    if only not in ("all", "notable", "users", "attacks"):
        raise ValueError("Bộ lọc không hợp lệ.")
    q = (args.get("q") or "").strip()[:100]
    ip = _valid_ip(args["ip"]) if args.get("ip") else None
    before = _parse_iso(args["before"]) if args.get("before") else None
    if args.get("before") and before is None:
        raise ValueError("Mốc thời gian không hợp lệ.")
    acks = _acks()

    # nhật ký thao tác (CSDL)
    query = query_logs({"q": q} if q else {})
    if ip:
        query = query.filter(AuditLog.ip == ip)
    if before:
        query = query.filter(AuditLog.created_at < before.replace(tzinfo=None))
    if only == "users":
        query = query.filter(AuditLog.user_id.isnot(None))
    elif only == "notable":
        query = query.filter(_notable_filter(uid))
    elif only == "attacks":
        query = query.filter(AuditLog.nhom == "BAO_MAT")
    rows = query.limit(limit).all()
    notable_ids = set()
    if rows:
        notable_ids = {
            i for (i,) in db.session.query(AuditLog.id).filter(AuditLog.id.in_([r.id for r in rows]), _notable_filter(uid))
        }
    meeting_ids = {r.meeting_id for r in rows if r.meeting_id}
    titles = dict(db.session.query(Meeting.id, Meeting.tieu_de).filter(Meeting.id.in_(meeting_ids)).all()) if meeting_ids else {}

    # dấu hiệu tấn công (Redis)
    groups = []
    if only in ("all", "notable", "attacks"):
        needle = q.lower()
        for grp in _signal_groups():
            if ip and grp["ip"] != ip:
                continue
            if before and grp["_at"] >= before:
                continue
            if needle and not any(needle in (x or "").lower() for x in [grp["ip"], grp["ua"], *grp["samples"]]):
                continue
            groups.append(grp)
        groups = groups[:limit]
    uids = {g["uid"] for g in groups if g["uid"]}
    names = dict(db.session.query(User.id, User.ho_va_ten).filter(User.id.in_(uids)).all()) if uids else {}

    items = [
        {
            "id": f"a{r.id}",
            "source": "audit",
            "at": _iso(r.created_at),
            "first_at": None,
            "count": 1,
            "kind": None,
            "nhom": r.nhom,
            "hanh_dong": r.hanh_dong,
            "action": r.mo_ta,
            "samples": [],
            "ua": None,
            "user_id": r.user_id,
            "who": r.ten_nguoi,
            "meeting_id": r.meeting_id,
            "meeting_title": titles.get(r.meeting_id),
            "method": r.phuong_thuc,
            "path": r.duong_dan,
            "ip": r.ip,
            "target_ip": _target_ip(r),
            "notable": r.id in notable_ids,
            "acked": f"a{r.id}" in acks,
        }
        for r in rows
    ] + [_signal_item(g, acks, names) for g in groups]
    items.sort(key=lambda x: _parse_iso(x["at"]), reverse=True)
    more = len(items) > limit or len(rows) == limit or len(groups) == limit
    items = items[:limit]

    online = online_users()
    mine = security.client_ip()
    ips = {x for i in items for x in (i["ip"], i["target_ip"]) if x}
    ips |= {c["ip"] for u in online for c in u["ket_noi"] if c.get("ip")}
    return {
        "items": items,
        "next_before": items[-1]["at"] if items and more else None,
        "online": online,
        "ips": _ip_states(ips, mine),
        "your_ip": mine,
        "unacked": _unacked_count(uid, acks),
        "bans": len(security.list_bans()),
        "enabled": security.settings()["enabled"],
        "nhom": NHOM,
    }


def _unacked_ids(uid, acks):
    from app.models import db
    from app.models.AuditLog import AuditLog

    since = (datetime.now(timezone.utc) - timedelta(days=NOTABLE_DAYS)).replace(tzinfo=None)
    audit = [
        f"a{i}"
        for (i,) in db.session.query(AuditLog.id)
        .filter(_notable_filter(uid), AuditLog.created_at >= since)
        .order_by(AuditLog.id.desc())
        .limit(1000)
    ]
    out = [i for i in audit if i not in acks]
    for grp in _signal_groups():
        ack = _parse_iso(acks.get(grp["id"]))
        if not (ack and ack >= grp["_at"]):
            out.append(grp["id"])
    return out


def _unacked_count(uid, acks):
    return len(_unacked_ids(uid, acks))


def _ack(uid, body):
    assert_admin(uid)
    if body.get("all"):
        return {"acked": _save_acks(_unacked_ids(uid, _acks()))}
    ids = body.get("ids")
    if not isinstance(ids, list) or not ids or len(ids) > 500:
        raise ValueError("Danh sách dòng cần đánh dấu không hợp lệ.")
    ids = [str(i) for i in ids]
    if any(not _ACK_ID.match(i) for i in ids):
        raise ValueError("Mã dòng không hợp lệ.")
    return {"acked": _save_acks(ids)}


def _states(uid, args):
    assert_admin(uid)
    ips = [x for x in (args.get("ips") or "").split(",") if x.strip()][:200]
    mine = security.client_ip()
    return {"your_ip": mine, "states": _ip_states(ips, mine)}


@security_bp.route("/admin/security/activity", methods=["GET"])
@jwt_required()
def activity_route():
    """Nhật ký thao tác + dấu hiệu tấn công trộn theo thời gian, ai đang trực tuyến ở trang nào, trạng thái từng IP."""
    return _run(_activity, get_current_user_id(), request.args)


@security_bp.route("/admin/security/activity/ack", methods=["POST"])
@jwt_required()
def activity_ack_route():
    """Đánh dấu "đã xem" các dòng cần lưu ý ({ids: [...]} hoặc {all: true})."""
    return _run(_ack, get_current_user_id(), request.get_json(silent=True) or {})


@security_bp.route("/admin/security/ip-states", methods=["GET"])
@jwt_required()
def ip_states_route():
    """Trạng thái các IP (đang chặn / miễn chặn / của chính bạn) — cho nút Chặn ở Nhật ký hệ thống."""
    return _run(_states, get_current_user_id(), request.args)


# ---------------------------------------------------------------- Thông báo đẩy về máy quản trị viên


@security_bp.route("/admin/security/push", methods=["GET"])
@jwt_required()
def push_status_route():
    """Khoá công khai để trình duyệt đăng ký + các trình duyệt của chính quản trị viên này đã bật."""
    from app.services import securityPush

    return _run(securityPush.status, get_current_user_id())


@security_bp.route("/admin/security/push/subscriptions", methods=["POST"])
@jwt_required()
def push_subscribe_route():
    from app.services import securityPush

    return _run(
        securityPush.subscribe, get_current_user_id(), request.get_json(silent=True) or {},
        request.headers.get("User-Agent", ""), status=201,
    )


@security_bp.route("/admin/security/push/subscriptions", methods=["DELETE"])
@jwt_required()
def push_unsubscribe_route():
    """Tắt một trình duyệt: {endpoint} (máy đang dùng) hoặc {id} (từ danh sách)."""
    from app.services import securityPush

    return _run(securityPush.unsubscribe, get_current_user_id(), request.get_json(silent=True) or {})


@security_bp.route("/admin/security/push/test", methods=["POST"])
@jwt_required()
def push_test_route():
    from app.services import securityPush

    return _run(securityPush.send_test, get_current_user_id())


# ---------------------------------------------------------------- Cài đặt (lịch sao lưu — Quản trị → Sao lưu)


def _settings_payload():
    from app.services import opsFiles, opsSettings

    return {
        "values": opsSettings.get(),
        "defaults": opsSettings.defaults(),
        "overridden": opsSettings.overridden(),
        "fields": opsSettings.describe(),
        "updated": opsSettings.updated_info(),
        "gateway": opsFiles.gateway_status(),
        "backup": opsFiles.backup_status(),
        "your_ip": security.client_ip(),
    }


def _get_settings(uid):
    assert_admin(uid)
    return _settings_payload()


def _changed_labels(changed):
    from app.services import opsSettings

    return [opsSettings.FIELDS[k][5] for k in changed if k in opsSettings.FIELDS]


def _after_settings_change(before, after, changed):
    """Áp sang dịch vụ sao lưu (và gateway), cho nhật ký + thư báo biết đổi gì. Thư báo đổi cài đặt không tính vào
    giới hạn mỗi giờ (tắt tự sao lưu là việc phải biết ngay)."""
    from flask import g

    from app.services import opsFiles

    errors = opsFiles.sync_all(after)
    g.ops_changed_labels = _changed_labels(changed)
    g.alert_force = True
    data = _settings_payload()
    data["changed"] = changed
    data["apply_errors"] = errors
    return data


def _save_settings(uid, body):
    from app.services import opsSettings

    assert_admin(uid)
    values = body.get("values") if isinstance(body.get("values"), dict) else body
    if not isinstance(values, dict) or not values:
        raise ValueError("Không có cài đặt nào để lưu.")
    before, after, changed = opsSettings.save(uid, values)
    return _after_settings_change(before, after, changed)


def _reset_settings(uid, body):
    from app.services import opsSettings

    assert_admin(uid)
    names = body.get("names")
    if names is not None and (not isinstance(names, list) or any(n not in opsSettings.EDITABLE for n in names)):
        raise ValueError("Danh sách cài đặt cần đặt lại không hợp lệ.")
    before, after, changed = opsSettings.reset(uid, names)
    return _after_settings_change(before, after, changed)


@security_bp.route("/admin/security/settings", methods=["GET"])
@jwt_required()
def settings_route():
    return _run(_get_settings, get_current_user_id())


@security_bp.route("/admin/security/settings", methods=["PUT"])
@jwt_required()
def settings_update_route():
    return _run(_save_settings, get_current_user_id(), request.get_json(silent=True) or {})


@security_bp.route("/admin/security/settings/reset", methods=["POST"])
@jwt_required()
def settings_reset_route():
    return _run(_reset_settings, get_current_user_id(), request.get_json(silent=True) or {})
