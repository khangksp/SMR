def test_create_meeting_assigns_roles(client, make_user):
    secretary, secretary_headers = make_user(email="secretary@example.com")
    chair, _ = make_user(email="chair@example.com")

    resp = client.post(
        "/api/v1/meetings",
        json={
            "tieu_de": "Họp giao ban",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair["id"],
        },
        headers=secretary_headers,
    )
    assert resp.status_code == 201
    meeting = resp.get_json()["data"]
    assert meeting["trang_thai"] == "DANG_CHUAN_BI_TAI_LIEU"

    resp = client.get(f"/api/v1/meetings/{meeting['id']}/participants", headers=secretary_headers)
    roles = {p["user_id"]: p["roles"] for p in resp.get_json()["data"]}
    assert roles[secretary["id"]] == ["THU_KY"]
    assert roles[chair["id"]] == ["CHU_TRI"]


def test_create_meeting_self_as_chair_keeps_both_roles(client, make_user):
    secretary, secretary_headers = make_user(email="secretary_self@example.com")

    resp = client.post(
        "/api/v1/meetings",
        json={
            "tieu_de": "Họp tự chủ trì",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": secretary["id"],
        },
        headers=secretary_headers,
    )
    meeting_id = resp.get_json()["data"]["id"]

    resp = client.get(f"/api/v1/meetings/{meeting_id}/participants", headers=secretary_headers)
    roles = {p["user_id"]: set(p["roles"]) for p in resp.get_json()["data"]}
    assert roles[secretary["id"]] == {"CHU_TRI", "THU_KY"}

    # Vẫn phải sửa được cuộc họp (cần THU_KY) dù đã tự chọn mình làm CHU_TRI trước.
    resp = client.put(
        f"/api/v1/meetings/{meeting_id}", json={"tieu_de": "Đổi tên"}, headers=secretary_headers
    )
    assert resp.status_code == 200


def test_non_secretary_cannot_update_meeting(client, make_user):
    secretary, secretary_headers = make_user(email="secretary2@example.com")
    chair, chair_headers = make_user(email="chair2@example.com")

    resp = client.post(
        "/api/v1/meetings",
        json={
            "tieu_de": "Họp X",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair["id"],
        },
        headers=secretary_headers,
    )
    meeting_id = resp.get_json()["data"]["id"]

    resp = client.put(
        f"/api/v1/meetings/{meeting_id}", json={"tieu_de": "Đổi tên"}, headers=chair_headers
    )
    assert resp.status_code == 403
    assert resp.get_json()["code"] == "ROLE_NOT_ALLOWED"


def test_create_meeting_requires_chair(client, make_user):
    _, headers = make_user(email="secretary3@example.com")

    resp = client.post(
        "/api/v1/meetings",
        json={"tieu_de": "Thiếu chủ trì", "thoi_gian_bat_dau": "2026-08-20T09:00:00"},
        headers=headers,
    )
    assert resp.status_code == 400


def test_guest_cannot_create_meeting(client, make_user):
    guest, guest_headers = make_user(email="guest_creator@gmail.com", is_guest=True)

    resp = client.post(
        "/api/v1/meetings",
        json={
            "tieu_de": "Họp do khách tạo",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": guest["id"],
        },
        headers=guest_headers,
    )
    assert resp.status_code == 403
    assert resp.get_json()["code"] == "GUEST_NOT_ALLOWED"


def test_list_meetings_pagination_and_filters(client, make_user):
    secretary, headers = make_user("thuky_page@example.com")
    chair, _ = make_user("chutri_page@example.com")
    for i in range(5):
        resp = client.post(
            "/api/v1/meetings",
            json={
                "tieu_de": f"Họp {i}",
                "thoi_gian_bat_dau": f"2026-09-{10 + i:02d}T09:00:00Z",
                "chu_tri_user_id": chair["id"],
            },
            headers=headers,
        )
        assert resp.status_code == 201

    # không có page -> mảng như cũ
    resp = client.get("/api/v1/meetings", headers=headers)
    assert isinstance(resp.get_json()["data"], list) and len(resp.get_json()["data"]) == 5

    # có page -> envelope, mới nhất trước
    resp = client.get("/api/v1/meetings?page=1&page_size=2", headers=headers)
    body = resp.get_json()["data"]
    assert body["total"] == 5 and body["has_next"] is True and len(body["items"]) == 2
    assert body["items"][0]["tieu_de"] == "Họp 4"
    resp = client.get("/api/v1/meetings?page=3&page_size=2", headers=headers)
    body = resp.get_json()["data"]
    assert body["has_next"] is False and len(body["items"]) == 1

    # lọc theo khoảng thời gian (from/to) + status
    resp = client.get("/api/v1/meetings?from=2026-09-11T00:00:00Z&to=2026-09-13T23:59:59Z", headers=headers)
    assert [m["tieu_de"] for m in resp.get_json()["data"]] == ["Họp 3", "Họp 2", "Họp 1"]
    resp = client.get("/api/v1/meetings?status=DA_KET_THUC", headers=headers)
    assert resp.get_json()["data"] == []
    resp = client.get("/api/v1/meetings?status=KHONG_CO", headers=headers)
    assert resp.status_code == 400


