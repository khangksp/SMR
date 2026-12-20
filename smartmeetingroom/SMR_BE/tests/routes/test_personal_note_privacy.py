"""Ghi chú cá nhân (chữ + ghim trên tài liệu) và nét vẽ trên PDF là RIÊNG từng người: người khác cùng
cuộc họp — kể cả Chủ trì, Thư ký — không xem, sửa, xoá hay ghi đè được; người ngoài cuộc họp bị chặn."""

import io

PEN = {"tool": "pen", "color": "#DC2626", "width": 0.004, "points": [[0.1, 0.2], [0.3, 0.4]]}
MARK = {"tool": "highlighter", "color": "#FACC15", "width": 0.02, "points": [[0.2, 0.6], [0.7, 0.6]]}


def _setup(client, make_user):
    sec, sec_h = make_user("privacy_sec@example.com", "Thư Ký")
    chair, chair_h = make_user("privacy_chair@example.com", "Chủ Trì")
    member, member_h = make_user("privacy_member@example.com", "Thành Viên")
    _, out_h = make_user("privacy_out@example.com", "Người Ngoài")
    mid = client.post(
        "/api/v1/meetings",
        json={"tieu_de": "Họp riêng tư ghi chú", "thoi_gian_bat_dau": "2026-08-20T09:00:00", "chu_tri_user_id": chair["id"]},
        headers=sec_h,
    ).get_json()["data"]["id"]
    res = client.post(
        f"/api/v1/meetings/{mid}/participants", json={"user_id": member["id"], "role": "THANH_VIEN"}, headers=sec_h
    )
    assert res.status_code == 201, res.get_json()
    did = client.post(
        f"/api/v1/meetings/{mid}/documents",
        data={"tieu_de": "Tờ trình", "file": (io.BytesIO(b"%PDF-1.4"), "to_trinh.pdf")},
        headers=sec_h,
        content_type="multipart/form-data",
    ).get_json()["data"]["id"]
    return mid, did, {"sec": sec_h, "chair": chair_h, "member": member_h, "out": out_h}


def _member_writes(client, mid, did, h):
    """Thành viên viết 1 ghi chú chung, 1 ghi chú ghim trên trang 1 của tài liệu và vẽ 2 nét lên trang 1."""
    general = client.post(f"/api/v1/meetings/{mid}/notes", json={"noi_dung": "BI MAT: ghi chu chung"}, headers=h)
    pinned = client.post(
        f"/api/v1/meetings/{mid}/notes",
        json={"noi_dung": "BI MAT: ghim trang 1", "document_id": did, "page_number": 1, "pos_x": 0.4, "pos_y": 0.3},
        headers=h,
    )
    assert general.status_code == 201, general.get_json()
    assert pinned.status_code == 201, pinned.get_json()
    ink = client.put(f"/api/v1/meetings/{mid}/documents/{did}/ink/1", json={"strokes": [PEN, MARK]}, headers=h)
    assert ink.status_code == 200, ink.get_json()
    return general.get_json()["data"]["id"], pinned.get_json()["data"]["id"]


def _texts(resp):
    assert resp.status_code == 200, resp.get_json()
    return [n["noi_dung"] for n in resp.get_json()["data"]]


def test_member_notes_and_ink_are_invisible_to_chair_and_secretary(client, make_user):
    mid, did, h = _setup(client, make_user)
    _member_writes(client, mid, did, h["member"])

    # chính người viết thấy đủ
    assert sorted(_texts(client.get(f"/api/v1/meetings/{mid}/notes", headers=h["member"]))) == [
        "BI MAT: ghi chu chung",
        "BI MAT: ghim trang 1",
    ]
    mine_ink = client.get(f"/api/v1/meetings/{mid}/documents/{did}/ink", headers=h["member"]).get_json()["data"]
    assert len(mine_ink) == 1 and len(mine_ink[0]["strokes"]) == 2

    # Chủ trì, Thư ký: danh sách ghi chú (cả lọc theo tài liệu) và nét vẽ đều KHÔNG có gì của thành viên
    for who in ("chair", "sec"):
        assert _texts(client.get(f"/api/v1/meetings/{mid}/notes", headers=h[who])) == [], who
        assert _texts(client.get(f"/api/v1/meetings/{mid}/notes?document_id={did}", headers=h[who])) == [], who
        ink = client.get(f"/api/v1/meetings/{mid}/documents/{did}/ink", headers=h[who])
        assert ink.status_code == 200 and ink.get_json()["data"] == [], who


