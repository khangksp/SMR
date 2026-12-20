"""Trang Quản trị."""

from app.models import db
from app.models.DonVi import DonVi
from app.models.Meeting import Meeting
from config import Config


def _admins(monkeypatch, make_user):
    root, root_h = make_user("goc_qt@example.com", "Quản Trị Gốc")
    other, other_h = make_user("nv_qt@example.com", "Nhân Viên")
    monkeypatch.setattr(Config, "ROOM_ADMIN_EMAILS", ["goc_qt@example.com"])
    return (root, root_h), (other, other_h)


def test_only_admin_can_use_admin_api(client, make_user, monkeypatch):
    (root, root_h), (other, other_h) = _admins(monkeypatch, make_user)
    assert client.get("/api/v1/admin/admins", headers=other_h).status_code == 403
    assert client.put(f"/api/v1/admin/admins/{other['id']}", headers=other_h).status_code == 403
    assert client.get("/api/v1/auth/me", headers=other_h).get_json()["data"]["is_admin"] is False
    assert client.get("/api/v1/auth/me", headers=root_h).get_json()["data"]["is_admin"] is True


def test_grant_and_remove_admin(client, make_user, monkeypatch):
    (root, root_h), (other, other_h) = _admins(monkeypatch, make_user)

    assert client.put(f"/api/v1/admin/admins/{other['id']}", headers=root_h).status_code == 200
    me = client.get("/api/v1/auth/me", headers=other_h).get_json()["data"]
    assert me["is_admin"] is True and me["can_manage_rooms"] is True
    rows = {r["id"]: r for r in client.get("/api/v1/admin/admins", headers=root_h).get_json()["data"]}
    assert rows[root["id"]]["from_config"] is True
    assert rows[other["id"]]["from_config"] is False

    # Quản trị viên mới làm được việc của quản trị: tạo phòng
    resp = client.post("/api/v1/rooms", json={"ten_phong": "Phòng QT", "suc_chua": 5, "vi_tri": "T1"}, headers=other_h)
    assert resp.status_code in (200, 201), resp.get_json()

    # Không gỡ được người khai báo trong cấu hình, và không tự gỡ chính mình
    assert client.delete(f"/api/v1/admin/admins/{root['id']}", headers=other_h).status_code >= 400
    assert client.delete(f"/api/v1/admin/admins/{other['id']}", headers=other_h).status_code >= 400

    assert client.delete(f"/api/v1/admin/admins/{other['id']}", headers=root_h).status_code == 200
    assert client.get("/api/v1/admin/admins", headers=other_h).status_code == 403
    resp = client.post("/api/v1/rooms", json={"ten_phong": "Phòng QT 2", "suc_chua": 5, "vi_tri": "T1"}, headers=other_h)
    assert resp.status_code == 403


def test_guest_cannot_become_admin_or_unit_head(client, make_user, monkeypatch):
    (_, root_h), _ = _admins(monkeypatch, make_user)
    guest, _ = make_user("khach_qt@gmail.test", "Khách", is_guest=True)
    don_vi = DonVi(ten_don_vi="Đơn vị khách")
    db.session.add(don_vi)
    db.session.commit()
    assert client.put(f"/api/v1/admin/admins/{guest['id']}", headers=root_h).status_code == 403
    resp = client.put(f"/api/v1/admin/don-vi/{don_vi.id}/head", json={"user_id": guest["id"]}, headers=root_h)
    assert resp.status_code == 403


def test_set_and_clear_unit_head(client, make_user, monkeypatch):
    (_, root_h), (other, other_h) = _admins(monkeypatch, make_user)
    don_vi = DonVi(ten_don_vi="Phòng Đào tạo")
    db.session.add(don_vi)
    db.session.commit()
    url = f"/api/v1/admin/don-vi/{don_vi.id}/head"

    assert client.put(url, json={"user_id": other["id"]}, headers=other_h).status_code == 403
    resp = client.put(url, json={"user_id": other["id"]}, headers=root_h)
    assert resp.status_code == 200
    assert resp.get_json()["data"]["truong_don_vi"]["id"] == other["id"]
    assert client.put(url, json={"user_id": None}, headers=root_h).get_json()["data"]["truong_don_vi"] is None
    assert client.put("/api/v1/admin/don-vi/999999/head", json={}, headers=root_h).status_code >= 400
