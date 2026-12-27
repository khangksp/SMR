"""Siết bảo mật sau khi phát hiện: khoá JWT mặc định "change-me" cho phép TỰ KÝ token của bất kỳ người
dùng nào; IP camera lộ ra cho mọi người đăng nhập."""

import time
import uuid

import jwt
import pytest

from app import create_app
from app.models import db
from app.models.Room import Room
from config import Config


def test_server_refuses_to_start_with_default_or_short_secret(monkeypatch):
    for name in ("SECRET_KEY", "JWT_SECRET_KEY"):
        for bad in ("change-me", "", "ngan-qua"):
            monkeypatch.setattr(Config, name, bad)
            with pytest.raises(RuntimeError):
                create_app()
        monkeypatch.undo()


def test_token_signed_with_the_old_default_key_is_rejected(client, make_user):
    victim, _ = make_user("nan_nhan@example.com", "Nạn Nhân")
    now = int(time.time())
    forged = jwt.encode(
        {"sub": str(victim["id"]), "type": "access", "fresh": False, "jti": str(uuid.uuid4()), "iat": now, "nbf": now, "exp": now + 3600},
        "change-me",
        algorithm="HS256",
    )
    resp = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {forged}"})
    assert resp.status_code in (401, 422)


def _room_with_camera(client, manager_headers):
    resp = client.post(
        "/api/v1/rooms",
        json={"ten_phong": "Phòng có camera", "suc_chua": 10, "vi_tri": "Tầng 1"},
        headers=manager_headers,
    )
    room = resp.get_json()["data"]
    r = db.session.get(Room, room["id"])
    r.camera_url = "rtsp://10.9.9.9:554/cam"
    db.session.commit()
    return room["id"]


def test_camera_ip_hidden_from_non_managers(client, make_user):
    _, manager_h = make_user("quanly@example.com", "Quản Lý")
    _, guest_h = make_user("khach@gmail.com", "Khách", is_guest=True)
    room_id = _room_with_camera(client, manager_h)

    def listed(headers):
        rooms = client.get("/api/v1/rooms", headers=headers).get_json()["data"]
        return next(r for r in rooms if r["id"] == room_id)

    seen = listed(guest_h)
    assert seen["has_camera"] is True
    assert "camera_url" not in seen
    assert "10.9.9.9" not in str(seen)

    mine = listed(manager_h)
    assert mine["camera_url"] == "rtsp://10.9.9.9:554/cam"


def test_meeting_payload_does_not_expose_camera_address(client, make_user):
    _, manager_h = make_user("quanly2@example.com", "Quản Lý 2")
    chair, _ = make_user("chutri_sec@example.com", "Chủ Trì")
    room_id = _room_with_camera(client, manager_h)
    resp = client.post(
        "/api/v1/meetings",
        json={"tieu_de": "Họp", "thoi_gian_bat_dau": "2026-08-20T09:00:00", "chu_tri_user_id": chair["id"], "room_id": room_id},
        headers=manager_h,
    )
    room = resp.get_json()["data"]["room"]
    assert room["has_camera"] is True and "camera_url" not in room


def test_camera_url_must_point_to_a_declared_camera(app, monkeypatch):
    from tests.helpers import create_user
    from app.services.room import create_room

    admin = create_user("admin_host@example.com")
    base = {"ten_phong": "P", "suc_chua": 5, "vi_tri": "T1"}
    monkeypatch.setattr(Config, "CAMERA_CREDENTIALS", "10.0.0.9=FIRA:x")
    monkeypatch.setattr(Config, "CAMERA_ALLOWED_HOSTS", [])
    # địa chỉ tuỳ ý (SSRF: metadata đám mây, dịch vụ nội bộ...) bị từ chối
    for evil in ("http://169.254.169.254/latest/meta-data", "rtsp://10.0.0.77/live", "http://localhost:5000/x"):
        with pytest.raises(ValueError):
            create_room({**base, "camera_url": evil}, admin.id)
    assert create_room({**base, "camera_url": "rtsp://10.0.0.9:554/cam"}, admin.id).camera_url


