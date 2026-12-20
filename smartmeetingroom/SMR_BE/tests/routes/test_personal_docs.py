"""Kho tài liệu cá nhân: chỉ chủ kho thấy, hạn mức dung lượng, đưa vào cuộc họp, lưu từ cuộc họp về."""

import io
import os

from config import Config
from tests.routes.test_personal_note_privacy import _setup

URL = "/api/v1/personal-docs"


def _upload(client, headers, name="quy_che.pdf", body=b"%PDF-1.4 quy che", tieu_de=None):
    data = {"file": (io.BytesIO(body), name)}
    if tieu_de is not None:
        data["tieu_de"] = tieu_de
    return client.post(URL, data=data, headers=headers, content_type="multipart/form-data")


def test_upload_list_rename_delete_only_owner(client, make_user):
    _, a = make_user("kho_a@example.com", "Người A")
    _, b = make_user("kho_b@example.com", "Người B")

    res = _upload(client, a)
    assert res.status_code == 201, res.get_json()
    doc = res.get_json()["data"]
    assert doc["tieu_de"] == "quy che"  # mặc định lấy tên file, bỏ đuôi
    assert doc["ten_file"] == "quy_che.pdf" and doc["dinh_dang"] == "pdf"
    assert doc["kich_thuoc"] == len(b"%PDF-1.4 quy che")

    listed = client.get(URL, headers=a).get_json()["data"]
    assert [d["id"] for d in listed["items"]] == [doc["id"]]
    assert listed["da_dung"] == doc["kich_thuoc"] and listed["gioi_han"] > 0
    assert client.get(f"{URL}?q=quy", headers=a).get_json()["data"]["items"]
    assert client.get(f"{URL}?q=khong-co", headers=a).get_json()["data"]["items"] == []

    # người khác: không thấy trong danh sách, không tải / xem / đổi tên / xoá được
    assert client.get(URL, headers=b).get_json()["data"]["items"] == []
    did = doc["id"]
    assert client.get(f"{URL}/{did}/file", headers=b).status_code == 404
    assert client.get(f"{URL}/{did}/preview", headers=b).status_code == 404
    assert client.patch(f"{URL}/{did}", json={"tieu_de": "x"}, headers=b).status_code == 404
    assert client.delete(f"{URL}/{did}", headers=b).status_code == 404

    # chủ kho: tải về đúng tên gốc, xem PDF, đổi tên
    f = client.get(f"{URL}/{did}/file", headers=a)
    assert f.status_code == 200 and f.data.startswith(b"%PDF")
    assert "quy_che.pdf" in f.headers.get("Content-Disposition", "")
    f.close()  # Windows: file đang mở thì không xoá được
    p = client.get(f"{URL}/{did}/preview", headers=a)
    assert p.mimetype == "application/pdf"
    p.close()
    assert client.patch(f"{URL}/{did}", json={"tieu_de": "  "}, headers=a).status_code == 400
    r = client.patch(f"{URL}/{did}", json={"tieu_de": "Quy chế làm việc 2026"}, headers=a)
    assert r.status_code == 200 and r.get_json()["data"]["tieu_de"] == "Quy chế làm việc 2026"

    # xoá: mất bản ghi và file trên đĩa
    from app.models import db
    from app.models.PersonalDocument import PersonalDocument

    path = os.path.join(Config.UPLOAD_DIR, db.session.get(PersonalDocument, did).file_path)
    assert os.path.exists(path)
    assert client.delete(f"{URL}/{did}", headers=a).status_code == 200
    assert not os.path.exists(path)
    assert client.get(URL, headers=a).get_json()["data"]["items"] == []


def test_keeps_vietnamese_file_name(client, make_user):
    _, a = make_user("kho_vn@example.com", "Người Việt")
    doc = _upload(client, a, name="Quy chế làm việc.pdf").get_json()["data"]
    assert doc["tieu_de"] == "Quy chế làm việc" and doc["ten_file"] == "Quy chế làm việc.pdf"
    f = client.get(f"{URL}/{doc['id']}/file", headers=a)
    assert f.status_code == 200 and "UTF-8''Quy%20ch%E1%BA%BF" in f.headers["Content-Disposition"]
    f.close()


def test_rejects_bad_type_and_over_quota(client, make_user, monkeypatch):
    _, a = make_user("kho_quota@example.com", "Người Hạn Mức")
    assert _upload(client, a, name="virus.exe", body=b"MZ").status_code == 400

    monkeypatch.setattr(Config, "PERSONAL_DOCS_QUOTA_MB", 1)
    assert _upload(client, a, name="nho.pdf", body=b"%PDF" + b"0" * 600_000).status_code == 201
    res = _upload(client, a, name="lon.pdf", body=b"%PDF" + b"0" * 600_000)
    assert res.status_code == 400 and "đầy" in res.get_json()["message"]
    # file vượt hạn mức không bị bỏ sót lại trên đĩa
    folder = os.path.join(Config.UPLOAD_DIR, "_personal")
    leftover = [n for _, _, files in os.walk(folder) for n in files if n.endswith("_lon.pdf")]
    assert leftover == []


