"""Nét vẽ tay / tô sáng trên trang PDF (app): riêng từng người, lưu theo trang, gắn phiên bản tài liệu."""

import io

from app.models import db


def _setup(client, make_user):
    sec, sec_h = make_user(email="ink_sec@example.com")
    chair, chair_h = make_user(email="ink_chair@example.com")
    outsider, out_h = make_user(email="ink_out@example.com")
    mid = client.post(
        "/api/v1/meetings",
        json={"tieu_de": "Họp có tài liệu vẽ", "thoi_gian_bat_dau": "2026-08-20T09:00:00", "chu_tri_user_id": chair["id"]},
        headers=sec_h,
    ).get_json()["data"]["id"]
    did = client.post(
        f"/api/v1/meetings/{mid}/documents",
        data={"tieu_de": "Tờ trình", "file": (io.BytesIO(b"%PDF-1.4"), "to_trinh.pdf")},
        headers=sec_h,
        content_type="multipart/form-data",
    ).get_json()["data"]["id"]
    return mid, did, sec_h, chair_h, out_h


PEN = {"tool": "pen", "color": "#dc2626", "width": 0.004, "points": [[0.1, 0.2], [0.123456, 0.3]]}
MARK = {"tool": "highlighter", "color": "#FACC15", "width": 0.02, "points": [[0.1, 0.5], [0.6, 0.5]]}


def test_ink_saved_per_page_and_private(client, make_user):
    mid, did, sec_h, chair_h, out_h = _setup(client, make_user)
    url = f"/api/v1/meetings/{mid}/documents/{did}/ink"
    resp = client.put(f"{url}/2", json={"strokes": [PEN, MARK]}, headers=chair_h)
    assert resp.status_code == 200, resp.get_json()
    page = resp.get_json()["data"]
    assert page["page_number"] == 2 and len(page["strokes"]) == 2
    assert page["strokes"][0]["color"] == "#DC2626" and page["strokes"][0]["points"][1] == [0.1235, 0.3]

    mine = client.get(url, headers=chair_h).get_json()["data"]
    assert [p["page_number"] for p in mine] == [2]
    assert client.get(url, headers=sec_h).get_json()["data"] == []  # người khác không thấy nét của mình
    assert client.get(url, headers=out_h).status_code in (400, 403)  # không thuộc cuộc họp

    # ghi đè cả trang, rỗng = xoá
    client.put(f"{url}/2", json={"strokes": [MARK]}, headers=chair_h)
    assert len(client.get(url, headers=chair_h).get_json()["data"][0]["strokes"]) == 1
    client.put(f"{url}/2", json={"strokes": []}, headers=chair_h)
    assert client.get(url, headers=chair_h).get_json()["data"] == []


def test_ink_validation(client, make_user):
    mid, did, sec_h, chair_h, _ = _setup(client, make_user)
    url = f"/api/v1/meetings/{mid}/documents/{did}/ink/1"
    assert client.put(url, json={"strokes": [{**PEN, "tool": "laser"}]}, headers=chair_h).status_code == 400
    assert client.put(url, json={"strokes": [{**PEN, "color": "red"}]}, headers=chair_h).status_code == 400
    assert client.put(url, json={"strokes": [{**PEN, "points": [[2, 0.5]]}]}, headers=chair_h).status_code == 400
    assert client.put(url, json={"strokes": "abc"}, headers=chair_h).status_code == 400
    assert client.put(f"/api/v1/meetings/{mid}/documents/999999/ink/1", json={"strokes": [PEN]}, headers=chair_h).status_code == 404


def test_ink_follows_document_version(client, make_user):
    """Thư ký tải phiên bản mới → nét vẽ trên bản cũ không đè lên trang mới."""
    from app.models.Document.document import Document

    mid, did, sec_h, chair_h, _ = _setup(client, make_user)
    url = f"/api/v1/meetings/{mid}/documents/{did}/ink"
    client.put(f"{url}/1", json={"strokes": [PEN]}, headers=chair_h)
    doc = db.session.get(Document, did)
    doc.version = doc.version + 1
    db.session.commit()
    assert client.get(url, headers=chair_h).get_json()["data"] == []
