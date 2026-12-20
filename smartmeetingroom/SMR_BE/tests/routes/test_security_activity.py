"""Quản trị → Bảo mật → Hoạt động: ai đang làm gì, ở đâu; tự chặn IP hiện trong Nhật ký hệ thống; chặn / gỡ chặn
ngay trên dòng (routes/security.py)."""

from datetime import datetime, timedelta, timezone

import pytest

from app.models import db
from app.models.AuditLog import AuditLog
from app.services import accessLog, security
from config import Config

ATTACKER = "45.67.89.10"
PROBER = "45.67.89.20"
ADMIN_IP = "45.67.89.1"
URL = "/api/v1/admin/security/activity"


def _as(ip):
    return {"X-Real-IP": ip}


@pytest.fixture()
def admins(make_user, monkeypatch):
    monkeypatch.setattr(Config, "ROOM_ADMIN_EMAILS", ["qt_mot@example.com", "qt_hai@example.com"])
    one, h1 = make_user(email="qt_mot@example.com", ho_va_ten="Quan Tri Mot")
    two, h2 = make_user(email="qt_hai@example.com", ho_va_ten="Quan Tri Hai")
    return {"one": one, "two": two, "h1": {**h1, **_as(ADMIN_IP)}, "h2": {**h2, **_as("45.67.89.2")}}


@pytest.fixture()
def no_presence():
    accessLog.reset_for_tests()
    yield
    accessLog.reset_for_tests()


def _trap(client, ip, path="/.env", headers=None):
    return client.get("/api/v1/security/trap", headers={**(headers or {}), **_as(ip), "X-Trap-Path": path})


def _ban_by_trap(client, ip=ATTACKER):
    for i in range(Config.SECURITY_TRAP_LIMIT):
        _trap(client, ip, f"/.env{i}")
    assert security.ban_info(ip) is not None


def _feed(client, headers, **params):
    r = client.get(URL, query_string=params, headers=headers)
    assert r.status_code == 200, r.get_json()
    return r.get_json()["data"]


def test_auto_ban_is_written_to_system_log(client, admins):
    _ban_by_trap(client)
    row = AuditLog.query.filter_by(hanh_dong="security.auto_ban").one()
    assert row.nhom == "BAO_MAT" and row.user_id is None and row.ip == ATTACKER
    assert row.mo_ta.startswith(f"Tự chặn IP {ATTACKER} trong ")
    logs = client.get("/api/v1/admin/audit-logs", query_string={"nhom": "BAO_MAT"}, headers=admins["h1"]).get_json()
    assert [i["hanh_dong"] for i in logs["data"]["items"]] == ["security.auto_ban"]

    # chặn tay / gỡ chặn: cũng ở nhóm Bảo mật, chỉ một dòng (API ghi), không thêm dòng "tự chặn"
    r = client.post("/api/v1/admin/security/bans", json={"ip": PROBER, "hours": 2}, headers=admins["h1"])
    assert r.status_code == 201
    client.delete(f"/api/v1/admin/security/bans/{PROBER}", headers=admins["h1"])
    rows = AuditLog.query.filter_by(nhom="BAO_MAT").order_by(AuditLog.id).all()
    assert [r.hanh_dong for r in rows] == ["security.auto_ban", "security.ban_route", "security.unban_route"]


def test_auto_ban_log_does_not_commit_half_done_request(app):
    """Dòng tự chặn ghi bằng kết nối riêng — không commit giúp dữ liệu dở dang của yêu cầu đang chạy."""
    from app.services import auditLog

    with app.test_request_context("/api/v1/x", headers=_as(ATTACKER)):
        db.session.add(AuditLog(nhom="QUAN_TRI", hanh_dong="dang.do", mo_ta="chưa commit"))
        assert auditLog.write_system("BAO_MAT", auditLog.AUTO_BAN, "Tự chặn IP thử", ip=ATTACKER)
        db.session.rollback()
    assert AuditLog.query.filter_by(hanh_dong="dang.do").count() == 0
    assert AuditLog.query.filter_by(hanh_dong="security.auto_ban").count() == 1