def test_only_room_admins_manage_rooms_and_see_camera_address(client, make_user, monkeypatch):
    _, admin_h = make_user("quantri@student.bdu.edu.vn", "Quản Trị")
    _, other_h = make_user("sinhvien@student.bdu.edu.vn", "Sinh Viên")  # tài khoản trường nhưng không phải quản trị
    monkeypatch.setattr(Config, "ROOM_ADMIN_EMAILS", ["quantri@student.bdu.edu.vn"])
    room_id = _room_with_camera(client, admin_h)

    rooms = {r["id"]: r for r in client.get("/api/v1/rooms", headers=other_h).get_json()["data"]}
    assert "camera_url" not in rooms[room_id]
    assert client.put(f"/api/v1/rooms/{room_id}", json={"ten_phong": "Hack", "suc_chua": 1, "vi_tri": "x"}, headers=other_h).status_code == 403
    assert client.delete(f"/api/v1/rooms/{room_id}", headers=other_h).status_code == 403
    assert client.get(f"/api/v1/rooms/{room_id}/camera/calib-snapshot", headers=other_h).status_code in (400, 403)

    mine = {r["id"]: r for r in client.get("/api/v1/rooms", headers=admin_h).get_json()["data"]}
    assert mine[room_id]["camera_url"]


def test_user_directory_is_closed_to_guests_and_hides_private_fields(client, make_user):
    internal, internal_h = make_user("nhanvien@student.bdu.edu.vn", "Nhân Viên")
    _, guest_h = make_user("la@gmail.com", "Người Lạ", is_guest=True)

    # khách (ai có Gmail cũng thành khách) không tra được danh bạ, không tự tạo tài khoản cho người khác
    assert client.get("/api/v1/users", headers=guest_h).status_code == 403
    assert client.get("/api/v1/users?search=nhan", headers=guest_h).status_code == 403
    assert client.post("/api/v1/users/invite", json={"email": "x@student.bdu.edu.vn"}, headers=guest_h).status_code == 403

    resp = client.get("/api/v1/users?search=nhan", headers=internal_h)
    assert resp.status_code == 200
    found = resp.get_json()["data"]
    assert any(u["id"] == internal["id"] for u in found)
    assert all(not ({"so_dien_thoai", "created_at", "is_active"} & set(u)) for u in found)


def test_personal_notes_of_a_meeting_you_are_not_in_are_refused(client, make_user):
    _, owner_h = make_user("chu@example.com", "Chủ")
    chair, _ = make_user("chutri_notes@example.com", "Chủ Trì")
    _, outsider_h = make_user("ngoai@student.bdu.edu.vn", "Người Ngoài")
    meeting_id = client.post(
        "/api/v1/meetings",
        json={"tieu_de": "Họp kín", "thoi_gian_bat_dau": "2026-08-20T09:00:00", "chu_tri_user_id": chair["id"]},
        headers=owner_h,
    ).get_json()["data"]["id"]
    assert client.get(f"/api/v1/meetings/{meeting_id}/notes", headers=owner_h).status_code == 200
    assert client.get(f"/api/v1/meetings/{meeting_id}/notes", headers=outsider_h).status_code == 403


# ---------------------------------------------------------------- mời email / danh bạ
def test_invite_rejects_fake_and_reserved_emails(client, make_user):
    _, h = make_user("moi@student.bdu.edu.vn", "Người Mời")
    for bad in ("pentest@example.com", "a@foo.test", "a@x.invalid", "a@localhost", "khong-co-a-cong", "a b@gmail.com", "a@@gmail.com"):
        resp = client.post("/api/v1/users/invite", json={"email": bad}, headers=h)
        assert resp.status_code == 400, bad
    from app.models.User import User

    assert User.query.filter_by(email="pentest@example.com").first() is None


def test_invite_checks_that_the_domain_can_receive_mail(client, make_user, monkeypatch):
    import dns.resolver

    _, h = make_user("moi2@student.bdu.edu.vn", "Người Mời 2")
    monkeypatch.setattr(Config, "EMAIL_DNS_CHECK", True)

    def no_domain(domain, rtype, **kw):
        raise dns.resolver.NXDOMAIN()

    monkeypatch.setattr(dns.resolver, "resolve", no_domain)
    resp = client.post("/api/v1/users/invite", json={"email": "a@khong-ton-tai-xyz.vn"}, headers=h)
    assert resp.status_code == 400 and "không tồn tại" in resp.get_json()["message"]

    class _Mx:
        exchange = "mail.gmail.com."

    monkeypatch.setattr(dns.resolver, "resolve", lambda *a, **kw: [_Mx()])
    assert client.post("/api/v1/users/invite", json={"email": "that@gmail.com"}, headers=h).status_code == 200


