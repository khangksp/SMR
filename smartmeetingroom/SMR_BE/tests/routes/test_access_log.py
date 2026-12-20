"""Trang Truy cập của khu quản trị: đang trực tuyến, phiên truy cập, lượt xem trang, lịch sử đăng nhập, máy chủ."""

from datetime import timedelta
from unittest.mock import patch

import pytest
from flask_jwt_extended import create_access_token

from app.extensions import socketio
from app.models import db
from app.models.AccessLog import AccessSession, LoginLog, PageView
from app.models.User import User
from app.services import accessLog
from config import Config
from tests.helpers import create_user

CHROME_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"


@pytest.fixture(autouse=True)
def _fresh_presence():
    accessLog.reset_for_tests()
    yield
    accessLog.reset_for_tests()


def _admin(monkeypatch, make_user):
    admin, admin_h = make_user("qt_truycap@example.com", "Quản Trị Truy Cập")
    monkeypatch.setattr(Config, "ROOM_ADMIN_EMAILS", ["qt_truycap@example.com"])
    return admin, admin_h


def _socket(app, user_id, ua=CHROME_WIN, **auth):
    token = create_access_token(identity=str(user_id))
    return socketio.test_client(app, auth={"token": token, **auth}, headers={"User-Agent": ua})


def test_only_admin_reads_access_pages(client, make_user, monkeypatch):
    _admin(monkeypatch, make_user)
    _u, user_h = make_user("nv_truycap@example.com", "Nhân Viên")
    for path in ("summary", "server", "logins", "sessions"):
        assert client.get(f"/api/v1/admin/access/{path}", headers=user_h).status_code == 403


def test_socket_connect_shows_online_and_disconnect_ends_session(app, client, make_user, monkeypatch):
    _a, admin_h = _admin(monkeypatch, make_user)
    user = create_user("dang_dung@example.com", "Người Đang Dùng")

    sock = _socket(app, user.id)
    assert sock.is_connected()
    sock.emit("presence", {"path": "/meetings/12?tab=documents", "visible": True})

    data = client.get("/api/v1/admin/access/summary?days=7", headers=admin_h).get_json()["data"]
    online = {u["user_id"]: u for u in data["truc_tuyen"]["danh_sach"]}
    assert user.id in online
    conn = online[user.id]["ket_noi"][0]
    assert conn["client"] == "web" and conn["trinh_duyet"] == "Chrome" and conn["he_dieu_hanh"] == "Windows"
    assert conn["thiet_bi"] == "desktop" and conn["trang_key"] == "/meetings/:id?tab=documents"
    assert data["truc_tuyen"]["web"] >= 1
    assert data["hom_nay"]["nguoi_dung"] >= 1 and data["hom_nay"]["luot_truy_cap"] >= 1
    assert data["trang_xem_nhieu"][0]["trang"] == "/meetings/:id?tab=documents"
    assert len(data["gio_cao_diem"]) == 7 and len(data["gio_cao_diem"][0]) == 24
    assert len(data["theo_ngay"]) == 7

    sock.disconnect()
    s = AccessSession.query.filter_by(user_id=user.id).one()
    assert s.ended_at is not None and s.so_trang == 1
    data = client.get("/api/v1/admin/access/summary", headers=admin_h).get_json()["data"]
    assert user.id not in {u["user_id"] for u in data["truc_tuyen"]["danh_sach"]}


def test_reload_and_second_tab_continue_the_same_session(app, make_user):
    user = create_user("tai_lai@example.com", "Tải Lại")
    tab1 = _socket(app, user.id)
    tab2 = _socket(app, user.id)  # mở thêm tab
    tab1.disconnect()
    tab2.disconnect()
    tab3 = _socket(app, user.id)  # F5 / vào lại ngay sau đó
    assert AccessSession.query.filter_by(user_id=user.id).count() == 1
    tab3.disconnect()

    # vào lại sau khoảng gộp phiên → phiên mới
    s = AccessSession.query.filter_by(user_id=user.id).one()
    s.ended_at = s.ended_at - accessLog.GOP_PHIEN - timedelta(minutes=1)
    db.session.commit()
    _socket(app, user.id).disconnect()
    assert AccessSession.query.filter_by(user_id=user.id).count() == 2

    # app trên điện thoại là phiên riêng
    _socket(app, user.id, ua="okhttp/4.12.0", client="app", os="android", os_version="14", model="vivo V2111").disconnect()
    app_session = AccessSession.query.filter_by(user_id=user.id, client="app").one()
    assert app_session.thiet_bi == "phone" and app_session.he_dieu_hanh == "Android 14"
    assert "vivo" in app_session.trinh_duyet


