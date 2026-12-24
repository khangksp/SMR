"""Tự xếp ghế khi điểm danh: nhớ ghế cũ theo phòng, nhường cho ghế Thư ký gán tay."""

from datetime import date, timedelta

import pytest
from sqlalchemy.exc import IntegrityError

from app.helpers.QRTokenHelper import create_pass_token
from app.models import db
from app.models.Meeting import Meeting
from app.models.SeatingChart.seating_assignment import SeatingAssignment
from app.models.enums import HinhThucThamDu, TrangThaiCuocHop, TrangThaiDiemDanh
from app.services.meetingParticipant import get_participant
from app.services.room import create_room, set_room_seat_layout
from app.services.seatingChart import get_or_create_chart, sync_auto_seats_and_notify
from tests.helpers import mark_in_progress


def _seat(i, label):
    return {"id": f"s{i}", "label": label, "x": i, "y": i}


class Scene:
    """Một phòng 4 ghế + các cuộc họp cùng người trong phòng đó."""

    def __init__(self, client, make_user, labels=("Chủ trì", "A1", "A2", "A3")):
        self.client = client
        self.sec, self.sec_h = make_user("tk_ghe@example.com", "Thư Ký")
        self.chair, self.chair_h = make_user("ct_ghe@example.com", "Chủ Trì")
        self.an, self.an_h = make_user("an_ghe@example.com", "An")
        self.binh, self.binh_h = make_user("binh_ghe@example.com", "Bình")
        room = create_room({"ten_phong": "Phòng xếp ghế", "suc_chua": 10, "vi_tri": "Tầng 1"}, self.sec["id"])
        set_room_seat_layout(room.id, {"seats": [_seat(i, l) for i, l in enumerate(labels)]}, self.sec["id"])
        self.room_id = room.id
        self.day = date(2026, 8, 20)

    def meeting(self):
        self.day += timedelta(days=1)
        resp = self.client.post(
            "/api/v1/meetings",
            json={
                "tieu_de": f"Họp {self.day}",
                "thoi_gian_bat_dau": f"{self.day}T09:00:00",
                "chu_tri_user_id": self.chair["id"],
                "thanh_vien_user_ids": [self.an["id"], self.binh["id"]],
                "room_id": self.room_id,
            },
            headers=self.sec_h,
        )
        assert resp.status_code in (200, 201), resp.get_json()
        m = db.session.get(Meeting, resp.get_json()["data"]["id"])
        mark_in_progress(m)
        return m

    def scan(self, meeting, user):
        resp = self.client.post(
            f"/api/v1/meetings/{meeting.id}/attendance/check-in-pass",
            json={"token": create_pass_token(meeting.id, user["id"])},
            headers=self.sec_h,
        )
        assert resp.status_code == 200, resp.get_json()
        return resp.get_json()["data"]

    def assign(self, meeting, user, seat, headers=None):
        return self.client.post(
            f"/api/v1/meetings/{meeting.id}/seating-chart/assignments",
            json={"user_id": user["id"], "vi_tri": seat},
            headers=headers or self.sec_h,
        )

    def seats(self, meeting):
        chart = get_or_create_chart(meeting.id)
        db.session.expire_all()
        return {
            a.user_id: (a.vi_tri, a.tu_dong)
            for a in SeatingAssignment.query.filter_by(seating_chart_id=chart.id).all()
        }


def test_present_person_gets_seat_and_chair_gets_chair_seat(client, make_user):
    s = Scene(client, make_user)
    m = s.meeting()
    assert s.scan(m, s.an)["vi_tri"] == "A1"
    assert s.scan(m, s.chair)["vi_tri"] == "Chủ trì"
    assert s.seats(m)[s.an["id"]] == ("A1", True)


def test_ordinary_person_never_takes_chair_seat_even_when_full(client, make_user):
    s = Scene(client, make_user, labels=("Chủ trì", "A1"))
    m = s.meeting()
    assert s.scan(m, s.an)["vi_tri"] == "A1"
    assert s.scan(m, s.binh)["vi_tri"] is None  # hết ghế: để trống cho Thư ký xử lý


def _go_online(client, scene, meeting, user, headers):
    p = get_participant(meeting.id, user["id"])
    p.hinh_thuc_tham_du = HinhThucThamDu.TRUC_TUYEN
    db.session.commit()
    resp = client.post(f"/api/v1/meetings/{meeting.id}/attendance/auto-online", headers=headers)
    assert resp.get_json()["data"]["result"] == "checked_in"


def test_online_person_also_gets_seat_so_avatar_shows(client, make_user):
    s = Scene(client, make_user)
    m = s.meeting()
    _go_online(client, s, m, s.an, s.an_h)
    assert s.seats(m)[s.an["id"]] == ("A1", True)
    # Quét thẻ tại phòng thì giữ nguyên ghế
    assert s.scan(m, s.an)["vi_tri"] == "A1"


def test_online_person_gives_up_seat_when_room_is_full(client, make_user):
    s = Scene(client, make_user, labels=("Chủ trì", "A1"))
    m = s.meeting()
    _go_online(client, s, m, s.an, s.an_h)
    assert s.seats(m)[s.an["id"]] == ("A1", True)
    assert s.scan(m, s.binh)["vi_tri"] == "A1"
    seats = s.seats(m)
    assert seats[s.binh["id"]] == ("A1", True)
    assert s.an["id"] not in seats
    # Người online có ghế gán tay thì không bị lấy
    m2 = s.meeting()
    _go_online(client, s, m2, s.an, s.an_h)
    assert s.assign(m2, s.an, "A1").status_code == 201
    assert s.scan(m2, s.binh)["vi_tri"] is None
    assert s.seats(m2)[s.an["id"]] == ("A1", False)


