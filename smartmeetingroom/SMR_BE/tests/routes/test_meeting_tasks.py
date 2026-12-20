"""Giao việc từ biên bản: Chủ trì duyệt → việc cho R/A, thông báo cho cả R/A/C/I, đổi trạng thái, nhắc hạn."""

from datetime import datetime

import pytest

from app.models import db
from app.models.Notification import Notification
from tests.helpers import mark_in_progress


@pytest.fixture()
def approved(client, make_user):
    sec_user, sec = make_user("tk_task@example.com", "Thư Ký Việc")
    chair_user, chair = make_user("ct_task@example.com", "Chủ Trì Việc")
    r_user, r_h = make_user("r_task@example.com", "Người Làm")
    c_user, c_h = make_user("c_task@example.com", "Người Tham Vấn")
    resp = client.post(
        "/api/v1/meetings",
        json={
            "tieu_de": "Họp giao việc",
            "thoi_gian_bat_dau": "2026-08-20T02:00:00",
            "chu_tri_user_id": chair_user["id"],
            "thanh_vien_user_ids": [r_user["id"], c_user["id"]],
        },
        headers=sec,
    )
    mid = resp.get_json()["data"]["id"]
    from app.models.Meeting import Meeting

    mark_in_progress(db.session.get(Meeting, mid))
    url = f"/api/v1/meetings/{mid}/minutes/editor"
    blocks = client.post(url + "/import", json={"source": "blank"}, headers=sec).get_json()["data"]["blocks"]
    kl = [b for b in blocks if b["loai"] == "noi_dung" and b["trong_ket_luan"]]
    kl[0].update(
        text="Giao Người Làm mua micro. Báo cáo lại.",
        cong_viec="",
        thoi_han="2026-08-27",
        assignees=[
            {"user_id": r_user["id"], "vai_tro": "R"},
            {"user_id": chair_user["id"], "vai_tro": "A"},
            {"user_id": c_user["id"], "vai_tro": "C"},
        ],
    )
    assert client.put(url, json={"blocks": blocks}, headers=sec).status_code == 200
    db.session.get(Meeting, mid).trang_thai = "DA_KET_THUC"
    db.session.commit()
    assert client.post(f"/api/v1/meetings/{mid}/minutes/submit", headers=sec).status_code == 200
    resp = client.post(f"/api/v1/meetings/{mid}/minutes/chair-review", json={"approved": True}, headers=chair)
    assert resp.status_code == 200, resp.get_json()
    return {"mid": mid, "r": r_user, "r_h": r_h, "c": c_user, "c_h": c_h, "chair": chair_user, "chair_h": chair, "sec": sec}


def test_tasks_created_on_approval(client, approved):
    mine = client.get("/api/v1/tasks/mine", headers=approved["r_h"]).get_json()["data"]
    assert len(mine) == 1
    t = mine[0]
    assert t["ten_cong_viec"] == "Mua micro"  # trống tên → rút gọn từ đoạn (bỏ "Giao <tên>", cắt ở dấu câu)
    assert t["thoi_han"] == "2026-08-27" and t["trang_thai"] == "CHUA_LAM"
    assert t["vai_tro_cua_toi"] == ["R"] and t["co_the_cap_nhat"] is True
    assert t["meeting_tieu_de"] == "Họp giao việc"
    assert {(a["ho_va_ten"], a["vai_tro"]) for a in t["assignees"]} == {("Người Làm", "R"), ("Chủ Trì Việc", "A"), ("Người Tham Vấn", "C")}
    # A cũng thấy việc; C chỉ nhận thông báo, không có việc
    assert len(client.get("/api/v1/tasks/mine", headers=approved["chair_h"]).get_json()["data"]) == 1
    assert client.get("/api/v1/tasks/mine", headers=approved["c_h"]).get_json()["data"] == []
    notes = {n.user_id: n.noi_dung for n in Notification.query.filter_by(loai="GIAO_VIEC").all()}
    assert notes[approved["r"]["id"]].startswith("Bạn được giao thực hiện việc") and "hạn 27/08/2026" in notes[approved["r"]["id"]]
    assert notes[approved["c"]["id"]].startswith("Bạn được tham vấn về việc")
    assert notes[approved["chair"]["id"]].startswith("Bạn chịu trách nhiệm việc")
    # cả cuộc họp: người tham dự xem được tiến độ
    assert len(client.get(f"/api/v1/meetings/{approved['mid']}/tasks", headers=approved["c_h"]).get_json()["data"]) == 1