def test_others_cannot_edit_or_delete_a_member_note(client, make_user):
    mid, did, h = _setup(client, make_user)
    general_id, pinned_id = _member_writes(client, mid, did, h["member"])

    for who in ("chair", "sec", "out"):
        for nid in (general_id, pinned_id):
            put = client.put(f"/api/v1/meetings/{mid}/notes/{nid}", json={"noi_dung": "bi sua"}, headers=h[who])
            assert put.status_code == 404, (who, put.get_json())
            assert "bi sua" not in str(put.get_json())  # không trả lại nội dung ghi chú của người khác
            dele = client.delete(f"/api/v1/meetings/{mid}/notes/{nid}", headers=h[who])
            assert dele.status_code == 404, (who, dele.get_json())

    # ghi chú của thành viên còn nguyên
    assert sorted(_texts(client.get(f"/api/v1/meetings/{mid}/notes", headers=h["member"]))) == [
        "BI MAT: ghi chu chung",
        "BI MAT: ghim trang 1",
    ]


def test_others_saving_ink_only_touch_their_own_layer(client, make_user):
    mid, did, h = _setup(client, make_user)
    _member_writes(client, mid, did, h["member"])
    url = f"/api/v1/meetings/{mid}/documents/{did}/ink"

    # Chủ trì "xoá" rồi vẽ lên trang 1: chỉ đụng lớp nét của CHÍNH Chủ trì
    assert client.put(f"{url}/1", json={"strokes": []}, headers=h["chair"]).status_code == 200
    assert client.put(f"{url}/1", json={"strokes": [MARK]}, headers=h["chair"]).status_code == 200

    member_ink = client.get(url, headers=h["member"]).get_json()["data"]
    assert len(member_ink) == 1 and len(member_ink[0]["strokes"]) == 2  # nét của thành viên còn nguyên
    chair_ink = client.get(url, headers=h["chair"]).get_json()["data"]
    assert len(chair_ink) == 1 and chair_ink[0]["strokes"][0]["tool"] == "highlighter"
    assert client.get(url, headers=h["sec"]).get_json()["data"] == []  # Thư ký không thấy nét của ai


def test_outsider_is_refused_everything(client, make_user):
    mid, did, h = _setup(client, make_user)
    _member_writes(client, mid, did, h["member"])
    assert client.get(f"/api/v1/meetings/{mid}/notes", headers=h["out"]).status_code == 403
    assert client.get(f"/api/v1/meetings/{mid}/notes?document_id={did}", headers=h["out"]).status_code == 403
    assert client.get(f"/api/v1/meetings/{mid}/documents/{did}/ink", headers=h["out"]).status_code in (400, 403)
    put = client.put(f"/api/v1/meetings/{mid}/documents/{did}/ink/1", json={"strokes": [PEN]}, headers=h["out"])
    assert put.status_code in (400, 403)
    # không đăng nhập: bị chặn
    assert client.get(f"/api/v1/meetings/{mid}/notes").status_code == 401
    assert client.get(f"/api/v1/meetings/{mid}/documents/{did}/ink").status_code == 401


def test_note_cannot_point_at_a_document_of_another_meeting(client, make_user):
    """Ghi chú chỉ gắn được vào tài liệu của chính cuộc họp đó."""
    mid, did, h = _setup(client, make_user)
    chair2, _ = make_user("privacy_chair2@example.com", "Chủ Trì 2")
    other = client.post(
        "/api/v1/meetings",
        json={"tieu_de": "Họp khác", "thoi_gian_bat_dau": "2026-08-21T09:00:00", "chu_tri_user_id": chair2["id"]},
        headers=h["member"],
    ).get_json()["data"]["id"]
    # thành viên ở cả 2 cuộc họp, nhưng đem tài liệu của cuộc họp 1 gắn vào ghi chú của cuộc họp 2 → bị từ chối
    resp = client.post(f"/api/v1/meetings/{other}/notes", json={"noi_dung": "x", "document_id": did, "page_number": 1}, headers=h["member"])
    assert resp.status_code == 400 and "không thuộc cuộc họp" in resp.get_json()["message"]
    resp = client.post(f"/api/v1/meetings/{other}/notes", json={"noi_dung": "x", "document_id": 999999}, headers=h["member"])
    assert resp.status_code == 400
    # đúng cuộc họp thì được
    resp = client.post(f"/api/v1/meetings/{mid}/notes", json={"noi_dung": "x", "document_id": did, "page_number": 1}, headers=h["member"])
    assert resp.status_code == 201, resp.get_json()
