"""Nhật ký thao tác (nhật ký xử lý phiên họp + nhật ký hệ thống) và khu quản trị (người dùng, đơn vị, tổng quan)."""

from app.models import db
from app.models.AuditLog import AuditLog
from app.models.DonVi import DonVi
from config import Config


def _setup(client, make_user, monkeypatch):
    admin, admin_h = make_user("qt_nk@example.com", "Quản Trị")
    monkeypatch.setattr(Config, "ROOM_ADMIN_EMAILS", ["qt_nk@example.com"])
    sec, sec_h = make_user("tk_nk@example.com", "Thư Ký Nhật")
    chair, chair_h = make_user("ct_nk@example.com", "Chủ Trì Ký")
    member, member_h = make_user("tv_nk@example.com", "Thành Viên Ký")
    mid = client.post(
        "/api/v1/meetings",
        json={"tieu_de": "Họp có nhật ký", "thoi_gian_bat_dau": "2026-08-20T09:00:00", "chu_tri_user_id": chair["id"]},
        headers=sec_h,
    ).get_json()["data"]["id"]
    res = client.post(f"/api/v1/meetings/{mid}/participants", json={"user_id": member["id"], "role": "THANH_VIEN"}, headers=sec_h)
    assert res.status_code == 201, res.get_json()
    return dict(mid=mid, admin_h=admin_h, sec=sec, sec_h=sec_h, chair_h=chair_h, member=member, member_h=member_h,
                pid=res.get_json()["data"]["id"])


def _logs(client, mid, headers):
    res = client.get(f"/api/v1/meetings/{mid}/audit-logs?page=1&page_size=50", headers=headers)
    assert res.status_code == 200, res.get_json()
    return res.get_json()["data"]["items"]


def test_meeting_actions_are_logged_with_actor_and_target(client, make_user, monkeypatch):
    s = _setup(client, make_user, monkeypatch)
    mid = s["mid"]
    # Xoá người dự: tên phải đọc được TRƯỚC khi xoá
    assert client.delete(f"/api/v1/meetings/{mid}/participants/{s['pid']}", headers=s["sec_h"]).status_code == 200
    # Thao tác thất bại (thành viên không được bắt đầu cuộc họp) thì không ghi
    client.post(f"/api/v1/meetings/{mid}/start", headers=s["member_h"])

    rows = _logs(client, mid, s["sec_h"])
    texts = [r["mo_ta"] for r in rows]
    assert texts[0] == "Bỏ người dự: Thành Viên Ký"
    assert "Thêm người dự: Thành Viên Ký" in texts
    assert texts[-1] == "Tạo cuộc họp"
    assert all(r["ten_nguoi"] == "Thư Ký Nhật" and r["user_id"] == s["sec"]["id"] for r in rows)
    assert not any("Bắt đầu" in t for t in texts)
    assert {r["nhom"] for r in rows} == {"CUOC_HOP", "THANH_PHAN"}


def test_meeting_log_visible_to_chair_secretary_admin_only(client, make_user, monkeypatch):
    s = _setup(client, make_user, monkeypatch)
    mid = s["mid"]
    assert client.get(f"/api/v1/meetings/{mid}/audit-logs", headers=s["chair_h"]).status_code == 200
    assert client.get(f"/api/v1/meetings/{mid}/audit-logs", headers=s["admin_h"]).status_code == 200
    _, outsider_h = make_user("ngoai_nk@example.com", "Người Ngoài")
    assert client.get(f"/api/v1/meetings/{mid}/audit-logs", headers=outsider_h).status_code == 403
    # Thành viên (người dự thường) đã bị bỏ ở trên? chưa — ở test này vẫn còn trong cuộc họp
    assert client.get(f"/api/v1/meetings/{mid}/audit-logs", headers=s["member_h"]).status_code == 403