def test_page_views_skip_repeats_of_the_same_page(app, make_user):
    user = create_user("xem_trang@example.com", "Xem Trang")
    sock = _socket(app, user.id)
    sock.emit("presence", {"path": "/meetings", "visible": True})
    sock.emit("presence", {"path": "/meetings", "visible": True})  # nối lại socket, báo lại cùng trang
    sock.emit("presence", {"visible": False})  # chỉ ẩn tab
    sock.emit("presence", {"path": "/meetings/7", "visible": True})
    sock.emit("presence", {"path": "javascript:alert(1)"})  # không phải đường dẫn → bỏ qua
    sock.disconnect()
    assert [v.trang for v in PageView.query.order_by(PageView.id)] == ["/meetings", "/meetings/:id"]

    # gửi kèm trang ngay lúc nối: có ngay trong danh sách, báo lại cùng trang không tính thêm lượt
    sock = _socket(app, user.id, path="/tasks", visible=True)
    sock.emit("presence", {"path": "/tasks", "visible": True})
    assert PageView.query.filter_by(trang="/tasks").count() == 1
    assert accessLog.online_users()[0]["ket_noi"][0]["trang"] == "/tasks"
    sock.disconnect()


def test_page_key_and_user_agent_parsing():
    assert accessLog.page_key("/meetings/84?tab=documents&x=1") == "/meetings/:id?tab=documents"
    assert accessLog.page_key("/opinion-polls/3/") == "/opinion-polls/:id"
    assert accessLog.page_key("/") == "/"
    iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
    assert accessLog.parse_user_agent(iphone) == ("Safari", "iOS", "phone")
    edge = CHROME_WIN + " Edg/131.0.0.0"
    assert accessLog.parse_user_agent(edge)[0] == "Edge"
    coccoc = CHROME_WIN.replace("Chrome/131", "coc_coc_browser/131.0 Chrome/131")
    assert accessLog.parse_user_agent(coccoc)[0] == "Cốc Cốc"
    tab = "Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
    assert accessLog.parse_user_agent(tab) == ("Chrome", "Android", "tablet")


@patch("app.services.auth.google_id_token.verify_oauth2_token")
def test_logins_are_recorded_with_result_and_device(mock_verify, client, make_user, monkeypatch):
    _a, admin_h = _admin(monkeypatch, make_user)
    mock_verify.return_value = {"email": "dangnhap@bdu.edu.vn", "email_verified": True, "name": "Đăng Nhập"}
    assert client.post("/api/v1/auth/google", json={"id_token": "t", "client": "web"}, headers={"User-Agent": CHROME_WIN}).status_code == 200

    locked = User.query.filter_by(email="dangnhap@bdu.edu.vn").one()
    locked.is_active = False
    db.session.commit()
    assert client.post("/api/v1/auth/google", json={"id_token": "t"}).status_code >= 400

    mock_verify.side_effect = ValueError("Token expired")
    assert client.post("/api/v1/auth/google", json={"id_token": "x"}).status_code >= 400

    rows = LoginLog.query.order_by(LoginLog.id).all()
    assert [r.thanh_cong for r in rows] == [True, False, False]
    assert rows[0].trinh_duyet == "Chrome" and rows[0].user_id == locked.id
    assert rows[1].email == "dangnhap@bdu.edu.vn" and "khoá" in rows[1].ly_do

    data = client.get("/api/v1/admin/access/logins?ket_qua=fail", headers=admin_h).get_json()["data"]
    assert data["total"] == 2
    data = client.get("/api/v1/admin/access/logins?q=Đăng Nhập", headers=admin_h).get_json()["data"]
    assert data["items"][0]["ho_va_ten"] == "Đăng Nhập"
    summary = client.get("/api/v1/admin/access/summary", headers=admin_h).get_json()["data"]
    assert summary["hom_nay"]["dang_nhap"] == 1 and summary["hom_nay"]["dang_nhap_loi"] == 2


def test_sessions_list_server_stats_and_last_seen_on_users(app, client, make_user, monkeypatch):
    _a, admin_h = _admin(monkeypatch, make_user)
    user = create_user("phien@example.com", "Có Phiên")
    sock = _socket(app, user.id)
    sock.emit("presence", {"path": "/tasks"})

    sessions = client.get("/api/v1/admin/access/sessions?q=Có Phiên", headers=admin_h).get_json()["data"]
    assert sessions["total"] == 1
    row = sessions["items"][0]
    assert row["dang_mo"] is True and row["ket_thuc"] is None and row["trang_cuoi"] == "/tasks"

    users = client.get("/api/v1/admin/users?q=Có Phiên", headers=admin_h).get_json()["data"]["items"]
    assert users[0]["dang_truc_tuyen"] is True and users[0]["hoat_dong_gan_nhat"]
    sock.disconnect()

    server = client.get("/api/v1/admin/access/server", headers=admin_h).get_json()["data"]
    assert server["tong_yeu_cau"] >= 2 and len(server["theo_phut"]) == 60
    assert any(a["api"] == "GET /admin/users" for a in server["goi_nhieu"])
    assert server["luu_tru"]["tai_len"] >= 0


def test_restart_closes_sessions_left_open(app, make_user):
    user = create_user("dut@example.com", "Đứt Kết Nối")
    s = AccessSession(user_id=user.id, client="web")
    db.session.add(s)
    db.session.commit()
    s.last_seen_at = s.started_at + timedelta(minutes=12)
    db.session.commit()
    accessLog.reset_for_tests()  # như vừa khởi động lại máy chủ
    other = create_user("khac@example.com", "Người Khác")
    _socket(app, other.id).disconnect()
    db.session.refresh(s)
    assert s.ended_at == s.last_seen_at
