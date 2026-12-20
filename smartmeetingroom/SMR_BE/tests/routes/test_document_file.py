import io


def _create_meeting(client, headers, chair_id, tieu_de="Họp có tài liệu"):
    resp = client.post(
        "/api/v1/meetings",
        json={"tieu_de": tieu_de, "thoi_gian_bat_dau": "2026-08-20T09:00:00", "chu_tri_user_id": chair_id},
        headers=headers,
    )
    assert resp.status_code == 201
    return resp.get_json()["data"]["id"]


def test_document_file_download_roundtrip(client, make_user):
    secretary, secretary_headers = make_user(email="dl_secretary@example.com")
    chair, _ = make_user(email="dl_chair@example.com")
    meeting_id = _create_meeting(client, secretary_headers, chair["id"])

    resp = client.post(
        f"/api/v1/meetings/{meeting_id}/documents",
        data={"tieu_de": "Tờ trình", "file": (io.BytesIO(b"noi dung file"), "to_trinh.pdf")},
        headers=secretary_headers,
        content_type="multipart/form-data",
    )
    assert resp.status_code == 201
    document_id = resp.get_json()["data"]["id"]

    resp = client.get(
        f"/api/v1/meetings/{meeting_id}/documents/{document_id}/file", headers=secretary_headers
    )
    assert resp.status_code == 200
    assert resp.data == b"noi dung file"
    assert "to_trinh.pdf" in resp.headers.get("Content-Disposition", "")


def test_document_file_denied_for_non_participant(client, make_user):
    secretary, secretary_headers = make_user(email="dl_secretary2@example.com")
    chair, _ = make_user(email="dl_chair2@example.com")
    outsider, outsider_headers = make_user(email="dl_outsider@example.com")
    meeting_id = _create_meeting(client, secretary_headers, chair["id"], "Họp riêng tư")

    resp = client.post(
        f"/api/v1/meetings/{meeting_id}/documents",
        data={"tieu_de": "Tờ trình", "file": (io.BytesIO(b"secret"), "secret.pdf")},
        headers=secretary_headers,
        content_type="multipart/form-data",
    )
    document_id = resp.get_json()["data"]["id"]

    resp = client.get(
        f"/api/v1/meetings/{meeting_id}/documents/{document_id}/file", headers=outsider_headers
    )
    assert resp.status_code == 403

    # Người ngoài cuộc họp → 403 NOT_MEETING_PARTICIPANT (không phải 400/404 chung chung)
    resp = client.get(f"/api/v1/meetings/{meeting_id}", headers=outsider_headers)
    assert resp.status_code == 403
    assert resp.get_json()["code"] == "NOT_MEETING_PARTICIPANT"

    resp = client.get(f"/api/v1/meetings/{meeting_id}/documents", headers=outsider_headers)
    assert resp.status_code == 403


def test_upload_rejects_disallowed_extension(client, make_user):
    """Whitelist đuôi file: .exe bị từ chối, .pdf được nhận (helpers/FileStorageHelper.py)."""
    import io as _io

    secretary, headers = make_user("thuky_ext@example.com")
    chair, _ = make_user("chutri_ext@example.com")
    meeting_id = client.post(
        "/api/v1/meetings",
        json={"tieu_de": "Họp ext", "thoi_gian_bat_dau": "2026-09-20T09:00:00Z", "chu_tri_user_id": chair["id"]},
        headers=headers,
    ).get_json()["data"]["id"]

    resp = client.post(
        f"/api/v1/meetings/{meeting_id}/documents",
        data={"tieu_de": "Virus", "file": (_io.BytesIO(b"MZ"), "setup.exe")},
        headers=headers,
        content_type="multipart/form-data",
    )
    assert resp.status_code == 400
    assert "không được hỗ trợ" in resp.get_json()["message"]

    resp = client.post(
        f"/api/v1/meetings/{meeting_id}/documents",
        data={"tieu_de": "Tờ trình", "file": (_io.BytesIO(b"%PDF-1.4"), "to-trinh.PDF")},
        headers=headers,
        content_type="multipart/form-data",
    )
    assert resp.status_code == 201