def test_system_log_filters_and_admin_only(client, make_user, monkeypatch):
    s = _setup(client, make_user, monkeypatch)
    assert client.get("/api/v1/admin/audit-logs", headers=s["sec_h"]).status_code == 403

    data = client.get("/api/v1/admin/audit-logs?page=1&page_size=50", headers=s["admin_h"]).get_json()["data"]
    assert data["total"] == 2 and data["nhom"]["THANH_PHAN"] == "Thành phần"
    assert all(r["meeting_title"] == "Họp có nhật ký" for r in data["items"])

    by_group = client.get("/api/v1/admin/audit-logs?nhom=CUOC_HOP&page=1", headers=s["admin_h"]).get_json()["data"]
    assert [r["mo_ta"] for r in by_group["items"]] == ["Tạo cuộc họp"]
    by_text = client.get("/api/v1/admin/audit-logs?q=Thành%20Viên&page=1", headers=s["admin_h"]).get_json()["data"]
    assert by_text["total"] == 1
    by_day = client.get("/api/v1/admin/audit-logs?tu_ngay=2000-01-01&den_ngay=2000-01-02&page=1", headers=s["admin_h"])
    assert by_day.get_json()["data"]["total"] == 0
    assert client.get("/api/v1/admin/audit-logs?tu_ngay=hom-qua&page=1", headers=s["admin_h"]).status_code == 400


def test_logout_logged_for_the_right_person(client, make_user):
    user, headers = make_user("dx_nk@example.com", "Người Đăng Xuất")
    assert client.post("/api/v1/auth/logout", headers=headers).status_code == 200
    row = AuditLog.query.filter_by(hanh_dong="auth.logout_route").one()
    assert row.user_id == user["id"] and row.ten_nguoi == "Người Đăng Xuất" and row.mo_ta == "Đăng xuất"


def test_lock_user_takes_effect_immediately(client, make_user, monkeypatch):
    s = _setup(client, make_user, monkeypatch)
    member_id = s["member"]["id"]
    assert client.get("/api/v1/auth/me", headers=s["member_h"]).status_code == 200

    res = client.patch(f"/api/v1/admin/users/{member_id}", json={"is_active": False}, headers=s["admin_h"])
    assert res.status_code == 200 and res.get_json()["data"]["is_active"] is False
    res = client.get("/api/v1/auth/me", headers=s["member_h"])
    assert res.status_code == 401 and res.get_json()["code"] == "ACCOUNT_LOCKED"

    assert client.patch(f"/api/v1/admin/users/{member_id}", json={"is_active": True}, headers=s["admin_h"]).status_code == 200
    assert client.get("/api/v1/auth/me", headers=s["member_h"]).status_code == 200

    rows = [r.mo_ta for r in AuditLog.query.filter_by(hanh_dong="admin.update_user_route").order_by(AuditLog.id)]
    assert rows == ["Khoá tài khoản: Thành Viên Ký", "Mở khoá tài khoản: Thành Viên Ký"]


def test_admin_cannot_lock_self_or_config_admin_and_non_admin_refused(client, make_user, monkeypatch):
    s = _setup(client, make_user, monkeypatch)
    admin_id = client.get("/api/v1/auth/me", headers=s["admin_h"]).get_json()["data"]["id"]
    assert client.patch(f"/api/v1/admin/users/{admin_id}", json={"is_active": False}, headers=s["admin_h"]).status_code == 400
    sec_id = s["sec"]["id"]
    assert client.patch(f"/api/v1/admin/users/{sec_id}", json={"is_active": False}, headers=s["member_h"]).status_code == 403
    assert client.patch("/api/v1/admin/users/99999", json={"is_active": False}, headers=s["admin_h"]).status_code == 404