def test_invite_is_rate_limited(client, make_user, monkeypatch):
    monkeypatch.setattr(Config, "INVITE_LIMIT_PER_HOUR", 3)
    _, h = make_user("spam@student.bdu.edu.vn", "Spam")
    codes = [client.post("/api/v1/users/invite", json={"email": f"nguoi{i}@gmail.com"}, headers=h).status_code for i in range(5)]
    assert codes == [200, 200, 200, 429, 429]


def test_user_search_needs_a_keyword_and_is_throttled(client, make_user):
    _, h = make_user("tim@student.bdu.edu.vn", "Người Tìm")
    for i in range(3):
        make_user(f"abc{i}@student.bdu.edu.vn", f"Abc {i}")
    # người điều hành mở ô chọn người là thấy danh sách (tối đa 20 dòng), gõ thì lọc
    assert 0 < len(client.get("/api/v1/users", headers=h).get_json()["data"]) <= 20
    assert len(client.get("/api/v1/users?search=abc", headers=h).get_json()["data"]) == 3
    # cào liên tục thì bị chặn
    codes = {client.get("/api/v1/users?search=abc", headers=h).status_code for _ in range(70)}
    assert 429 in codes


def test_guest_gets_minimal_rooms_and_units(client, make_user):
    _, admin_h = make_user("quanly3@student.bdu.edu.vn", "Quản Lý 3")
    _, guest_h = make_user("khach3@gmail.com", "Khách 3", is_guest=True)
    client.post("/api/v1/rooms", json={"ten_phong": "P", "suc_chua": 5, "vi_tri": "T1", "ghi_chu": "bí mật"}, headers=admin_h)
    room = client.get("/api/v1/rooms", headers=guest_h).get_json()["data"][0]
    assert not ({"seat_layout", "ghi_chu", "camera_calib", "camera_url", "display_token"} & set(room))
    for unit in client.get("/api/v1/don-vi", headers=guest_h).get_json()["data"]:
        assert set(unit) == {"id", "ten_don_vi"}


def _meeting_payload(chair_id, **extra):
    return {"tieu_de": "Họp", "thoi_gian_bat_dau": "2026-08-20T09:00:00", "chu_tri_user_id": chair_id, **extra}


def test_meeting_creation_is_rate_limited_and_capped(client, make_user, monkeypatch):
    _, h = make_user("spam_create@student.bdu.edu.vn", "Spam")
    chair, _ = make_user("ct_spam@student.bdu.edu.vn", "Chủ Trì")
    monkeypatch.setattr(Config, "MEETING_CREATE_LIMIT_PER_HOUR", 3)
    codes = [
        client.post("/api/v1/meetings", json=_meeting_payload(chair["id"], thoi_gian_bat_dau=f"2026-08-{10 + i}T09:00:00"), headers=h).status_code
        for i in range(5)
    ]
    assert codes == [201, 201, 201, 429, 429]


def test_meeting_limits_on_duration_distance_size_and_active_count(client, make_user, monkeypatch):
    _, h = make_user("lim_create@student.bdu.edu.vn", "Giới Hạn")
    chair, _ = make_user("ct_lim@student.bdu.edu.vn", "Chủ Trì")
    post = lambda **kw: client.post("/api/v1/meetings", json=_meeting_payload(chair["id"], **kw), headers=h)

    assert post(thoi_gian_ket_thuc="2026-08-21T09:00:00").status_code == 400  # dài 24 giờ
    assert post(thoi_gian_bat_dau="2099-01-01T09:00:00").status_code == 400  # đặt trước quá xa
    assert post(tieu_de="x" * 201).status_code == 400
    assert post(thanh_vien_user_ids=list(range(1000, 1200))).status_code == 400  # mời hàng trăm người

    monkeypatch.setattr(Config, "MAX_ACTIVE_MEETINGS_PER_USER", 2)
    assert post(thoi_gian_bat_dau="2026-08-11T09:00:00").status_code == 201
    assert post(thoi_gian_bat_dau="2026-08-12T09:00:00").status_code == 201
    third = post(thoi_gian_bat_dau="2026-08-13T09:00:00")
    assert third.status_code == 400 and "chưa kết thúc" in third.get_json()["message"]