def test_update_status(client, approved):
    tid = client.get("/api/v1/tasks/mine", headers=approved["r_h"]).get_json()["data"][0]["id"]
    assert client.patch(f"/api/v1/tasks/{tid}", json={"trang_thai": "DANG_LAM"}, headers=approved["r_h"]).get_json()["data"]["trang_thai"] == "DANG_LAM"
    done = client.patch(f"/api/v1/tasks/{tid}", json={"trang_thai": "HOAN_THANH"}, headers=approved["chair_h"]).get_json()["data"]
    assert done["trang_thai"] == "HOAN_THANH" and done["completed_at"]
    assert client.patch(f"/api/v1/tasks/{tid}", json={"trang_thai": "DANG_LAM"}, headers=approved["c_h"]).status_code == 403
    assert client.patch(f"/api/v1/tasks/{tid}", json={"trang_thai": "XONG"}, headers=approved["r_h"]).status_code == 400
    assert client.patch("/api/v1/tasks/999999", json={"trang_thai": "DANG_LAM"}, headers=approved["r_h"]).status_code == 404
    # việc hoàn thành xuống cuối, lọc theo trạng thái
    assert client.get("/api/v1/tasks/mine?trang_thai=CHUA_LAM,DANG_LAM", headers=approved["r_h"]).get_json()["data"] == []


def test_deadline_reminders(client, approved):
    from app.services.meetingTask import run_task_reminders

    # 26/08 9 giờ sáng VN (= 02:00 UTC): hạn 27/08 là ngày mai → nhắc trước hạn, chỉ R và A
    assert run_task_reminders(datetime(2026, 8, 26, 2, 0)) == 2
    assert run_task_reminders(datetime(2026, 8, 26, 3, 0)) == 0  # mỗi mốc một lần
    assert run_task_reminders(datetime(2026, 8, 27, 23, 30)) == 0  # 6 giờ sáng VN: chưa tới giờ nhắc
    assert run_task_reminders(datetime(2026, 8, 28, 2, 0)) == 2  # quá hạn
    msgs = [n.noi_dung for n in Notification.query.filter_by(user_id=approved["r"]["id"], loai="GIAO_VIEC").order_by(Notification.id)]
    assert "đến hạn vào ngày mai" in msgs[-2] and "đã quá hạn" in msgs[-1]
    t = client.get("/api/v1/tasks/mine", headers=approved["r_h"]).get_json()["data"][0]
    assert t["qua_han"] is True  # hôm nay đã sau hạn 27/08/2026


def test_review_notices_chair_on_submit_and_secretary_on_return(client, make_user):
    """Thư ký gửi duyệt → Chủ trì có chuông; Chủ trì trả lại → Thư ký có chuông (cùng loại BIEN_BAN_DUYET)."""
    sec_user, sec = make_user("tk_rv@example.com", "Thư Ký Duyệt")
    chair_user, chair = make_user("ct_rv@example.com", "Chủ Trì Duyệt")
    mid = client.post(
        "/api/v1/meetings",
        json={"tieu_de": "Họp gửi duyệt", "thoi_gian_bat_dau": "2026-08-21T02:00:00", "chu_tri_user_id": chair_user["id"]},
        headers=sec,
    ).get_json()["data"]["id"]
    from app.models.Meeting import Meeting

    mark_in_progress(db.session.get(Meeting, mid))
    client.post(f"/api/v1/meetings/{mid}/minutes/editor/import", json={"source": "blank"}, headers=sec)
    seen = lambda uid: [n.noi_dung for n in Notification.query.filter_by(user_id=uid, meeting_id=mid, loai="BIEN_BAN_DUYET")]  # noqa: E731

    assert client.post(f"/api/v1/meetings/{mid}/minutes/submit", headers=sec).status_code == 200
    assert seen(chair_user["id"]) == ['Thư Ký Duyệt đã gửi biên bản cuộc họp "Họp gửi duyệt", chờ bạn duyệt.']
    assert seen(sec_user["id"]) == []

    assert client.post(f"/api/v1/meetings/{mid}/minutes/chair-review", json={"approved": False}, headers=chair).status_code == 200
    assert seen(sec_user["id"]) == ['Chủ Trì Duyệt đã trả lại biên bản cuộc họp "Họp gửi duyệt" để chỉnh sửa.']