def test_list_users_filters(client, make_user, monkeypatch):
    s = _setup(client, make_user, monkeypatch)
    make_user("khach_nk@gmail.test", "Khách Ngoài", is_guest=True)
    client.patch(f"/api/v1/admin/users/{s['member']['id']}", json={"is_active": False}, headers=s["admin_h"])

    def names(qs):
        res = client.get(f"/api/v1/admin/users?{qs}", headers=s["admin_h"])
        assert res.status_code == 200, res.get_json()
        return [u["ho_va_ten"] for u in res.get_json()["data"]["items"]]

    assert names("trang_thai=locked") == ["Thành Viên Ký"]
    assert names("trang_thai=guest") == ["Khách Ngoài"]
    assert names("trang_thai=admin") == ["Quản Trị"]
    assert names("q=tk_nk") == ["Thư Ký Nhật"]
    assert len(names("page_size=100")) == 5
    assert client.get("/api/v1/admin/users", headers=s["sec_h"]).status_code == 403


def test_don_vi_crud_and_move_user(client, make_user, monkeypatch):
    s = _setup(client, make_user, monkeypatch)
    h = s["admin_h"]
    res = client.post("/api/v1/admin/don-vi", json={"ten_don_vi": "  Phòng   Đào tạo "}, headers=h)
    assert res.status_code == 201 and res.get_json()["data"]["ten_don_vi"] == "Phòng Đào tạo"
    dv = res.get_json()["data"]["id"]
    assert client.post("/api/v1/admin/don-vi", json={"ten_don_vi": "phòng đào tạo"}, headers=h).status_code == 400
    assert client.post("/api/v1/admin/don-vi", json={"ten_don_vi": " "}, headers=h).status_code == 400
    assert client.post("/api/v1/admin/don-vi", json={"ten_don_vi": "X"}, headers=s["sec_h"]).status_code == 403

    member_id = s["member"]["id"]
    res = client.patch(f"/api/v1/admin/users/{member_id}", json={"don_vi_id": dv}, headers=h)
    assert res.status_code == 200 and res.get_json()["data"]["don_vi"]["ten_don_vi"] == "Phòng Đào tạo"
    rows = {d["id"]: d for d in client.get("/api/v1/admin/don-vi", headers=h).get_json()["data"]}
    assert rows[dv]["so_nguoi"] == 1

    assert client.delete(f"/api/v1/admin/don-vi/{dv}", headers=h).status_code == 400  # còn người
    res = client.patch(f"/api/v1/admin/don-vi/{dv}", json={"ten_don_vi": "Phòng Đào tạo Sau đại học"}, headers=h)
    assert res.status_code == 200
    client.patch(f"/api/v1/admin/users/{member_id}", json={"don_vi_id": None}, headers=h)
    assert client.delete(f"/api/v1/admin/don-vi/{dv}", headers=h).status_code == 200
    assert db.session.get(DonVi, dv) is None

    texts = [r.mo_ta for r in AuditLog.query.filter_by(nhom="QUAN_TRI").order_by(AuditLog.id)]
    assert "Thêm đơn vị: Phòng Đào tạo" in texts
    assert "Xoá đơn vị: Phòng Đào tạo Sau đại học" in texts


def test_overview(client, make_user, monkeypatch):
    s = _setup(client, make_user, monkeypatch)
    assert client.get("/api/v1/admin/overview", headers=s["sec_h"]).status_code == 403
    data = client.get("/api/v1/admin/overview", headers=s["admin_h"]).get_json()["data"]
    assert data["nguoi_dung"]["tong"] == 4 and data["nguoi_dung"]["quan_tri"] == 1
    assert data["cuoc_hop"]["tong"] == 1
    assert data["thao_tac_hom_nay"] == 2 and len(data["gan_day"]) == 2
    assert {d["key"] for d in data["dich_vu"]} == {"mail", "push", "ai", "google"}


def test_audit_failure_never_breaks_the_action(client, make_user, monkeypatch):
    import app.services.auditLog as audit

    def boom(*a, **k):
        raise RuntimeError("nhật ký hỏng")

    monkeypatch.setattr(audit, "_write", boom)
    _, sec_h = make_user("tk2_nk@example.com", "Thư Ký 2")
    chair, _ = make_user("ct2_nk@example.com", "Chủ Trì 2")
    res = client.post(
        "/api/v1/meetings",
        json={"tieu_de": "Vẫn tạo được", "thoi_gian_bat_dau": "2026-08-20T09:00:00", "chu_tri_user_id": chair["id"]},
        headers=sec_h,
    )
    assert res.status_code == 201
    assert AuditLog.query.count() == 0