def test_room_admin_can_cancel_anyones_meeting(client, make_user, monkeypatch):
    _, admin_h = make_user("qt_cancel@student.bdu.edu.vn", "Quản Trị")
    creator, creator_h = make_user("tao_cancel@student.bdu.edu.vn", "Người Tạo")
    other, other_h = make_user("khac_cancel@student.bdu.edu.vn", "Người Khác")
    chair, _ = make_user("ct_cancel@student.bdu.edu.vn", "Chủ Trì")
    mid = client.post("/api/v1/meetings", json=_meeting_payload(chair["id"]), headers=creator_h).get_json()["data"]["id"]
    monkeypatch.setattr(Config, "ROOM_ADMIN_EMAILS", ["qt_cancel@student.bdu.edu.vn"])

    assert client.delete(f"/api/v1/meetings/{mid}", headers=other_h).status_code in (400, 403)  # người ngoài không huỷ được
    assert client.delete(f"/api/v1/meetings/{mid}", headers=admin_h).status_code == 200  # quản trị gỡ được


# ---------------------------------------------------------------- rò rỉ thông tin & lỗi
def test_members_do_not_see_each_others_phone_numbers(client, make_user):
    from app.models.User import User

    owner, owner_h = make_user("chu_sdt@student.bdu.edu.vn", "Chủ")
    chair, chair_h = make_user("ct_sdt@student.bdu.edu.vn", "Chủ Trì")
    db.session.get(User, chair["id"]).so_dien_thoai = "0900000001"
    db.session.commit()
    mid = client.post("/api/v1/meetings", json=_meeting_payload(chair["id"]), headers=owner_h).get_json()["data"]["id"]
    people = client.get(f"/api/v1/meetings/{mid}/participants", headers=owner_h).get_json()["data"]
    assert people and all("so_dien_thoai" not in p["user"] for p in people)
    assert "0900000001" not in str(people)


def test_unexpected_errors_do_not_leak_internals(client, make_user, monkeypatch):
    import app.routes.room as room_routes

    _, h = make_user("loi@student.bdu.edu.vn", "Lỗi")

    def boom():
        raise Exception("(pymysql.err.OperationalError) (1045, \"Access denied for user 'root'@'172.18.0.3'\") table smr_db.room")

    monkeypatch.setattr(room_routes, "list_rooms", boom)
    resp = client.get("/api/v1/rooms", headers=h)
    assert resp.status_code == 500
    body = resp.get_data(as_text=True)
    assert "pymysql" not in body and "root" not in body and "smr_db" not in body


def test_security_headers_present(client):
    resp = client.get("/api/v1/health")
    assert resp.headers["X-Content-Type-Options"] == "nosniff"
    assert resp.headers["X-Frame-Options"] == "DENY"


def test_google_login_is_throttled_per_ip(client):
    codes = [client.post("/api/v1/auth/google", json={}, headers={"CF-Connecting-IP": "203.0.113.9"}).status_code for _ in range(152)]
    # cả phòng 45 người chung một wifi (chung một IP) đăng nhập cùng lúc thì không ai bị chặn
    assert 429 not in codes[:45] and codes[0] == 400 and codes[-1] == 429


