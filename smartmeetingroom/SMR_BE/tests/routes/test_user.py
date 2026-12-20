def test_search_users_by_name(client, make_user):
    _, headers = make_user(email="tim.kiem@example.com", ho_va_ten="Nguyen Van Tim")
    make_user(email="khac@example.com", ho_va_ten="Khong Lien Quan")

    resp = client.get("/api/v1/users?search=Tim", headers=headers)
    assert resp.status_code == 200
    emails = [u["email"] for u in resp.get_json()["data"]]
    assert "tim.kiem@example.com" in emails
    assert "khac@example.com" not in emails


def test_list_users_requires_auth(client):
    resp = client.get("/api/v1/users")
    assert resp.status_code == 401


def test_search_users_by_don_vi(client, make_user, app):
    from app.models import db
    from app.models.DonVi import DonVi

    with app.app_context():
        don_vi = DonVi(ten_don_vi="Phòng Test Users")
        db.session.add(don_vi)
        db.session.commit()
        don_vi_id = don_vi.id

    _in_unit, headers = make_user(email="trong_donvi@example.com", ho_va_ten="Trong Don Vi")
    _out_unit, _ = make_user(email="ngoai_donvi@example.com", ho_va_ten="Ngoai Don Vi")

    resp = client.patch("/api/v1/auth/me", json={"don_vi_id": don_vi_id}, headers=headers)
    assert resp.status_code == 200

    resp = client.get(f"/api/v1/users?don_vi_id={don_vi_id}", headers=headers)
    assert resp.status_code == 200
    emails = [u["email"] for u in resp.get_json()["data"]]
    assert emails == ["trong_donvi@example.com"]


def test_invite_creates_guest_user_for_outside_domain(client, make_user):
    _, headers = make_user(email="secretary_invite1@example.com")

    resp = client.post("/api/v1/users/invite", json={"email": "NguoiMoi@Gmail.com"}, headers=headers)
    assert resp.status_code == 200
    invited = resp.get_json()["data"]
    assert invited["email"] == "nguoimoi@gmail.com"
    assert invited["is_guest"] is True
    assert invited["ho_va_ten"] == "nguoimoi@gmail.com"


def test_invite_marks_school_domain_as_non_guest(client, make_user):
    _, headers = make_user(email="secretary_invite2@example.com")

    resp = client.post(
        "/api/v1/users/invite", json={"email": "canbo_moi@bdu.edu.vn"}, headers=headers
    )
    assert resp.status_code == 200
    assert resp.get_json()["data"]["is_guest"] is False


def test_invite_reuses_existing_user(client, make_user):
    existing, headers = make_user(email="already_here@example.com", ho_va_ten="Da Ton Tai")

    resp = client.post(
        "/api/v1/users/invite", json={"email": "already_here@example.com"}, headers=headers
    )
    assert resp.status_code == 200
    assert resp.get_json()["data"]["id"] == existing["id"]
    assert resp.get_json()["data"]["ho_va_ten"] == "Da Ton Tai"


def test_invite_rejects_invalid_email(client, make_user):
    _, headers = make_user(email="secretary_invite3@example.com")

    resp = client.post("/api/v1/users/invite", json={"email": "not-an-email"}, headers=headers)
    assert resp.status_code == 400


def test_invite_requires_auth(client):
    resp = client.post("/api/v1/users/invite", json={"email": "someone@gmail.com"})
    assert resp.status_code == 401


def test_device_token_register_upsert_and_unregister(client, make_user):
    me, headers = make_user("push_me@example.com")
    other, other_headers = make_user("push_other@example.com")

    resp = client.post("/api/v1/users/me/device-tokens", json={"token": "fcm-abc", "platform": "android"}, headers=headers)
    assert resp.status_code == 201
    assert resp.get_json()["data"]["platform"] == "android"

    # upsert: cùng token đăng ký lại không tạo dòng mới
    client.post("/api/v1/users/me/device-tokens", json={"token": "fcm-abc", "platform": "android"}, headers=headers)
    assert len(client.get("/api/v1/users/me/device-tokens", headers=headers).get_json()["data"]) == 1

    # thiết bị đổi tài khoản -> token chuyển sang user khác
    client.post("/api/v1/users/me/device-tokens", json={"token": "fcm-abc", "platform": "android"}, headers=other_headers)
    assert len(client.get("/api/v1/users/me/device-tokens", headers=headers).get_json()["data"]) == 0
    assert len(client.get("/api/v1/users/me/device-tokens", headers=other_headers).get_json()["data"]) == 1

    # validate
    assert client.post("/api/v1/users/me/device-tokens", json={"token": "", "platform": "android"}, headers=headers).status_code == 400
    assert client.post("/api/v1/users/me/device-tokens", json={"token": "x", "platform": "web"}, headers=headers).status_code == 400

    # gỡ
    resp = client.delete("/api/v1/users/me/device-tokens", json={"token": "fcm-abc"}, headers=other_headers)
    assert resp.status_code == 200
    assert len(client.get("/api/v1/users/me/device-tokens", headers=other_headers).get_json()["data"]) == 0


def test_push_is_noop_without_firebase(app):
    """Chưa cấu hình FIREBASE_CREDENTIALS_FILE → push_to_users không raise, không tạo task."""
    from app.services.push import push_to_users

    push_to_users([1, 2], "t", "b", {"x": 1})  # không lỗi


def test_register_device_token_survives_concurrent_insert(client, make_user, monkeypatch):
    """App gửi đăng ký 2 lần cùng lúc: lần sau không thấy token (lần kia chưa commit) nên INSERT trùng khoá
    → phải cập nhật bản vừa có, không trả 500."""
    from app.models.DeviceToken import DeviceToken
    import app.services.push as push

    user, headers = make_user("race_token@example.com", "Đua Token")
    url = "/api/v1/users/me/device-tokens"
    assert client.post(url, json={"token": "tok-race", "platform": "android"}, headers=headers).status_code == 201

    # Giả lập: lần tra đầu tiên "chưa thấy" token dù đã có trong DB
    real_query = DeviceToken.query
    calls = {"n": 0}

    class _Q:
        def filter_by(self, **kw):
            calls["n"] += 1
            if calls["n"] == 1:
                class _Empty:
                    def first(self_inner):
                        return None
                return _Empty()
            return real_query.filter_by(**kw)

    monkeypatch.setattr(push.DeviceToken, "query", _Q())
    res = client.post(url, json={"token": "tok-race", "platform": "android"}, headers=headers)
    monkeypatch.undo()
    assert res.status_code in (200, 201), res.get_json()
    assert DeviceToken.query.filter_by(token="tok-race").count() == 1
