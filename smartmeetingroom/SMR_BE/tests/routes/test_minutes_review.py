"""Duyệt biên bản kiểu Word (ghi chú gắn vào đoạn), luật giao việc (đúng 1 A, ít nhất 1 R), ý kiến đưa vào
biên bản, ai xem được biên bản / việc nào, ảnh minh chứng công việc."""

import io
from datetime import date

import pytest

from app.helpers.TaskText import find_deadline, suggest_task_name
from app.models import db
from app.models.Notification import Notification
from tests.helpers import mark_in_progress


@pytest.fixture()
def drafted(client, make_user):
    sec_user, sec = make_user("tk_rev@example.com", "Thư Ký Duyệt")
    chair_user, chair = make_user("ct_rev@example.com", "Chủ Trì Duyệt")
    r_user, r_h = make_user("r_rev@example.com", "Người Làm Việc")
    o_user, o_h = make_user("o_rev@example.com", "Người Ngoài Việc")
    mid = client.post(
        "/api/v1/meetings",
        json={
            "tieu_de": "Họp duyệt biên bản",
            "thoi_gian_bat_dau": "2026-08-20T02:00:00",
            "chu_tri_user_id": chair_user["id"],
            "thanh_vien_user_ids": [r_user["id"], o_user["id"]],
        },
        headers=sec,
    ).get_json()["data"]["id"]
    from app.models.Meeting import Meeting

    mark_in_progress(db.session.get(Meeting, mid))
    url = f"/api/v1/meetings/{mid}/minutes/editor"
    blocks = client.post(url + "/import", json={"source": "blank"}, headers=sec).get_json()["data"]["blocks"]
    return {
        "mid": mid, "url": url, "blocks": blocks, "sec": sec, "chair": chair, "r_h": r_h, "o_h": o_h,
        "sec_user": sec_user, "chair_user": chair_user, "r": r_user, "o": o_user,
    }


def _assign(d, assignees, text="Giao Người Làm Việc mua micro, hoàn thành trước ngày 27/08/2026."):
    blocks = [dict(b) for b in d["blocks"]]
    kl = [b for b in blocks if b["loai"] == "noi_dung" and b["trong_ket_luan"]][0]
    kl.update(text=text, html=None, assignees=assignees)
    return blocks


def test_task_text_helpers():
    assert suggest_task_name("Giao Hiếu Đào Văn kiểm thử ứng dụng; hoàn thành trước ngày 18/12/2026.") == "Kiểm thử ứng dụng"
    assert suggest_task_name("Giao Khang lập kế hoạch triển khai chi tiết (thời gian, người phụ trách)") == "Lập kế hoạch triển khai chi tiết"
    assert find_deadline("hoàn thành trước ngày 15/12/2026", date(2026, 11, 18)) == date(2026, 12, 15)
    assert find_deadline("xong trước 05/01", date(2026, 11, 18)) == date(2027, 1, 5)  # không ghi năm, đã qua → năm sau
    assert find_deadline("không có hạn", date(2026, 11, 18)) is None


def test_submit_requires_one_accountable_and_a_responsible(client, drafted):
    d = drafted
    r, chair = d["r"]["id"], d["chair_user"]["id"]
    submit = f"/api/v1/meetings/{d['mid']}/minutes/submit"
    # chỉ có A, thiếu R → lưu nháp được nhưng không gửi duyệt được
    assert client.put(d["url"], json={"blocks": _assign(d, [{"user_id": r, "vai_tro": "A"}])}, headers=d["sec"]).status_code == 200
    resp = client.post(submit, headers=d["sec"])
    assert resp.status_code == 400 and "người thực hiện (R)" in resp.get_json()["message"]
    # hai người cùng giữ A → không được
    two_a = [{"user_id": r, "vai_tro": "R"}, {"user_id": r, "vai_tro": "A"}, {"user_id": chair, "vai_tro": "A"}]
    client.put(d["url"], json={"blocks": _assign(d, two_a)}, headers=d["sec"])
    assert "chỉ được một người" in client.post(submit, headers=d["sec"]).get_json()["message"]
    # đúng luật: R có thể nhiều người, A đúng một người, C/I tuỳ ý
    ok = [{"user_id": r, "vai_tro": "R"}, {"user_id": chair, "vai_tro": "R"}, {"user_id": chair, "vai_tro": "A"}, {"user_id": d["o"]["id"], "vai_tro": "I"}]
    client.put(d["url"], json={"blocks": _assign(d, ok)}, headers=d["sec"])
    assert client.post(submit, headers=d["sec"]).status_code == 200