def test_outsider_cannot_inject_webrtc_signals_into_a_meeting(app, client, make_user):
    from flask_jwt_extended import create_access_token

    from app.extensions import socketio

    secretary, sec_h = make_user("tk_rtc@student.bdu.edu.vn", "Thư Ký")
    chair, _ = make_user("ct_rtc@student.bdu.edu.vn", "Chủ Trì")
    outsider, _ = make_user("ngoai_rtc@student.bdu.edu.vn", "Người Ngoài")
    mid = client.post("/api/v1/meetings", json=_meeting_payload(chair["id"]), headers=sec_h).get_json()["data"]["id"]

    member = socketio.test_client(app, auth={"token": sec_h["Authorization"].split()[1]})
    assert member.emit("join_meeting", {"meeting_id": mid, "media": True}, callback=True)["status"] == "ok"
    member.get_received()
    from app.sockets.meeting_room import _sid_media

    member_sid = next(sid for sid, mids in _sid_media.items() if mid in mids)

    intruder = socketio.test_client(app, auth={"token": create_access_token(identity=str(outsider["id"]))})
    ack = intruder.emit("webrtc_signal", {"meeting_id": mid, "to_sid": member_sid, "kind": "offer", "payload": {}}, callback=True)
    assert ack["status"] == "error"
    assert not [m for m in member.get_received() if m["name"] == "webrtc_signal"]


def test_school_accounts_search_invite_and_create_guests_cannot(client, make_user, monkeypatch):
    """Mọi tài khoản email trường tra danh bạ, mời người, lập họp được; tài khoản khách thì không."""
    monkeypatch.setattr(Config, "ROOM_ADMIN_EMAILS", ["quantri_x@student.bdu.edu.vn"])  # không phải quản trị vẫn được
    _, sv_h = make_user("sinhvien_x@student.bdu.edu.vn", "Sinh Viên X")
    chair, _ = make_user("chutri_x@student.bdu.edu.vn", "Chủ Trì X")
    _, guest_h = make_user("khach_x@gmail.com", "Khách X", is_guest=True)

    assert client.get("/api/v1/users?search=x", headers=sv_h).status_code == 200
    assert client.post("/api/v1/users/invite", json={"email": "ban_moi@student.bdu.edu.vn"}, headers=sv_h).status_code == 200
    assert client.post("/api/v1/meetings", json=_meeting_payload(chair["id"]), headers=sv_h).status_code == 201

    assert client.get("/api/v1/users?search=x", headers=guest_h).status_code == 403
    assert client.post("/api/v1/users/invite", json={"email": "a@student.bdu.edu.vn"}, headers=guest_h).status_code == 403
    assert client.post("/api/v1/meetings", json=_meeting_payload(chair["id"]), headers=guest_h).status_code == 403


def test_guest_invite_switch(client, make_user, monkeypatch):
    """ALLOW_GUEST_INVITE=false: không mời được email ngoài trường, danh bạ không hiện tài khoản khách."""
    _, sv_h = make_user("sv_switch@student.bdu.edu.vn", "Người Mời")
    make_user("khachcu_switch@gmail.com", "Khách Cũ Switch", is_guest=True)
    monkeypatch.setattr(Config, "ALLOW_GUEST_INVITE", False)
    resp = client.post("/api/v1/users/invite", json={"email": "nguoila@gmail.com"}, headers=sv_h)
    assert resp.status_code == 400 and "email của trường" in resp.get_json()["message"]
    assert client.get("/api/v1/users?search=switch", headers=sv_h).get_json()["data"] == [] or all(
        not u["is_guest"] for u in client.get("/api/v1/users?search=switch", headers=sv_h).get_json()["data"])
    assert client.post("/api/v1/users/invite", json={"email": "ban_switch@bdu.edu.vn"}, headers=sv_h).status_code == 200

    monkeypatch.setattr(Config, "ALLOW_GUEST_INVITE", True)
    assert client.post("/api/v1/users/invite", json={"email": "nguoila@gmail.com"}, headers=sv_h).status_code == 200


def test_me_reports_whether_user_can_manage_rooms(client, make_user, monkeypatch):
    from config import Config

    _, admin_h = make_user("qt_phong@example.com", "Quản Trị")
    _, member_h = make_user("nv_phong@example.com", "Nhân Viên")
    monkeypatch.setattr(Config, "ROOM_ADMIN_EMAILS", ["qt_phong@example.com"])
    assert client.get("/api/v1/auth/me", headers=admin_h).get_json()["data"]["can_manage_rooms"] is True
    assert client.get("/api/v1/auth/me", headers=member_h).get_json()["data"]["can_manage_rooms"] is False