def test_preview_word_and_image(client, make_user, monkeypatch):
    import app.services.minutesExport as me

    calls = []
    monkeypatch.setattr(me, "docx_to_pdf", lambda data, src_ext=".docx": calls.append(src_ext) or b"%PDF-1.4 fake")
    _, a = make_user("kho_preview@example.com", "Người Xem")
    word = _upload(client, a, name="bao_cao.docx", body=b"PK\x03\x04 docx").get_json()["data"]
    img = _upload(client, a, name="so_do.png", body=b"\x89PNG\r\n\x1a\n").get_json()["data"]
    sheet = _upload(client, a, name="so_lieu.xlsx", body=b"PK\x03\x04 xlsx").get_json()["data"]

    for _ in range(2):
        r = client.get(f"{URL}/{word['id']}/preview", headers=a)
        assert r.status_code == 200 and r.data.startswith(b"%PDF")
    assert calls == [".docx"]  # chuyển một lần, lần sau lấy bản đã lưu
    r = client.get(f"{URL}/{img['id']}/preview", headers=a)
    assert r.status_code == 200 and r.mimetype == "image/png"
    assert client.get(f"{URL}/{sheet['id']}/preview", headers=a).status_code == 400


def test_secretary_attaches_from_personal_store(client, make_user):
    mid, _, h = _setup(client, make_user)
    mine = _upload(client, h["sec"], name="mau_to_trinh.pdf", tieu_de="Mẫu tờ trình").get_json()["data"]
    other = _upload(client, h["member"], name="rieng.pdf").get_json()["data"]
    url = f"/api/v1/meetings/{mid}/documents/from-personal"

    # không phải Thư ký → không đưa vào được; Thư ký không lấy được tài liệu trong kho người khác
    assert client.post(url, json={"personal_doc_id": other["id"]}, headers=h["member"]).status_code in (400, 403)
    assert client.post(url, json={"personal_doc_id": other["id"]}, headers=h["sec"]).status_code == 404

    res = client.post(url, json={"personal_doc_id": mine["id"]}, headers=h["sec"])
    assert res.status_code == 201, res.get_json()
    doc = res.get_json()["data"]
    assert doc["tieu_de"] == "Mẫu tờ trình" and doc["trang_thai"] == "DANG_SOAN"

    # file đã chép sang cuộc họp: xoá trong kho vẫn tải được ở cuộc họp
    assert client.delete(f"{URL}/{mine['id']}", headers=h["sec"]).status_code == 200
    f = client.get(f"/api/v1/meetings/{mid}/documents/{doc['id']}/file", headers=h["member"])
    assert f.status_code == 200 and f.data.startswith(b"%PDF")
    assert "mau_to_trinh.pdf" in f.headers.get("Content-Disposition", "")

    # nhật ký phiên họp ghi thao tác này (không ghi gì về kho cá nhân)
    logs = client.get(f"/api/v1/meetings/{mid}/audit-logs", headers=h["sec"]).get_json()["data"]["items"]
    assert any(l["mo_ta"].startswith("Đưa tài liệu từ kho cá nhân vào cuộc họp") for l in logs)
    from app.models.AuditLog import AuditLog

    assert AuditLog.query.filter(AuditLog.hanh_dong.like("personal_docs.%")).count() == 0


def test_save_meeting_document_to_personal_store(client, make_user):
    mid, did, h = _setup(client, make_user)
    url = f"{URL}/from-meeting"
    # người ngoài cuộc họp không lưu được
    assert client.post(url, json={"meeting_id": mid, "document_id": did}, headers=h["out"]).status_code in (400, 403, 404)
    assert client.post(url, json={"meeting_id": mid}, headers=h["member"]).status_code == 400

    res = client.post(url, json={"meeting_id": mid, "document_id": did}, headers=h["member"])
    assert res.status_code == 201, res.get_json()
    saved = res.get_json()["data"]
    assert saved["tieu_de"] == "Tờ trình" and saved["ten_file"] == "to_trinh.pdf"
    assert saved["nguon_meeting_id"] == mid and saved["nguon_meeting_title"] == "Họp riêng tư ghi chú"
    f = client.get(f"{URL}/{saved['id']}/file", headers=h["member"])
    assert f.status_code == 200 and f.data.startswith(b"%PDF")
    # chỉ vào kho của người lưu
    assert client.get(URL, headers=h["chair"]).get_json()["data"]["items"] == []