def test_finished_notifies_accountable(client, approved, monkeypatch):
    """R bấm Hoàn thành → A nhận chuông + push; C không nhận; bấm lại khi đã xong thì không báo nữa."""
    import app.services.push as push

    sent = []
    monkeypatch.setattr(push, "push_to_users", lambda ids, title, body, data=None: sent.append((sorted(ids), title, body, data)))
    tid = client.get("/api/v1/tasks/mine", headers=approved["r_h"]).get_json()["data"][0]["id"]
    done = lambda uid: [n.noi_dung for n in Notification.query.filter_by(user_id=uid, loai="GIAO_VIEC") if "đã hoàn thành" in n.noi_dung]  # noqa: E731

    client.patch(f"/api/v1/tasks/{tid}", json={"trang_thai": "DANG_LAM"}, headers=approved["r_h"])
    assert sent == []  # Đang làm: không báo ai
    client.patch(f"/api/v1/tasks/{tid}", json={"trang_thai": "HOAN_THANH"}, headers=approved["r_h"])
    text = 'Người Làm đã hoàn thành việc "Mua micro".'
    assert done(approved["chair"]["id"]) == [text]
    assert done(approved["c"]["id"]) == [] and done(approved["r"]["id"]) == []
    assert sent == [([approved["chair"]["id"]], "Việc đã hoàn thành", text, {"type": "TASK_DONE", "task_id": tid, "meeting_id": approved["mid"]})]

    client.patch(f"/api/v1/tasks/{tid}", json={"trang_thai": "HOAN_THANH"}, headers=approved["r_h"])  # đã xong rồi
    assert len(done(approved["chair"]["id"])) == 1 and len(sent) == 1
    # A tự bấm hoàn thành (sau khi mở lại) thì không tự báo cho mình
    client.patch(f"/api/v1/tasks/{tid}", json={"trang_thai": "DANG_LAM"}, headers=approved["chair_h"])
    client.patch(f"/api/v1/tasks/{tid}", json={"trang_thai": "HOAN_THANH"}, headers=approved["chair_h"])
    assert len(done(approved["chair"]["id"])) == 1 and len(sent) == 1


# ---------------------------------------------------------------- bấm thông báo → mở đúng việc
def test_task_notifications_carry_open_data(client, approved):
    """Thông báo việc trong chuông mang cùng dữ liệu với push (task_id) để app/web mở đúng việc."""
    tid = client.get("/api/v1/tasks/mine", headers=approved["r_h"]).get_json()["data"][0]["id"]
    n = Notification.query.filter_by(user_id=approved["r"]["id"], loai="GIAO_VIEC").first()
    assert n.du_lieu == {"type": "TASK_ASSIGNED", "task_id": tid, "meeting_id": approved["mid"]}
    listed = client.get("/api/v1/notifications", headers=approved["r_h"]).get_json()["data"]
    items = listed["items"] if isinstance(listed, dict) else listed
    assert any((x.get("du_lieu") or {}).get("task_id") == tid for x in items)


# ---------------------------------------------------------------- Chủ trì / Thư ký sửa thời hạn
def _vn_today():
    from app.services.meetingTask import _vn_now

    return _vn_now().date()


def test_secretary_extends_deadline_and_assignees_are_told(client, approved, monkeypatch):
    from datetime import timedelta

    import app.services.push as push
    from app.models.MeetingTask import MeetingTask
    from app.services.meetingTask import run_task_reminders

    sent = []
    monkeypatch.setattr(push, "push_to_users", lambda ids, title, body, data=None: sent.append((sorted(ids), title, body, data)))
    tid = client.get("/api/v1/tasks/mine", headers=approved["r_h"]).get_json()["data"][0]["id"]
    # hạn cũ 27/08/2026 đã quá → đã nhắc "quá hạn"
    assert run_task_reminders(datetime(2026, 8, 28, 2, 0)) == 2
    sent.clear()

    # Thư ký (không có tên trong việc) thấy nút sửa hạn; Chủ trì là A thì không
    by_sec = client.get(f"/api/v1/meetings/{approved['mid']}/tasks", headers=approved["sec"]).get_json()["data"][0]
    by_chair = client.get(f"/api/v1/meetings/{approved['mid']}/tasks", headers=approved["chair_h"]).get_json()["data"][0]
    assert by_sec["co_the_sua_han"] is True and by_chair["co_the_sua_han"] is False
    assert client.get("/api/v1/tasks/mine", headers=approved["r_h"]).get_json()["data"][0]["co_the_sua_han"] is False

    new = _vn_today() + timedelta(days=10)
    resp = client.put(f"/api/v1/tasks/{tid}/deadline", json={"thoi_han": new.isoformat(), "ly_do": "Chờ báo giá"}, headers=approved["sec"])
    assert resp.status_code == 200, resp.get_json()
    assert resp.get_json()["data"]["thoi_han"] == new.isoformat() and resp.get_json()["data"]["qua_han"] is False
    task = db.session.get(MeetingTask, tid)
    assert task.da_nhac == []  # hạn mới → nhắc lại từ đầu

    text = f'Thư ký Thư Ký Việc đã gia hạn việc "Mua micro": 27/08/2026 → {new.strftime("%d/%m/%Y")}. Lý do: Chờ báo giá'
    data = {"type": "TASK_DEADLINE_CHANGED", "task_id": tid, "meeting_id": approved["mid"]}
    for who in ("r", "chair"):  # R và A được báo
        n = Notification.query.filter_by(user_id=approved[who]["id"], loai="GIAO_VIEC").order_by(Notification.id.desc()).first()
        assert n.noi_dung == text and n.du_lieu == data
    assert not [n for n in Notification.query.filter_by(user_id=approved["c"]["id"]) if "gia hạn" in n.noi_dung]  # C không
    assert sent == [([approved["r"]["id"]], "Thời hạn công việc thay đổi", text, data), ([approved["chair"]["id"]], "Thời hạn công việc thay đổi", text, data)] or sorted(
        x[0][0] for x in sent
    ) == sorted([approved["r"]["id"], approved["chair"]["id"]])

    # nhắc trước hạn chạy lại cho hạn mới (9 giờ sáng VN ngày trước hạn = 02:00 UTC)
    day_before = new - timedelta(days=1)
    assert run_task_reminders(datetime(day_before.year, day_before.month, day_before.day, 2, 0)) == 2

    # bỏ hạn
    resp = client.put(f"/api/v1/tasks/{tid}/deadline", json={"thoi_han": None}, headers=approved["sec"])
    assert resp.status_code == 200 and resp.get_json()["data"]["thoi_han"] is None
    n = Notification.query.filter_by(user_id=approved["r"]["id"], loai="GIAO_VIEC").order_by(Notification.id.desc()).first()
    assert "→ không có hạn" in n.noi_dung and "điều chỉnh thời hạn" in n.noi_dung


