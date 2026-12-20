"""Web đăng nhập bằng cookie HttpOnly (token không lộ ra JS, không nằm trong localStorage); app giữ token trong thân."""

from unittest.mock import patch

WEB = {"X-SMR-Client": "web"}


def _claims(email="web_cookie@bdu.edu.vn"):
    return {"email": email, "email_verified": True, "name": "Web Cookie"}


def _cookie(resp, name):
    for h in resp.headers.getlist("Set-Cookie"):
        if h.startswith(name + "="):
            return h
    return None


@patch("app.services.auth.google_id_token.verify_oauth2_token")
def _login_web(client, mock_verify):
    mock_verify.return_value = _claims()
    return client.post("/api/v1/auth/google", json={"id_token": "x"}, headers=WEB)


def test_web_login_sets_httponly_cookies_and_hides_tokens(client):
    r = _login_web(client)
    assert r.status_code == 200
    data = r.get_json()["data"]
    assert "access_token" not in data and "refresh_token" not in data
    assert data["user"]["email"] == "web_cookie@bdu.edu.vn"
    access = _cookie(r, "access_token_cookie")
    refresh = _cookie(r, "refresh_token_cookie")
    assert "HttpOnly" in access and "SameSite=Strict" in access
    assert "HttpOnly" in refresh and "Path=/api/v1/auth/" in refresh
    csrf = _cookie(r, "csrf_access_token")
    assert csrf and "HttpOnly" not in csrf  # JS phải đọc được để gửi lại trong header


def test_cookie_session_reads_freely_but_writes_need_csrf(client):
    _login_web(client)
    assert client.get("/api/v1/auth/me").status_code == 200
    assert client.patch("/api/v1/auth/me", json={"ho_va_ten": "Doi Ten"}).status_code == 401  # thiếu CSRF
    csrf = client.get_cookie("csrf_access_token").value
    r = client.patch("/api/v1/auth/me", json={"ho_va_ten": "Doi Ten"}, headers={"X-CSRF-TOKEN": csrf})
    assert r.status_code == 200


def test_cookie_refresh_rotates_and_logout_clears(client):
    _login_web(client)
    old_refresh = client.get_cookie("refresh_token_cookie", path="/api/v1/auth/").value
    csrf_r = client.get_cookie("csrf_refresh_token").value
    r = client.post("/api/v1/auth/refresh", headers={"X-CSRF-TOKEN": csrf_r})
    assert r.status_code == 200
    assert "access_token" not in r.get_json()["data"]
    new_refresh = client.get_cookie("refresh_token_cookie", path="/api/v1/auth/").value
    assert new_refresh != old_refresh

    csrf = client.get_cookie("csrf_access_token").value
    r = client.post("/api/v1/auth/logout", headers={"X-CSRF-TOKEN": csrf})
    assert r.status_code == 200
    assert client.get_cookie("access_token_cookie") is None
    assert client.get("/api/v1/auth/me").status_code == 401
    # refresh cũ đã thu hồi lúc đăng xuất
    r = client.post("/api/v1/auth/refresh", headers={"Authorization": f"Bearer {new_refresh}"})
    assert r.status_code == 401


@patch("app.services.auth.google_id_token.verify_oauth2_token")
def test_old_web_session_in_localstorage_moves_to_cookie(mock_verify, client):
    mock_verify.return_value = _claims("cu@bdu.edu.vn")
    tokens = client.post("/api/v1/auth/google", json={"id_token": "x"}).get_json()["data"]  # kiểu cũ: token trong thân
    r = client.post("/api/v1/auth/refresh", headers={"Authorization": f"Bearer {tokens['refresh_token']}", **WEB})
    assert r.status_code == 200
    assert "access_token" not in r.get_json()["data"]
    assert client.get_cookie("access_token_cookie") is not None


@patch("app.services.auth.google_id_token.verify_oauth2_token")
def test_app_still_gets_tokens_in_body_without_cookies(mock_verify, client):
    mock_verify.return_value = _claims("app@bdu.edu.vn")
    r = client.post("/api/v1/auth/google", json={"id_token": "x"})
    assert "access_token" in r.get_json()["data"]
    assert _cookie(r, "access_token_cookie") is None


def test_logout_with_expired_access_still_clears_cookies(client, app):
    _login_web(client)
    client.set_cookie("access_token_cookie", "het.han.roi", path="/")
    r = client.post("/api/v1/auth/logout")
    assert r.status_code == 200
    assert client.get_cookie("access_token_cookie") is None


def test_logout_without_any_token_is_401(client):
    assert client.post("/api/v1/auth/logout").status_code == 401


def test_socket_connects_with_cookie(app, client):
    from app.extensions import socketio

    _login_web(client)
    sc = socketio.test_client(app, flask_test_client=client)
    assert sc.is_connected()
    sc.disconnect()


def test_failed_cookie_refresh_clears_cookies(client):
    _login_web(client)
    csrf_r = client.get_cookie("csrf_refresh_token").value
    old = client.get_cookie("refresh_token_cookie", path="/api/v1/auth/").value
    assert client.post("/api/v1/auth/refresh", headers={"X-CSRF-TOKEN": csrf_r}).status_code == 200
    # gửi lại refresh cũ (đã bị thu hồi khi xoay vòng) qua cookie → 401 và cookie phiên bị xoá
    client.set_cookie("refresh_token_cookie", old, path="/api/v1/auth/")
    csrf_r = client.get_cookie("csrf_refresh_token").value
    r = client.post("/api/v1/auth/refresh", headers={"X-CSRF-TOKEN": csrf_r})
    assert r.status_code == 401
    assert client.get_cookie("refresh_token_cookie", path="/api/v1/auth/") is None


def test_stale_header_token_does_not_wipe_good_cookie_session(client):
    """Token kiểu cũ còn sót (đã thu hồi) gửi qua header lúc chuyển phiên: trả 401 nhưng KHÔNG xoá phiên cookie."""
    _login_web(client)
    csrf_r = client.get_cookie("csrf_refresh_token").value
    stale = client.get_cookie("refresh_token_cookie", path="/api/v1/auth/").value
    assert client.post("/api/v1/auth/refresh", headers={"X-CSRF-TOKEN": csrf_r}).status_code == 200  # stale bị thu hồi
    r = client.post("/api/v1/auth/refresh", headers={"Authorization": f"Bearer {stale}", **WEB})
    assert r.status_code == 401
    assert client.get_cookie("refresh_token_cookie", path="/api/v1/auth/") is not None
    assert client.get("/api/v1/auth/me").status_code == 200