def test_activity_feed_mixes_actions_attacks_and_online(client, admins, no_presence):
    db.session.add(AuditLog(user_id=admins["two"]["id"], ten_nguoi="Quan Tri Hai", nhom="CUOC_HOP",
                            hanh_dong="meeting.create", mo_ta="Tạo cuộc họp", ip="45.67.89.2",
                            created_at=datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=5)))
    db.session.commit()
    _ban_by_trap(client)
    accessLog._presence["sid-1"] = {
        "user_id": admins["two"]["id"], "session_id": 1, "ua": "", "ip": "45.67.89.2",
        "tu_luc": datetime.now(timezone.utc), "trang": "/admin/users", "hien": True,
        "hoat_dong": datetime.now(timezone.utc), "client": "web", "thiet_bi": "Máy tính", "trinh_duyet": "Edge",
        "he_dieu_hanh": "Windows",
    }

    data = _feed(client, admins["h1"])
    items = data["items"]
    signal = next(i for i in items if i["source"] == "signal")
    assert signal["ip"] == ATTACKER and signal["kind"] == "TRAP"
    assert signal["count"] == Config.SECURITY_TRAP_LIMIT  # gộp thành một dòng
    assert signal["who"] is None and signal["notable"] and not signal["acked"]
    assert signal["samples"] == ["/.env2", "/.env1", "/.env0"]
    auto = next(i for i in items if i["hanh_dong"] == "security.auto_ban")
    assert auto["notable"] and auto["who"] is None
    meeting = next(i for i in items if i["hanh_dong"] == "meeting.create")
    assert meeting["who"] == "Quan Tri Hai" and not meeting["notable"]
    assert [i["at"] for i in items] == sorted((i["at"] for i in items), reverse=True)

    assert data["ips"][ATTACKER] == "banned"
    assert data["ips"]["45.67.89.2"] == "ok"
    assert data["your_ip"] == ADMIN_IP
    assert data["unacked"] == 2
    assert data["bans"] == 1
    assert data["online"][0]["ket_noi"][0]["trang"] == "/admin/users"

    # bộ lọc
    assert {i["source"] for i in _feed(client, admins["h1"], only="users")["items"]} == {"audit"}
    assert all(i["user_id"] for i in _feed(client, admins["h1"], only="users")["items"])
    attacks = _feed(client, admins["h1"], only="attacks")["items"]
    assert {i["hanh_dong"] for i in attacks} == {"security.auto_ban", "signal.trap"}
    assert {i["id"] for i in _feed(client, admins["h1"], only="notable")["items"]} == {signal["id"], auto["id"]}
    assert {i["ip"] for i in _feed(client, admins["h1"], ip=ATTACKER)["items"]} == {ATTACKER}
    assert [i["hanh_dong"] for i in _feed(client, admins["h1"], q="cuộc họp")["items"]] == ["meeting.create"]
    assert _feed(client, admins["h1"], q=".env1")["items"][0]["id"] == signal["id"]

    # trang sau
    first = _feed(client, admins["h1"], limit=1)
    assert len(first["items"]) == 1 and first["next_before"]
    rest = _feed(client, admins["h1"], before=first["next_before"])
    assert first["items"][0]["id"] not in {i["id"] for i in rest["items"]}

    for bad in ({"only": "x"}, {"ip": "khong-phai-ip"}, {"before": "hôm qua"}, {"limit": "nhiều"}):
        assert client.get(URL, query_string=bad, headers=admins["h1"]).status_code == 400, bad


def test_own_sensitive_actions_are_not_flagged_for_yourself(client, admins):
    client.post("/api/v1/admin/security/bans", json={"ip": PROBER}, headers=admins["h1"])
    mine = _feed(client, admins["h1"])["items"][0]
    assert mine["hanh_dong"] == "security.ban_route" and not mine["notable"]
    assert mine["ip"] == ADMIN_IP and mine["target_ip"] == PROBER
    other = _feed(client, admins["h2"])["items"][0]
    assert other["id"] == mine["id"] and other["notable"]
    assert _feed(client, admins["h1"])["ips"][PROBER] == "banned"


def test_ack_marks_rows_seen_until_new_signals(client, admins):
    _trap(client, PROBER)
    data = _feed(client, admins["h1"])
    sid = data["items"][0]["id"]
    assert data["unacked"] == 1

    r = client.post(f"{URL}/ack", json={"ids": [sid]}, headers=admins["h1"])
    assert r.status_code == 200
    data = _feed(client, admins["h1"])
    assert data["items"][0]["acked"] and data["unacked"] == 0

    _trap(client, PROBER, "/wp-admin")  # dấu hiệu mới cùng nhóm → lại là chưa xem, vẫn một dòng
    data = _feed(client, admins["h1"])
    assert data["items"][0]["id"] == sid and data["items"][0]["count"] == 2
    assert not data["items"][0]["acked"] and data["unacked"] == 1

    _ban_by_trap(client)
    assert _feed(client, admins["h1"])["unacked"] == 3
    r = client.post(f"{URL}/ack", json={"all": True}, headers=admins["h1"])
    assert r.get_json()["data"]["acked"] == 3
    assert _feed(client, admins["h1"])["unacked"] == 0

    for body in ({}, {"ids": []}, {"ids": ["x1"]}, {"ids": ["a1; DROP"]}, {"ids": ["a1"] * 501}):
        assert client.post(f"{URL}/ack", json=body, headers=admins["h1"]).status_code == 400, body


def test_signal_from_logged_in_user_shows_name(client, make_user, admins):
    _, headers = make_user(email="to_mo@example.com", ho_va_ten="Nguoi To Mo")
    r = client.get("/api/v1/backup.sql", headers={**headers, **_as(PROBER)})
    assert r.status_code == 404
    item = _feed(client, admins["h1"])["items"][0]
    assert item["source"] == "signal" and item["who"] == "Nguoi To Mo"


def test_ip_states(client, admins):
    _ban_by_trap(client)
    r = client.get("/api/v1/admin/security/ip-states",
                   query_string={"ips": f"{ATTACKER},{ADMIN_IP},127.0.0.1,{PROBER},rác"}, headers=admins["h1"])
    data = r.get_json()["data"]
    assert data["your_ip"] == ADMIN_IP
    assert data["states"] == {ATTACKER: "banned", ADMIN_IP: "self", "127.0.0.1": "protected", PROBER: "ok"}


def test_activity_requires_admin(client, make_user, admins):
    _, headers = make_user(email="nv@example.com")
    assert client.get(URL, headers=headers).status_code == 403
    assert client.post(f"{URL}/ack", json={"all": True}, headers=headers).status_code == 403
    assert client.get("/api/v1/admin/security/ip-states?ips=1.2.3.4", headers=headers).status_code == 403