def test_comments_like_word(client, drafted):
    d = drafted
    base = f"/api/v1/meetings/{d['mid']}/minutes/comments"
    bid = d["blocks"][-1]["id"]
    # người không phải Chủ trì / Thư ký không ghi chú được
    assert client.post(base, json={"block_id": bid, "noi_dung": "x"}, headers=d["r_h"]).status_code == 403
    assert client.post(base, json={"block_id": "khong-co", "noi_dung": "x"}, headers=d["chair"]).status_code == 400
    c = client.post(base, json={"block_id": bid, "noi_dung": "Ghi rõ hạn", "trich_dan": "kết luận"}, headers=d["chair"]).get_json()["data"]
    assert c["trich_dan"] == "kết luận" and c["ho_va_ten"] == "Chủ Trì Duyệt" and c["da_xu_ly"] is False
    # Thư ký trả lời rồi đánh dấu đã xử lý
    root = client.post(base, json={"parent_id": c["id"], "noi_dung": "Đã sửa"}, headers=d["sec"]).get_json()["data"]
    assert [x["noi_dung"] for x in root["tra_loi"]] == ["Đã sửa"]
    assert client.patch(f"{base}/{c['id']}", json={"da_xu_ly": True}, headers=d["sec"]).get_json()["data"]["da_xu_ly"] is True
    # chỉ người viết mới xoá được
    assert client.delete(f"{base}/{c['id']}", headers=d["sec"]).status_code == 403
    editor = client.get(d["url"], headers=d["chair"]).get_json()["data"]
    assert len(editor["comments"]) == 1 and editor["can_comment"] is True and editor["can_review"] is False
    # trả lại kèm số ghi chú chưa xử lý
    client.post(base, json={"block_id": bid, "noi_dung": "Thêm người A"}, headers=d["chair"])
    assert client.post(f"/api/v1/meetings/{d['mid']}/minutes/submit", headers=d["sec"]).status_code == 200
    assert client.get(d["url"], headers=d["chair"]).get_json()["data"]["can_review"] is True
    client.post(f"/api/v1/meetings/{d['mid']}/minutes/chair-review", json={"approved": False}, headers=d["chair"])
    note = Notification.query.filter_by(user_id=d["sec_user"]["id"], loai="BIEN_BAN_DUYET").order_by(Notification.id.desc()).first()
    assert "kèm 1 ghi chú cần sửa" in note.noi_dung
    assert client.delete(f"{base}/{c['id']}", headers=d["chair"]).status_code == 200


def test_opinion_block_and_meta_kept(client, drafted):
    d = drafted
    blocks = [dict(b) for b in d["blocks"]]
    blocks.insert(3, {"id": "yk1", "loai": "noi_dung", "section": "III", "trong_ket_luan": False, "text": "Thành viên A: ý kiến", "assignees": [], "y_kien_id": 7})
    data = client.put(d["url"], json={"blocks": blocks, "meta": {"y_kien_da_dua": [7, 7, "x"]}}, headers=d["sec"]).get_json()["data"]
    assert next(b for b in data["blocks"] if b["id"] == "yk1")["y_kien_id"] == 7
    assert data["meta"]["y_kien_da_dua"] == [7]


def test_document_visibility_and_task_scope(client, drafted):
    d = drafted
    r, chair = d["r"]["id"], d["chair_user"]["id"]
    full = lambda h: client.get(f"/api/v1/meetings/{d['mid']}/minutes", headers=h).get_json()["data"]  # noqa: E731
    assert full(d["chair"])["document"]["blocks"]  # Chủ trì, Thư ký xem bản đang soạn
    assert full(d["r_h"])["document"] is None  # người khác: chưa công bố thì chưa xem
    client.put(d["url"], json={"blocks": _assign(d, [{"user_id": r, "vai_tro": "R"}, {"user_id": chair, "vai_tro": "A"}])}, headers=d["sec"])
    assert full(d["sec"])["document"]["loi_giao_viec"] == []
    client.post(f"/api/v1/meetings/{d['mid']}/minutes/submit", headers=d["sec"])
    assert client.post(f"/api/v1/meetings/{d['mid']}/minutes/chair-review", json={"approved": True}, headers=d["chair"]).status_code == 200
    assert full(d["o_h"])["document"]["blocks"]  # đã công bố: ai cũng xem được

    tasks = lambda h: client.get(f"/api/v1/meetings/{d['mid']}/tasks", headers=h).get_json()["data"]  # noqa: E731
    t = tasks(d["r_h"])[0]
    assert t["ten_cong_viec"] == "Mua micro" and t["thoi_han"] == "2026-08-27"  # tên ngắn, hạn rút từ đoạn
    assert tasks(d["o_h"]) == []  # không được giao thì không thấy việc của người khác
    assert len(tasks(d["sec"])) == 1  # Thư ký theo dõi cả cuộc họp

    # ảnh minh chứng: R gửi, người ngoài không xem được, sai đuôi bị chặn
    up = f"/api/v1/tasks/{t['id']}/evidence"
    png = (io.BytesIO(b"\x89PNG\r\n\x1a\n" + b"0" * 32), "anh.png")
    data = client.post(up, data={"files": [png]}, headers=d["r_h"], content_type="multipart/form-data").get_json()["data"]
    ev = data["minh_chung"][0]
    assert ev["ten_file"] == "anh.png" and ev["ho_va_ten"] == "Người Làm Việc"
    assert client.get(f"/api/v1{ev['url']}", headers=d["r_h"]).status_code == 200
    assert client.get(f"/api/v1{ev['url']}", headers=d["chair"]).status_code == 200
    assert client.get(f"/api/v1{ev['url']}", headers=d["o_h"]).status_code == 403
    bad = (io.BytesIO(b"x"), "virus.exe")
    assert client.post(up, data={"files": [bad]}, headers=d["r_h"], content_type="multipart/form-data").status_code == 400
    assert client.post(up, data={"files": [(io.BytesIO(b"x"), "b.png")]}, headers=d["o_h"], content_type="multipart/form-data").status_code == 403
    assert client.delete(f"/api/v1/tasks/{t['id']}/evidence/{ev['id']}", headers=d["r_h"]).get_json()["data"]["minh_chung"] == []