def test_participant_title_set_clear_and_used_in_exports(client, make_user, monkeypatch):
    s = _setup(client, make_user, monkeypatch)
    mid, pid = s["mid"], s["pid"]
    url = f"/api/v1/meetings/{mid}/participants/{pid}/title"
    # Thành viên thường không đặt được
    assert client.put(url, json={"chuc_danh": "Trưởng khoa"}, headers=s["member_h"]).status_code == 403
    res = client.put(url, json={"chuc_danh": "  Trưởng   khoa CNTT "}, headers=s["sec_h"])
    assert res.status_code == 200 and res.get_json()["data"]["chuc_danh"] == "Trưởng khoa CNTT"
    rows = client.get(f"/api/v1/meetings/{mid}/participants", headers=s["member_h"]).get_json()["data"]
    assert {r["id"]: r["chuc_danh"] for r in rows}[pid] == "Trưởng khoa CNTT"
    assert client.put(url, json={"chuc_danh": "x" * 151}, headers=s["sec_h"]).status_code == 400
    assert AuditLog.query.filter_by(hanh_dong="meeting_participant.title_route").first().mo_ta == (
        "Đặt chức danh trong cuộc họp: Thành Viên Ký"
    )

    # Biên bản: cột "Chức vụ/ Đơn vị" lấy chức danh của người CÓ MẶT
    from app.models.MeetingParticipant import MeetingParticipant
    from app.services.minutesEditor import _header_blocks, _meeting_info, _people
    from app.models.Meeting import Meeting

    p = db.session.get(MeetingParticipant, pid)
    p.attendance_status = "CO_MAT"
    db.session.commit()
    meeting = db.session.get(Meeting, mid)
    people = _people(mid)
    table = next(t for loai, t, _ in _header_blocks(meeting, people, _meeting_info(meeting, people)) if t.startswith("| Stt"))
    assert "| Thành Viên Ký | Trưởng khoa CNTT |" in table

    # Excel điểm danh có cột Chức danh
    import io

    from openpyxl import load_workbook

    res = client.get(f"/api/v1/meetings/{mid}/attendance/export", headers=s["sec_h"])
    assert res.status_code == 200, res.get_data(as_text=True)[:200]
    ws = load_workbook(io.BytesIO(res.data)).active
    values = [c.value for row in ws.iter_rows() for c in row]
    assert "Chức danh" in values and "Trưởng khoa CNTT" in values

    # Rỗng = xoá
    res = client.put(url, json={"chuc_danh": ""}, headers=s["chair_h"])
    assert res.status_code == 200 and res.get_json()["data"]["chuc_danh"] is None


def test_add_participant_with_title(client, make_user, monkeypatch):
    s = _setup(client, make_user, monkeypatch)
    extra, _ = make_user("them_cd@example.com", "Người Có Chức Danh")
    res = client.post(
        f"/api/v1/meetings/{s['mid']}/participants",
        json={"user_id": extra["id"], "role": "THANH_VIEN", "chuc_danh": "Đại diện Phòng Đào tạo"},
        headers=s["sec_h"],
    )
    assert res.status_code == 201 and res.get_json()["data"]["chuc_danh"] == "Đại diện Phòng Đào tạo"


def _docx_text(data):
    import io

    from docx import Document

    doc = Document(io.BytesIO(data))
    parts = [p.text for p in doc.paragraphs]
    for t in doc.tables:
        for row in t.rows:
            for cell in row.cells:
                parts.extend(p.text for p in cell.paragraphs)
    return "\n".join(parts)