def test_error_responses_carry_machine_readable_code(client, make_user):
    """Mọi response lỗi phải có `code` (helpers/errors.py) để client switch thay vì so chuỗi."""
    _user, headers = make_user("code_user@example.com")

    resp = client.get("/api/v1/meetings/999999", headers=headers)
    assert resp.status_code == 404
    assert resp.get_json()["code"] == "MEETING_NOT_FOUND"

    resp = client.post("/api/v1/meetings", json={}, headers=headers)
    assert resp.status_code == 400
    assert resp.get_json()["code"] == "VALIDATION_ERROR"

    resp = client.get("/api/v1/meetings")
    assert resp.status_code == 401
    assert resp.get_json()["code"] == "TOKEN_MISSING"


def test_meeting_without_documents_can_send_invitations_and_start(client, make_user):
    """Họp không có tài liệu: Thư ký gửi thư mời ngay → Đã lên lịch → Chủ trì bắt đầu được."""
    _, sec_h = make_user("thuky_notl@example.com", "Thư Ký")
    chair, chair_h = make_user("chutri_notl@example.com", "Chủ Trì")
    mid = client.post(
        "/api/v1/meetings",
        json={"tieu_de": "Họp trao đổi", "thoi_gian_bat_dau": "2026-08-20T09:00:00", "chu_tri_user_id": chair["id"]},
        headers=sec_h,
    ).get_json()["data"]["id"]
    assert client.post(f"/api/v1/meetings/{mid}/start", headers=chair_h).status_code == 400  # chưa gửi thư mời

    resp = client.post(f"/api/v1/meetings/{mid}/send-invitations", headers=sec_h)
    assert resp.status_code == 200 and resp.get_json()["data"]["trang_thai"] == "DA_LEN_LICH"
    assert client.post(f"/api/v1/meetings/{mid}/send-invitations", headers=sec_h).status_code == 400  # không gửi 2 lần
    assert client.post(f"/api/v1/meetings/{mid}/start", headers=chair_h).status_code == 200


def test_send_invitations_refused_when_meeting_has_documents_or_wrong_role(client, make_user):
    import io

    _, sec_h = make_user("thuky_cotl@example.com", "Thư Ký")
    chair, _ = make_user("chutri_cotl@example.com", "Chủ Trì")
    _, member_h = make_user("tv_cotl@example.com", "Thành Viên")
    mid = client.post(
        "/api/v1/meetings",
        json={"tieu_de": "Họp có tài liệu", "thoi_gian_bat_dau": "2099-01-01T09:00:00".replace("2099", "2026"),
              "chu_tri_user_id": chair["id"]},
        headers=sec_h,
    ).get_json()["data"]["id"]
    assert client.post(f"/api/v1/meetings/{mid}/send-invitations", headers=member_h).status_code in (400, 403)
    up = client.post(
        f"/api/v1/meetings/{mid}/documents",
        data={"tieu_de": "Tờ trình", "file": (io.BytesIO(b"%PDF-1.4 test"), "to-trinh.pdf")},
        headers=sec_h,
        content_type="multipart/form-data",
    )
    assert up.status_code in (200, 201), up.get_json()
    resp = client.post(f"/api/v1/meetings/{mid}/send-invitations", headers=sec_h)
    assert resp.status_code == 400 and "tài liệu" in resp.get_json()["message"]


def test_create_meeting_marked_without_documents_is_scheduled_immediately(client, make_user):
    """Chọn 'Không có tài liệu' lúc lập: không đặt hạn tài liệu, gửi thư mời ngay → Đã lên lịch."""
    _, sec_h = make_user("thuky_khongtl@example.com", "Thư Ký")
    chair, chair_h = make_user("chutri_khongtl@example.com", "Chủ Trì")
    resp = client.post(
        "/api/v1/meetings",
        json={"tieu_de": "Họp trao đổi nhanh", "thoi_gian_bat_dau": "2026-08-20T09:00:00",
              "chu_tri_user_id": chair["id"], "khong_co_tai_lieu": True},
        headers=sec_h,
    )
    data = resp.get_json()["data"]
    assert resp.status_code == 201 and data["trang_thai"] == "DA_LEN_LICH"
    assert data["han_nop_tai_lieu"] is None and data["han_duyet_tai_lieu"] is None
    assert client.post(f"/api/v1/meetings/{data['id']}/start", headers=chair_h).status_code == 200


def test_list_meetings_carries_my_part(client, make_user):
    """GET /meetings (không phân trang) kèm `toi` của người xem: vai trò + phản hồi thư mời (app dựng lịch họp)."""
    secretary, sec_h = make_user(email="sec_toi@example.com")
    chair, chair_h = make_user(email="chair_toi@example.com")
    mid = client.post(
        "/api/v1/meetings",
        json={"tieu_de": "Họp có phần của tôi", "thoi_gian_bat_dau": "2026-08-20T09:00:00", "chu_tri_user_id": chair["id"]},
        headers=sec_h,
    ).get_json()["data"]["id"]
    mine = {m["id"]: m["toi"] for m in client.get("/api/v1/meetings", headers=chair_h).get_json()["data"]}
    assert mine[mid]["vai_tro"] == ["CHU_TRI"] and mine[mid]["phan_hoi"] == "CHO_PHAN_HOI"
    assert mine[mid]["hinh_thuc"] == "TRUC_TIEP" and mine[mid]["diem_danh"] == "CHUA_DIEM_DANH"
    sec = {m["id"]: m["toi"] for m in client.get("/api/v1/meetings", headers=sec_h).get_json()["data"]}
    assert sec[mid]["vai_tro"] == ["THU_KY"]
