from unittest.mock import patch

from app.models import db
from app.models.DonVi import DonVi


def _fake_claims(email="thanhvien@bdu.edu.vn", name="Test User", verified=True):
    return {"email": email, "email_verified": verified, "name": name}


@patch("app.services.auth.google_id_token.verify_oauth2_token")
def test_google_login_creates_user_and_returns_token(mock_verify, client):
    mock_verify.return_value = _fake_claims()

    resp = client.post("/api/v1/auth/google", json={"id_token": "fake-token"})
    assert resp.status_code == 200
    body = resp.get_json()["data"]
    assert body["user"]["email"] == "thanhvien@bdu.edu.vn"
    assert "access_token" in body

    resp = client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"}
    )
    assert resp.status_code == 200
    assert resp.get_json()["data"]["email"] == "thanhvien@bdu.edu.vn"


@patch("app.services.auth.google_id_token.verify_oauth2_token")
def test_google_login_reuses_existing_user(mock_verify, client):
    mock_verify.return_value = _fake_claims(email="lap@bdu.edu.vn")

    resp1 = client.post("/api/v1/auth/google", json={"id_token": "fake-token-1"})
    resp2 = client.post("/api/v1/auth/google", json={"id_token": "fake-token-2"})

    assert resp1.get_json()["data"]["user"]["id"] == resp2.get_json()["data"]["user"]["id"]


@patch("app.services.auth.google_id_token.verify_oauth2_token")
def test_google_login_accepts_student_domain(mock_verify, client):
    mock_verify.return_value = _fake_claims(email="sv001@student.bdu.edu.vn")

    resp = client.post("/api/v1/auth/google", json={"id_token": "fake-token"})
    assert resp.status_code == 200
    assert resp.get_json()["data"]["user"]["email"] == "sv001@student.bdu.edu.vn"


@patch("app.services.auth.google_id_token.verify_oauth2_token")
def test_google_login_accepts_outside_domain_as_guest(mock_verify, client):
    mock_verify.return_value = _fake_claims(email="someone@gmail.com")

    resp = client.post("/api/v1/auth/google", json={"id_token": "fake-token"})
    assert resp.status_code == 200
    user = resp.get_json()["data"]["user"]
    assert user["email"] == "someone@gmail.com"
    assert user["is_guest"] is True


@patch("app.services.auth.google_id_token.verify_oauth2_token")
def test_google_login_marks_school_domain_as_non_guest(mock_verify, client):
    mock_verify.return_value = _fake_claims(email="canbo_nongoc@bdu.edu.vn")

    resp = client.post("/api/v1/auth/google", json={"id_token": "fake-token"})
    assert resp.status_code == 200
    assert resp.get_json()["data"]["user"]["is_guest"] is False


@patch("app.services.auth.google_id_token.verify_oauth2_token")
def test_google_login_rejects_unverified_email(mock_verify, client):
    mock_verify.return_value = _fake_claims(verified=False)

    resp = client.post("/api/v1/auth/google", json={"id_token": "fake-token"})
    assert resp.status_code == 400


def test_google_login_requires_id_token(client):
    resp = client.post("/api/v1/auth/google", json={})
    assert resp.status_code == 400


@patch("app.services.auth.google_id_token.verify_oauth2_token")
def test_google_login_rejects_invalid_token(mock_verify, client):
    mock_verify.side_effect = ValueError("bad token")

    resp = client.post("/api/v1/auth/google", json={"id_token": "bad"})
    assert resp.status_code == 400


def test_update_me_sets_don_vi(client, make_user, app):
    _user, headers = make_user(email="donvi1@example.com")
    with app.app_context():
        don_vi = DonVi(ten_don_vi="Phòng Test")
        db.session.add(don_vi)
        db.session.commit()
        don_vi_id = don_vi.id

    resp = client.patch("/api/v1/auth/me", json={"don_vi_id": don_vi_id}, headers=headers)
    assert resp.status_code == 200
    data = resp.get_json()["data"]
    assert data["don_vi_id"] == don_vi_id
    assert data["don_vi"]["ten_don_vi"] == "Phòng Test"

    resp = client.patch("/api/v1/auth/me", json={"don_vi_id": None}, headers=headers)
    assert resp.status_code == 200
    assert resp.get_json()["data"]["don_vi_id"] is None