def test_invitation_template_save_and_used_in_letter_and_email(client, make_user, monkeypatch):
    s = _setup(client, make_user, monkeypatch)
    h = s["admin_h"]
    assert client.get("/api/v1/admin/invitation-template", headers=s["sec_h"]).status_code == 403
    data = client.get("/api/v1/admin/invitation-template", headers=h).get_json()["data"]
    assert data["value"]["co_quan"] == "TRƯỜNG ĐẠI HỌC BÌNH DƯƠNG" and "tieu_de" in data["placeholders"]

    res = client.put(
        "/api/v1/admin/invitation-template",
        json={
            "don_vi": "PHÒNG TỔNG HỢP",
            "ky_hieu": "GM-PTH",
            "chuc_vu_ky": "TL. HIỆU TRƯỞNG",
            "nguoi_ky": "Phạm Văn Ký",
            "co_quan": "   ",  # trống mà không được trống → giữ mặc định
            "loi_moi_thu": 'Kính mời dự "{tieu_de}" do {chu_tri} chủ trì.',
            "khoa_la": "bỏ qua",
        },
        headers=h,
    )
    assert res.status_code == 200, res.get_json()
    value = res.get_json()["data"]["value"]
    assert value["co_quan"] == "TRƯỜNG ĐẠI HỌC BÌNH DƯƠNG" and value["don_vi"] == "PHÒNG TỔNG HỢP"
    assert "khoa_la" not in value
    assert client.put("/api/v1/admin/invitation-template", json={"ky_hieu": "x" * 41}, headers=h).status_code == 400
    assert AuditLog.query.filter_by(hanh_dong="admin.save_invitation_template_route").count() == 1

    # Giấy mời chung (Thư ký) — Word
    client.put(f"/api/v1/meetings/{s['mid']}/participants/{s['pid']}/title", json={"chuc_danh": "Trưởng khoa"}, headers=s["sec_h"])
    res = client.get(f"/api/v1/meetings/{s['mid']}/invitation?format=docx", headers=s["sec_h"])
    assert res.status_code == 200 and res.mimetype.endswith("wordprocessingml.document")
    text = _docx_text(res.data)
    for want in ("GIẤY MỜI", "PHÒNG TỔNG HỢP", "/GM-PTH", "V/v Họp có nhật ký", "TL. HIỆU TRƯỞNG", "Phạm Văn Ký",
                 "Thành Viên Ký – Trưởng khoa", "Chủ Trì Ký", "Kính gửi:"):
        assert want in text, want

    # Người dự thường: chỉ bản riêng của mình
    res = client.get(f"/api/v1/meetings/{s['mid']}/invitation?format=docx", headers=s["member_h"])
    assert res.status_code == 200 and "Ông/Bà Thành Viên Ký – Trưởng khoa" in _docx_text(res.data)
    other_pid = next(
        p["id"] for p in client.get(f"/api/v1/meetings/{s['mid']}/participants", headers=s["sec_h"]).get_json()["data"]
        if p["id"] != s["pid"]
    )
    assert client.get(f"/api/v1/meetings/{s['mid']}/invitation?participant_id={other_pid}", headers=s["member_h"]).status_code == 403
    _, outsider_h = make_user("ngoai_gm@example.com", "Người Ngoài GM")
    assert client.get(f"/api/v1/meetings/{s['mid']}/invitation", headers=outsider_h).status_code == 403

    # Thư điện tử mời họp dùng câu mời đã sửa
    from app.models.Meeting import Meeting
    from app.models.MeetingParticipant import MeetingParticipant
    from app.services.meetingMail import invitation_email

    meeting = db.session.get(Meeting, s["mid"])
    html, plain, _ = invitation_email(meeting, db.session.get(MeetingParticipant, s["pid"]))
    assert 'Kính mời dự "Họp có nhật ký" do Chủ Trì Ký chủ trì.' in plain

    # Xem thử mẫu chưa lưu (Word) — chỉ quản trị viên
    res = client.post("/api/v1/admin/invitation-template/preview?format=docx", json={"don_vi": "BAN THỬ"}, headers=h)
    assert res.status_code == 200 and "BAN THỬ" in _docx_text(res.data)
    assert client.post("/api/v1/admin/invitation-template/preview?format=docx", json={}, headers=s["sec_h"]).status_code == 403