def test_who_cannot_change_deadline(client, approved):
    from datetime import timedelta

    tid = client.get("/api/v1/tasks/mine", headers=approved["r_h"]).get_json()["data"][0]["id"]
    url = f"/api/v1/tasks/{tid}/deadline"
    body = {"thoi_han": (_vn_today() + timedelta(days=5)).isoformat()}

    resp = client.put(url, json=body, headers=approved["chair_h"])  # Chủ trì nhưng là A của việc
    assert resp.status_code == 403 and "R/A" in resp.get_json()["message"]
    assert client.put(url, json=body, headers=approved["r_h"]).status_code == 403  # người làm
    assert client.put(url, json=body, headers=approved["c_h"]).status_code == 403  # người tham vấn
    assert client.put("/api/v1/tasks/999999/deadline", json=body, headers=approved["sec"]).status_code == 404

    # hạn trong quá khứ / sai định dạng
    past = (_vn_today() - timedelta(days=1)).isoformat()
    assert client.put(url, json={"thoi_han": past}, headers=approved["sec"]).status_code == 400
    assert client.put(url, json={"thoi_han": "31/12/2026"}, headers=approved["sec"]).status_code == 400

    # việc đã hoàn thành thì thôi
    client.patch(f"/api/v1/tasks/{tid}", json={"trang_thai": "HOAN_THANH"}, headers=approved["r_h"])
    assert client.put(url, json=body, headers=approved["sec"]).status_code == 400
    by_sec = client.get(f"/api/v1/meetings/{approved['mid']}/tasks", headers=approved["sec"]).get_json()["data"][0]
    assert by_sec["co_the_sua_han"] is False


# ---------------------------------------------------------------- điền bù du_lieu cho thông báo cũ
def test_backfill_old_notifications(client, approved):
    import importlib.util
    import os

    tid = client.get("/api/v1/tasks/mine", headers=approved["r_h"]).get_json()["data"][0]["id"]
    for n in Notification.query.all():
        n.du_lieu = None  # giả lập thông báo tạo trước khi có cột
    db.session.commit()
    path = os.path.join(os.path.dirname(__file__), "..", "..", "scripts", "migrate_notification_data.py")
    spec = importlib.util.spec_from_file_location("migrate_notification_data", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    assert mod.backfill() >= 3  # R, A, C đều nhận thông báo giao việc
    n = Notification.query.filter_by(user_id=approved["r"]["id"], loai="GIAO_VIEC").first()
    assert n.du_lieu == {"type": "TASK_ASSIGNED", "task_id": tid, "meeting_id": approved["mid"]}


# ---------------------------------------------------------------- trang Công việc: việc của cuộc họp mình quản lý
def test_managed_tasks_for_chair_and_secretary_only(client, approved):
    sec = client.get("/api/v1/tasks/managed", headers=approved["sec"]).get_json()["data"]
    assert [t["meeting_id"] for t in sec] == [approved["mid"]]
    assert sec[0]["meeting_tieu_de"] == "Họp giao việc"
    assert sec[0]["co_the_sua_han"] is True  # Thư ký không phải R/A của việc

    chair = client.get("/api/v1/tasks/managed", headers=approved["chair_h"]).get_json()["data"]
    assert len(chair) == 1 and chair[0]["co_the_sua_han"] is False  # Chủ trì là A của việc

    # thành viên thường (kể cả người làm) không quản lý cuộc họp nào
    assert client.get("/api/v1/tasks/managed", headers=approved["r_h"]).get_json()["data"] == []
    assert client.get("/api/v1/tasks/managed", headers=approved["c_h"]).get_json()["data"] == []