def test_update_me_rejects_unknown_don_vi(client, make_user):
    _user, headers = make_user(email="donvi2@example.com")

    resp = client.patch("/api/v1/auth/me", json={"don_vi_id": 999999}, headers=headers)
    assert resp.status_code == 400


@patch("app.services.auth.google_id_token.verify_oauth2_token")
def test_invited_by_email_sees_meeting_after_first_login(mock_verify, client, make_user):
    """Mời 1 email chưa từng đăng nhập → thêm vào cuộc họp → khi họ đăng nhập Google lần đầu bằng
    đúng email đó, phải nhận diện đúng user đã mời (không tạo trùng) và thấy ngay cuộc họp này."""
    secretary, secretary_headers = make_user(email="secretary_invite_e2e@example.com")
    chair, _ = make_user(email="chair_invite_e2e@example.com")

    resp = client.post("/api/v1/users/invite", json={"email": "khach_e2e@gmail.com"}, headers=secretary_headers)
    assert resp.status_code == 200
    invited_user_id = resp.get_json()["data"]["id"]

    resp = client.post(
        "/api/v1/meetings",
        json={
            "tieu_de": "Họp mời khách qua email",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair["id"],
            "thanh_vien_user_ids": [invited_user_id],
        },
        headers=secretary_headers,
    )
    assert resp.status_code == 201
    meeting_id = resp.get_json()["data"]["id"]

    mock_verify.return_value = _fake_claims(email="khach_e2e@gmail.com", name="Khach E2E")
    resp = client.post("/api/v1/auth/google", json={"id_token": "fake-token"})
    assert resp.status_code == 200
    login_body = resp.get_json()["data"]
    assert login_body["user"]["id"] == invited_user_id
    assert login_body["user"]["ho_va_ten"] == "Khach E2E"

    guest_headers = {"Authorization": f"Bearer {login_body['access_token']}"}
    resp = client.get("/api/v1/meetings", headers=guest_headers)
    assert resp.status_code == 200
    meeting_ids = [m["id"] for m in resp.get_json()["data"]]
    assert meeting_id in meeting_ids


@patch("app.services.auth.google_id_token.verify_oauth2_token")
def test_refresh_token_rotates_and_revokes_old(mock_verify, client):
    mock_verify.return_value = _fake_claims(email="refresh@bdu.edu.vn")
    body = client.post("/api/v1/auth/google", json={"id_token": "fake-token"}).get_json()["data"]
    assert "refresh_token" in body
    refresh_1 = body["refresh_token"]

    # refresh token KHÔNG dùng được cho API thường
    resp = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {refresh_1}"})
    assert resp.status_code == 401

    # access token KHÔNG dùng được để refresh
    resp = client.post("/api/v1/auth/refresh", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert resp.status_code == 401

    # refresh hợp lệ -> cặp mới, kèm user
    resp = client.post("/api/v1/auth/refresh", headers={"Authorization": f"Bearer {refresh_1}"})
    assert resp.status_code == 200
    new = resp.get_json()["data"]
    assert new["access_token"] and new["refresh_token"] != refresh_1
    assert new["user"]["email"] == "refresh@bdu.edu.vn"

    # access mới dùng được
    resp = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {new['access_token']}"})
    assert resp.status_code == 200

    # refresh cũ đã bị thu hồi (xoay vòng) -> 401
    resp = client.post("/api/v1/auth/refresh", headers={"Authorization": f"Bearer {refresh_1}"})
    assert resp.status_code == 401
    assert "thu hồi" in resp.get_json()["message"]


@patch("app.services.auth.google_id_token.verify_oauth2_token")
def test_logout_revokes_access_and_refresh(mock_verify, client):
    mock_verify.return_value = _fake_claims(email="logout@bdu.edu.vn")
    body = client.post("/api/v1/auth/google", json={"id_token": "fake-token"}).get_json()["data"]
    headers = {"Authorization": f"Bearer {body['access_token']}"}

    resp = client.post("/api/v1/auth/logout", headers=headers, json={"refresh_token": body["refresh_token"]})
    assert resp.status_code == 200

    # cả access lẫn refresh đều chết sau logout
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 401
    resp = client.post(
        "/api/v1/auth/refresh", headers={"Authorization": f"Bearer {body['refresh_token']}"}
    )
    assert resp.status_code == 401
