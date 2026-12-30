"""Thông báo đẩy bảo mật về máy quản trị viên (services/securityPush.py, routes/security.py): chỉ quản trị viên bật và
nhận được, tự chặn IP thì báo, nhiều IP dồn dập thì gom lại, có giới hạn mỗi giờ; IP tái phạm bị chặn lâu hơn."""

import base64
import os
from datetime import datetime, timedelta

import pytest

from app.helpers import WebPushHelper
from app.models import db
from app.models.WebPushSubscription import WebPushSubscription
from app.services import security, securityPush
from config import Config

URL = "/api/v1/admin/security/push"
EDGE_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0"


def _as(ip):
    return {"X-Real-IP": ip}


def _sub(n=1, host="fcm.googleapis.com"):
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    key = ec.generate_private_key(ec.SECP256R1())
    raw = key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return {
        "endpoint": f"https://{host}/fcm/send/thiet-bi-{n}",
        "keys": {
            "p256dh": base64.urlsafe_b64encode(raw).rstrip(b"=").decode(),
            "auth": base64.urlsafe_b64encode(os.urandom(16)).rstrip(b"=").decode(),
        },
    }


@pytest.fixture()
def people(make_user, monkeypatch):
    monkeypatch.setattr(Config, "ROOM_ADMIN_EMAILS", ["qt_mot@example.com", "qt_hai@example.com"])
    one, h1 = make_user(email="qt_mot@example.com", ho_va_ten="Quan Tri Mot")
    two, h2 = make_user(email="qt_hai@example.com", ho_va_ten="Quan Tri Hai")
    plain, h3 = make_user(email="nguoi_thuong@example.com", ho_va_ten="Nguoi Thuong")
    return {
        "one": one, "two": two, "plain": plain,
        "h1": {**h1, **_as("45.67.89.1"), "User-Agent": EDGE_UA},
        "h2": {**h2, **_as("45.67.89.2")},
        "h3": {**h3, **_as("45.67.89.3")},
    }


@pytest.fixture()
def sent(monkeypatch):
    """Thay việc gửi thật tới dịch vụ đẩy; chạy nền thành chạy ngay; đợt gom không phải chờ."""
    calls = []

    def fake_send(endpoint, p256dh, auth, payload, key, subject, **kw):
        calls.append({"endpoint": endpoint, **payload})
        return "gone" if "het-han" in endpoint else "ok"

    monkeypatch.setattr(WebPushHelper, "send", fake_send)
    monkeypatch.setattr(securityPush, "_background", lambda fn, *a: fn(*a))
    monkeypatch.setattr(securityPush, "_spawn", lambda app: securityPush._flush_loop(app, lambda s: None))
    return calls


def _trap(client, ip, path="/.env"):
    return client.get("/api/v1/security/trap", headers={**_as(ip), "X-Trap-Path": path})


def test_only_admins_can_turn_on_push(client, people, sent):
    r = client.post(f"{URL}/subscriptions", json={"subscription": _sub()}, headers=people["h3"])
    assert r.status_code == 403
    assert client.get(URL, headers=people["h3"]).status_code == 403

    r = client.post(f"{URL}/subscriptions", json={"subscription": _sub()}, headers=people["h1"])
    assert r.status_code == 201, r.get_json()
    data = client.get(URL, headers=people["h1"]).get_json()["data"]
    assert data["public_key"] and len(WebPushHelper.b64u_decode(data["public_key"])) == 65
    assert [d["ten_thiet_bi"] for d in data["devices"]] == ["Edge · Windows"]
    # quản trị viên khác không thấy trình duyệt của người này
    assert client.get(URL, headers=people["h2"]).get_json()["data"]["devices"] == []


def test_rejects_endpoints_outside_browser_push_services(client, people):
    for endpoint in ("https://evil.example.com/x", "http://fcm.googleapis.com/x", "https://169.254.169.254/latest"):
        sub = {**_sub(), "endpoint": endpoint}
        r = client.post(f"{URL}/subscriptions", json={"subscription": sub}, headers=people["h1"])
        assert r.status_code == 400
    bad_keys = {**_sub(), "keys": {"p256dh": "abc", "auth": "x"}}
    assert client.post(f"{URL}/subscriptions", json=bad_keys, headers=people["h1"]).status_code == 400


def test_auto_ban_pushes_to_admins_only(client, people, sent):
    client.post(f"{URL}/subscriptions", json={"subscription": _sub(1)}, headers=people["h1"])
    # trình duyệt của người thường (lọt vào CSDL bằng cách nào đó, hoặc từng là quản trị viên) không được nhận
    db.session.add(WebPushSubscription(
        user_id=people["plain"]["id"], endpoint="https://fcm.googleapis.com/fcm/send/nguoi-thuong",
        endpoint_hash="x" * 64, p256dh=_sub()["keys"]["p256dh"], auth=_sub()["keys"]["auth"],
    ))
    db.session.commit()
    sent.clear()

    for p in ("/.env", "/.env.production", "/.git/config"):
        _trap(client, "45.67.89.10", p)
    assert security.ban_info("45.67.89.10")
    assert [c["endpoint"] for c in sent] == ["https://fcm.googleapis.com/fcm/send/thiet-bi-1"]
    assert "45.67.89.10" in sent[0]["title"]
    assert sent[0]["url"] == "/admin/security"