def test_next_meeting_keeps_same_seat_and_saves_it_for_latecomer(client, make_user):
    s = Scene(client, make_user)
    first = s.meeting()
    s.scan(first, s.an)  # A1
    s.scan(first, s.binh)  # A2
    second = s.meeting()
    # Bình đến trước vẫn về A2, không chiếm A1 quen thuộc của An
    assert s.scan(second, s.binh)["vi_tri"] == "A2"
    assert s.scan(second, s.an)["vi_tri"] == "A1"


def test_new_person_does_not_take_seat_remembered_for_someone_not_here_yet(client, make_user):
    s = Scene(client, make_user)
    first = s.meeting()
    s.scan(first, s.an)  # A1
    second = s.meeting()
    assert s.scan(second, s.binh)["vi_tri"] == "A2"


def test_manual_seat_beats_memory_and_changes_it_for_next_time(client, make_user):
    s = Scene(client, make_user)
    first = s.meeting()
    s.scan(first, s.an)  # An quen A1
    second = s.meeting()
    # Thư ký gán tay Bình vào A1 trước khi An đến → An buộc phải sang ghế khác
    assert s.assign(second, s.binh, "A1").status_code == 201
    assert s.seats(second)[s.binh["id"]] == ("A1", False)
    assert s.scan(second, s.an)["vi_tri"] == "A2"
    # Lần sau An về ghế tự xếp gần nhất
    third = s.meeting()
    assert s.scan(third, s.an)["vi_tri"] == "A2"


def test_secretary_can_take_auto_seat_and_person_is_moved(client, make_user):
    s = Scene(client, make_user)
    m = s.meeting()
    s.scan(m, s.an)  # An tự xếp A1
    assert s.assign(m, s.binh, "A1").status_code == 201
    seats = s.seats(m)
    assert seats[s.binh["id"]] == ("A1", False)
    assert seats[s.an["id"]] == ("A2", True)
    # Ghế đã gán tay thì Thư ký không đè lên được
    assert s.assign(m, s.an, "A1").status_code >= 400


def test_member_cannot_take_auto_seat_of_someone_else(client, make_user):
    s = Scene(client, make_user)
    m = s.meeting()
    s.scan(m, s.an)
    resp = client.post(
        f"/api/v1/meetings/{m.id}/seating-chart/assignments", json={"vi_tri": "A1"}, headers=s.binh_h
    )
    assert resp.status_code >= 400
    assert s.seats(m)[s.an["id"]] == ("A1", True)


def test_absent_person_releases_auto_seat_but_manual_seat_stays(client, make_user):
    s = Scene(client, make_user)
    m = s.meeting()
    s.scan(m, s.an)
    s.assign(m, s.binh, "A2")
    s.scan(m, s.binh)
    for user in (s.an, s.binh):
        pid = get_participant(m.id, user["id"]).id
        resp = client.put(
            f"/api/v1/meetings/{m.id}/attendance/participants/{pid}",
            json={"status": TrangThaiDiemDanh.VANG_MAT},
            headers=s.sec_h,
        )
        assert resp.status_code == 200, resp.get_json()
    seats = s.seats(m)
    assert s.an["id"] not in seats
    assert seats[s.binh["id"]] == ("A2", False)


def test_finished_meeting_keeps_seats_as_memory(client, make_user):
    s = Scene(client, make_user)
    m = s.meeting()
    s.scan(m, s.an)
    m.trang_thai = TrangThaiCuocHop.DA_KET_THUC
    db.session.commit()
    pid = get_participant(m.id, s.an["id"]).id
    client.put(
        f"/api/v1/meetings/{m.id}/attendance/participants/{pid}",
        json={"status": TrangThaiDiemDanh.VANG_MAT},
        headers=s.sec_h,
    )
    assert s.seats(m)[s.an["id"]] == ("A1", True)


def test_database_refuses_two_people_on_one_seat(client, make_user):
    s = Scene(client, make_user)
    m = s.meeting()
    assert s.assign(m, s.an, "A1", s.an_h).status_code in (200, 201)
    chart_id = get_or_create_chart(m.id).id
    db.session.add(SeatingAssignment(seating_chart_id=chart_id, user_id=s.binh["id"], vi_tri="A1", tu_dong=False))
    with pytest.raises(IntegrityError):
        db.session.commit()
    db.session.rollback()


def test_seat_race_reports_taken_and_auto_seat_retries(client, make_user, monkeypatch):
    s = Scene(client, make_user)
    m = s.meeting()
    real_commit = db.session.commit
    state = {"fail": 1}

    def commit_once_raced():
        if state["fail"]:
            state["fail"] -= 1
            raise IntegrityError("INSERT", {}, Exception("Duplicate entry"))
        return real_commit()

    get_or_create_chart(m.id)
    monkeypatch.setattr(db.session, "commit", commit_once_raced)
    resp = s.assign(m, s.an, "A1", s.an_h)
    assert resp.status_code == 409 and resp.get_json()["code"] == "SEAT_TAKEN"

    mark = get_participant(m.id, s.binh["id"])
    mark.attendance_status = TrangThaiDiemDanh.CO_MAT
    real_commit()
    state["fail"] = 1
    sync_auto_seats_and_notify(m.id)
    assert s.seats(m)[s.binh["id"]] == ("A1", True)
