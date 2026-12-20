"""Smoke test mức HTTP cho luồng chỉ định + chuyển giao Thư ký (ràng buộc chi tiết đã có test
riêng ở tests/services/test_meetingParticipant.py)."""


def _create_meeting(client, headers, chair_id, thu_ky_user_ids=None):
    payload = {
        "tieu_de": "Họp HTTP",
        "thoi_gian_bat_dau": "2026-08-20T09:00:00",
        "chu_tri_user_id": chair_id,
    }
    if thu_ky_user_ids is not None:
        payload["thu_ky_user_ids"] = thu_ky_user_ids
    res = client.post("/api/v1/meetings", json=payload, headers=headers)
    assert res.status_code == 201, res.get_json()
    return res.get_json()["data"]["id"]


def _participants_by_user(client, meeting_id, headers):
    res = client.get(f"/api/v1/meetings/{meeting_id}/participants", headers=headers)
    assert res.status_code == 200, res.get_json()
    return {p["user_id"]: p for p in res.get_json()["data"]}


def test_create_with_appointed_secretary(client, make_user):
    creator, creator_h = make_user("creator_http@example.com")
    chair, _ = make_user("chair_http@example.com")
    secretary, secretary_h = make_user("secretary_http@example.com")

    meeting_id = _create_meeting(client, creator_h, chair["id"], [secretary["id"]])

    by_user = _participants_by_user(client, meeting_id, secretary_h)
    assert by_user[secretary["id"]]["roles"] == ["THU_KY"]
    # Người tạo lùi về Thành viên nhưng VẪN ở trong danh sách — nếu bị bỏ hẳn ra thì cuộc họp vừa
    # lập biến mất khỏi màn hình của chính họ (danh sách lọc theo participant, không theo created_by).
    assert by_user[creator["id"]]["roles"] == ["THANH_VIEN"]


def test_hand_over_secretary_role_over_http(client, make_user):
    creator, creator_h = make_user("creator_ho@example.com")
    chair, chair_h = make_user("chair_ho@example.com")
    successor, _ = make_user("successor_ho@example.com")

    meeting_id = _create_meeting(client, creator_h, chair["id"])
    by_user = _participants_by_user(client, meeting_id, creator_h)

    # Không bỏ được vai Thư ký — cuộc họp luôn có đúng một Thư ký
    res = client.delete(
        f"/api/v1/meetings/{meeting_id}/participants/{by_user[creator['id']]['id']}/roles/THU_KY",
        headers=creator_h,
    )
    assert res.status_code == 400
    assert "luôn phải có một Thư ký" in res.get_json()["message"]

    # Thêm thẳng một Thư ký thứ hai: bị chặn
    res = client.post(
        f"/api/v1/meetings/{meeting_id}/participants",
        json={"user_id": successor["id"], "role": "THU_KY"},
        headers=creator_h,
    )
    assert res.status_code == 400

    # Đúng cách: thêm làm Thành viên, rồi CHỦ TRÌ giao vai Thư ký
    res = client.post(
        f"/api/v1/meetings/{meeting_id}/participants",
        json={"user_id": successor["id"], "role": "THANH_VIEN"},
        headers=creator_h,
    )
    assert res.status_code == 201, res.get_json()
    pid = res.get_json()["data"]["id"]
    url = f"/api/v1/meetings/{meeting_id}/participants/{pid}/roles/THU_KY"
    assert client.put(url, headers=creator_h).status_code == 403  # Thư ký tự đổi: không được
    res = client.put(url, headers=chair_h)
    assert res.status_code == 200, res.get_json()
    assert "THU_KY" in res.get_json()["data"]["roles"]
    by_user = _participants_by_user(client, meeting_id, chair_h)
    assert by_user[creator["id"]]["roles"] == ["THANH_VIEN"]


def test_create_meeting_rejects_two_secretaries(client, make_user):
    _, creator_h = make_user("creator_2tk@example.com")
    chair, _ = make_user("chair_2tk@example.com")
    a, _ = make_user("tk_a@example.com")
    b, _ = make_user("tk_b@example.com")
    res = client.post(
        "/api/v1/meetings",
        json={"tieu_de": "Hai thư ký", "thoi_gian_bat_dau": "2026-08-20T09:00:00",
              "chu_tri_user_id": chair["id"], "thu_ky_user_ids": [a["id"], b["id"]]},
        headers=creator_h,
    )
    assert res.status_code == 400