def test_many_bans_are_batched_into_one_push(client, people, sent, monkeypatch):
    client.post(f"{URL}/subscriptions", json={"subscription": _sub(1)}, headers=people["h1"])
    sent.clear()
    spawned = []
    monkeypatch.setattr(securityPush, "_spawn", lambda app: spawned.append(app))  # đợt đầu còn đang chờ gửi
    for i in range(5):
        security.ban(f"45.67.90.{i + 1}", "Chạm đường dẫn bẫy: 3 lần — /.env")
    assert len(spawned) == 1  # chỉ một người gửi
    securityPush._flush_loop(spawned[0], lambda s: None)
    assert len(sent) == 1
    assert "5 IP" in sent[0]["title"]
    assert "Chạm đường dẫn bẫy" in sent[0]["body"]
    # gửi xong thì nhả khoá: lần chặn sau lại báo ngay
    security.ban("45.67.91.1", "Chuỗi tấn công: 2 lần — ../")
    assert len(spawned) == 2


def test_hourly_cap_sends_one_pause_notice(client, people, sent, monkeypatch):
    monkeypatch.setattr(Config, "SECURITY_PUSH_MAX_PER_HOUR", 2)
    client.post(f"{URL}/subscriptions", json={"subscription": _sub(1)}, headers=people["h1"])
    sent.clear()
    for i in range(5):
        security.ban(f"45.67.92.{i + 1}", "Chạm đường dẫn bẫy: 3 lần — /.env")
    titles = [c["title"] for c in sent]
    assert len(titles) == 3
    assert "dồn dập" in titles[2]


def test_gone_devices_are_removed(client, people, sent):
    client.post(f"{URL}/subscriptions", json={"subscription": _sub(1)}, headers=people["h1"])
    gone = {**_sub(2), "endpoint": "https://fcm.googleapis.com/fcm/send/het-han"}
    client.post(f"{URL}/subscriptions", json={"subscription": gone}, headers=people["h1"])
    r = client.post(f"{URL}/test", headers=people["h1"])
    assert r.status_code == 200
    assert r.get_json()["data"] == {"devices": 2, "ok": 1, "gone": 1, "error": 0}
    assert len(client.get(URL, headers=people["h1"]).get_json()["data"]["devices"]) == 1


def test_test_push_without_devices_says_so(client, people, sent):
    r = client.post(f"{URL}/test", headers=people["h1"])
    assert r.status_code == 400


def test_turn_off_this_browser(client, people, sent):
    sub = _sub(1)
    client.post(f"{URL}/subscriptions", json={"subscription": sub}, headers=people["h1"])
    r = client.delete(f"{URL}/subscriptions", json={"endpoint": sub["endpoint"]}, headers=people["h2"])
    assert r.get_json()["data"]["removed"] == 0  # không tắt được trình duyệt của người khác
    r = client.delete(f"{URL}/subscriptions", json={"endpoint": sub["endpoint"]}, headers=people["h1"])
    assert r.get_json()["data"]["removed"] == 1


def test_lost_admin_rights_stop_pushes(client, people, sent, monkeypatch):
    client.post(f"{URL}/subscriptions", json={"subscription": _sub(1)}, headers=people["h1"])
    sent.clear()
    monkeypatch.setattr(Config, "ROOM_ADMIN_EMAILS", ["qt_hai@example.com"])
    security.ban("45.67.93.1", "Chạm đường dẫn bẫy: 3 lần — /.env")
    assert sent == []


def test_sensitive_action_pushes_other_admins_not_the_actor(client, people, sent):
    client.post(f"{URL}/subscriptions", json={"subscription": _sub(1)}, headers=people["h1"])
    client.post(f"{URL}/subscriptions", json={"subscription": _sub(2)}, headers=people["h2"])
    sent.clear()
    r = client.post("/api/v1/admin/security/bans", json={"ip": "45.67.94.1", "hours": 1}, headers=people["h1"])
    assert r.status_code == 201
    assert [c["endpoint"] for c in sent] == ["https://fcm.googleapis.com/fcm/send/thiet-bi-2"]
    assert "Quan Tri Mot" in sent[0]["body"]


def test_repeat_offender_is_banned_longer(app):
    ip = "45.67.95.1"
    first = security.ban(ip, "Chạm đường dẫn bẫy: 3 lần — /.env")
    store_key = f"ban:{ip}"
    security.store().delete(store_key)  # như lệnh chặn đã hết hạn
    second = security.ban(ip, "Chạm đường dẫn bẫy: 3 lần — /.env")
    def span(b):  # làm tròn theo ngày (giờ chặn và giờ hết hạn lấy cách nhau vài micro giây)
        return timedelta(days=round((datetime.fromisoformat(b["until"]) - datetime.fromisoformat(b["at"])).total_seconds() / 86400))
    assert span(first) == timedelta(days=7)
    assert span(second) == timedelta(days=28)
    assert "lần thứ 2" in second["reason"]
    security.store().delete(store_key)
    assert span(security.ban(ip, "x")) == timedelta(days=90)
    # quản trị viên gỡ chặn = chặn nhầm → tính lại từ đầu
    security.unban(ip)
    assert span(security.ban(ip, "x")) == timedelta(days=7)
