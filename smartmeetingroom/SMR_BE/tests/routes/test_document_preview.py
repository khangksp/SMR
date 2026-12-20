"""Xem tài liệu ngay trong phiên họp (dạng sách) + "ai đang đọc" để nhân vật 3D cầm sách."""

import io

from tests.routes.test_personal_note_privacy import _setup


def test_preview_pdf_is_sent_inline_for_participants_only(client, make_user):
    mid, did, h = _setup(client, make_user)
    res = client.get(f"/api/v1/meetings/{mid}/documents/{did}/preview", headers=h["member"])
    assert res.status_code == 200
    assert res.mimetype == "application/pdf"
    assert res.data.startswith(b"%PDF")
    # người ngoài cuộc họp không xem được
    assert client.get(f"/api/v1/meetings/{mid}/documents/{did}/preview", headers=h["out"]).status_code in (400, 403, 404)


def test_preview_word_is_converted_once_and_cached(client, make_user, monkeypatch):
    import app.services.minutesExport as me

    calls = []

    def fake_convert(data, src_ext=".docx"):
        calls.append(src_ext)
        return b"%PDF-1.4 fake"

    monkeypatch.setattr(me, "docx_to_pdf", fake_convert)
    mid, _, h = _setup(client, make_user)
    did = client.post(
        f"/api/v1/meetings/{mid}/documents",
        data={"tieu_de": "HDSD", "file": (io.BytesIO(b"PK\x03\x04 docx"), "hdsd.docx")},
        headers=h["sec"],
        content_type="multipart/form-data",
    ).get_json()["data"]["id"]

    url = f"/api/v1/meetings/{mid}/documents/{did}/preview"
    first = client.get(url, headers=h["member"])
    second = client.get(url, headers=h["chair"])
    assert first.status_code == 200 and second.status_code == 200
    assert first.data.startswith(b"%PDF")
    assert calls == [".docx"]  # lần sau lấy bản đã lưu, không chuyển lại


def test_reading_presence_set_list_and_clear(client, make_user):
    mid, did, h = _setup(client, make_user)
    url = f"/api/v1/meetings/{mid}/reading"
    assert client.get(url, headers=h["member"]).get_json()["data"] == []

    res = client.post(url, json={"document_id": did}, headers=h["member"])
    assert res.status_code == 200
    readers = client.get(url, headers=h["chair"]).get_json()["data"]
    assert len(readers) == 1 and readers[0]["document_id"] == did

    client.post(url, json={"document_id": None}, headers=h["member"])
    assert client.get(url, headers=h["chair"]).get_json()["data"] == []

    # người ngoài cuộc họp không báo / không xem được
    assert client.post(url, json={"document_id": did}, headers=h["out"]).status_code in (400, 403)


def test_reading_expires_without_heartbeat(client, make_user, monkeypatch):
    import app.services.documentPreview as dp

    mid, did, h = _setup(client, make_user)
    client.post(f"/api/v1/meetings/{mid}/reading", json={"document_id": did}, headers=h["member"])
    real_time = dp.time.time
    monkeypatch.setattr(dp.time, "time", lambda: real_time() + dp.READ_TTL + 5)
    assert dp.list_readers(mid) == []


def test_reading_carries_mode_page_and_agenda_sheet(client, make_user):
    mid, did, h = _setup(client, make_user)
    url = f"/api/v1/meetings/{mid}/reading"
    # tờ chương trình họp (document_id 0), trang 1
    client.post(url, json={"reading": True, "document_id": 0, "mode": "doc", "trang": 1}, headers=h["member"])
    r = client.get(url, headers=h["chair"]).get_json()["data"][0]
    assert (r["document_id"], r["mode"], r["trang"]) == (0, "doc", 1)
    # sang tài liệu, lật tới trang 3, rồi hạ xuống nhìn quanh
    client.post(url, json={"reading": True, "document_id": did, "trang": 3}, headers=h["member"])
    client.post(url, json={"reading": True, "document_id": did, "mode": "peek", "trang": 3}, headers=h["member"])
    r = client.get(url, headers=h["chair"]).get_json()["data"][0]
    assert (r["document_id"], r["mode"], r["trang"]) == (did, "peek", 3)
    # đặt xuống
    client.post(url, json={"reading": False}, headers=h["member"])
    assert client.get(url, headers=h["chair"]).get_json()["data"] == []
