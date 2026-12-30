from tests.helpers import create_user
from app.services.meeting import create_meeting
from app.services.room import create_room, set_room_seat_layout
from app.services.seatingChart import assign_seat, get_or_create_chart, set_layout


def _register(email):
    return create_user(email)


def test_new_meeting_seating_chart_copies_room_layout(app):
    secretary = _register("thuky_seat@example.com")
    chair = _register("chutri_seat@example.com")

    room = create_room({"ten_phong": "Phòng họp C1", "suc_chua": 10, "vi_tri": "Tầng 1"}, secretary.id)
    room_layout = {"seats": [{"id": "s1", "label": "A1", "side": "top"}]}
    set_room_seat_layout(room.id, room_layout, secretary.id)

    meeting = create_meeting(
        {
            "tieu_de": "Họp gắn phòng có sẵn sơ đồ",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
            "room_id": room.id,
        },
        secretary.id,
    )

    chart = get_or_create_chart(meeting.id)
    assert chart.layout == room_layout


def test_new_meeting_without_room_gets_empty_layout(app):
    secretary = _register("thuky_seat2@example.com")
    chair = _register("chutri_seat2@example.com")

    meeting = create_meeting(
        {
            "tieu_de": "Họp không gắn phòng",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )

    chart = get_or_create_chart(meeting.id)
    assert chart.layout == {}


def test_meeting_seating_chart_edit_does_not_change_room_layout(app):
    secretary = _register("thuky_seat3@example.com")
    chair = _register("chutri_seat3@example.com")

    room = create_room({"ten_phong": "Phòng họp C2", "suc_chua": 10, "vi_tri": "Tầng 1"}, secretary.id)
    room_layout = {"seats": [{"id": "s1", "label": "A1", "side": "top"}]}
    set_room_seat_layout(room.id, room_layout, secretary.id)

    meeting = create_meeting(
        {
            "tieu_de": "Họp sửa sơ đồ riêng",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
            "room_id": room.id,
        },
        secretary.id,
    )

    get_or_create_chart(meeting.id)  # tạo chart, copy layout từ phòng
    new_layout = {"seats": [{"id": "s1", "label": "A1", "side": "top"}, {"id": "s2", "label": "A2", "side": "left"}]}
    set_layout(meeting.id, new_layout, secretary.id)

    # Sửa sơ đồ CHO CUỘC HỌP NÀY không được đụng tới sơ đồ mặc định của phòng.
    room_after = create_room({"ten_phong": "Phòng họp C3", "suc_chua": 5, "vi_tri": "Tầng 1"}, secretary.id)
    assert room_after.seat_layout is None
    fresh_meeting = create_meeting(
        {
            "tieu_de": "Họp khác cùng phòng C2",
            "thoi_gian_bat_dau": "2026-08-21T09:00:00",
            "chu_tri_user_id": chair.id,
            "room_id": room.id,
        },
        secretary.id,
    )
    fresh_chart = get_or_create_chart(fresh_meeting.id)
    assert fresh_chart.layout == room_layout


def test_cannot_assign_seat_to_non_participant(app):
    secretary = _register("thuky_seat4@example.com")
    chair = _register("chutri_seat4@example.com")
    outsider = _register("outsider_seat4@example.com")

    meeting = create_meeting(
        {
            "tieu_de": "Họp gán ghế",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )

    try:
        assign_seat(meeting.id, {"user_id": outsider.id, "vi_tri": "A1"}, secretary.id)
        assert False, "Không được gán chỗ ngồi cho người ngoài cuộc họp"
    except ValueError:
        pass

    assignment = assign_seat(meeting.id, {"user_id": chair.id, "vi_tri": "A1"}, secretary.id)
    assert assignment.user_id == chair.id


def _layout(labels):
    return {
        "tableShape": "rectangle",
        "seats": [{"id": f"s_{i}", "label": lb, "x": 10 + i * 10, "y": 50} for i, lb in enumerate(labels)],
    }


def test_member_self_registers_seat_like_cinema(app):
    """Thành viên tự chọn ghế cho mình (kiểu đặt vé xem phim): chỉ chọn ghế có trong sơ đồ, không
    chọn ghế người khác đã đặt, không chọn hộ người khác, tự bỏ được ghế mình."""
    from app.models.enums import VaiTro
    from app.services.meetingParticipant import add_participant
    from app.services.seatingChart import remove_assignment

    secretary = _register("thuky_seat5@example.com")
    chair = _register("chutri_seat5@example.com")
    member = _register("member_seat5@example.com")
    member2 = _register("member2_seat5@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp tự chọn ghế",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    add_participant(meeting.id, {"user_id": member.id, "role": VaiTro.THANH_VIEN}, secretary.id)
    add_participant(meeting.id, {"user_id": member2.id, "role": VaiTro.THANH_VIEN}, secretary.id)
    set_layout(meeting.id, _layout(["A1", "A2", "A3"]), secretary.id)

    # tự đăng ký (không gửi user_id) -> gán cho chính mình
    mine = assign_seat(meeting.id, {"vi_tri": "A1"}, member.id)
    assert mine.user_id == member.id and mine.vi_tri == "A1"

    # người khác không chiếm được ghế đã có người
    try:
        assign_seat(meeting.id, {"vi_tri": "A1"}, member2.id)
        assert False, "Không được chọn ghế người khác đã đặt"
    except ValueError as e:
        assert "đã có người" in str(e)

    # ghế không có trong sơ đồ -> từ chối
    try:
        assign_seat(meeting.id, {"vi_tri": "Z9"}, member2.id)
        assert False, "Ghế ngoài sơ đồ phải bị từ chối"
    except ValueError as e:
        assert "không có trong sơ đồ" in str(e)

    # thành viên không gán hộ người khác
    try:
        assign_seat(meeting.id, {"user_id": member2.id, "vi_tri": "A2"}, member.id)
        assert False, "Thành viên không được gán ghế cho người khác"
    except ValueError:
        pass

    # đổi ghế của chính mình: ghi đè assignment cũ, không tạo 2 dòng
    moved = assign_seat(meeting.id, {"vi_tri": "A2"}, member.id)
    assert moved.id == mine.id and moved.vi_tri == "A2"

    # thành viên khác không bỏ được ghế của mình; mình tự bỏ được
    try:
        remove_assignment(meeting.id, moved.id, member2.id)
        assert False, "Không được bỏ ghế của người khác"
    except ValueError:
        pass
    remove_assignment(meeting.id, moved.id, member.id)
    assert get_or_create_chart(meeting.id).assignments == []

    # thư ký vẫn gán được cho người khác
    by_secretary = assign_seat(meeting.id, {"user_id": member2.id, "vi_tri": "A3"}, secretary.id)
    assert by_secretary.user_id == member2.id


def test_auto_seating_takes_turns_when_many_people_arrive_together(app, monkeypatch):
    """Nhiều người được quét QR / vào họp cùng lúc: xếp ghế không chồng lượt, gộp lượt chờ, và không sót ai."""
    import threading
    import time

    from app.services import seatingChart

    arrived, seated, running, overlaps, runs = [], set(), [], [], []

    def slow_sync(meeting_id):
        if running:
            overlaps.append(meeting_id)
        running.append(1)
        now_present = list(arrived)
        time.sleep(0.05)
        seated.update(now_present)
        running.pop()
        runs.append(1)
        return True

    monkeypatch.setattr(seatingChart, "sync_auto_seats", slow_sync)
    missed = []

    def arrive(person):
        with app.app_context():
            time.sleep(person * 0.01)
            arrived.append(person)
            seatingChart._sync_auto_seats_retrying(987654)
            if person not in seated:  # người quét QR phải thấy ghế ngay khi có phản hồi
                missed.append(person)

    threads = [threading.Thread(target=arrive, args=(i,)) for i in range(20)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=10)
    assert seated == set(range(20)) and not missed and not overlaps
    assert len(runs) < 20


def _meeting_in_room(secretary, chair, room, title, start="2026-08-22T09:00:00"):
    return create_meeting(
        {
            "tieu_de": title,
            "thoi_gian_bat_dau": start,
            "chu_tri_user_id": chair.id,
            "room_id": room.id,
        },
        secretary.id,
    )


def test_pulled_seat_stays_in_meeting_and_room_default_unchanged(app):
    """Kéo ghế xanh lên sát bàn chỉ đổi sơ đồ CỦA CUỘC HỌP đó; phòng vẫn giữ sơ đồ gốc cho cuộc họp sau,
    và cuộc họp cũ mở lại vẫn thấy đúng chỗ ghế đã kéo cùng người ngồi."""
    from app.models import db
    from app.models.enums import TrangThaiCuocHop

    secretary = _register("thuky_pull@example.com")
    chair = _register("chutri_pull@example.com")
    room = create_room({"ten_phong": "Phòng kéo ghế", "suc_chua": 45, "vi_tri": "Tầng 1"}, secretary.id)
    room_layout = {"seats": [{"id": "s1", "label": "A1", "x": 22.5, "y": 17.5}, {"id": "g20", "label": "Ghế 20", "x": 6, "y": 30}]}
    set_room_seat_layout(room.id, room_layout, secretary.id)

    meeting = _meeting_in_room(secretary, chair, room, "Họp kéo ghế lên bàn")
    chart = get_or_create_chart(meeting.id)
    pulled = {"seats": [{"id": "s1", "label": "A1", "x": 22.5, "y": 17.5},
                        {"id": "g20", "label": "Ghế 20", "x": 50, "y": 8, "pulled": True, "fromSpot": 4}]}
    # Chủ trì cũng được kéo ghế trong cuộc họp của mình
    set_layout(meeting.id, pulled, chair.id)
    assign_seat(meeting.id, {"user_id": chair.id, "vi_tri": "Ghế 20"}, secretary.id)

    db.session.refresh(room)
    assert room.seat_layout == room_layout
    later = _meeting_in_room(secretary, chair, room, "Họp sau", start="2026-08-22T15:00:00")  # khác giờ: không trùng lịch phòng
    assert get_or_create_chart(later.id).layout == room_layout

    # Họp xong: sơ đồ khoá lại, vẫn giữ đúng chỗ đã kéo và người ngồi
    meeting.trang_thai = TrangThaiCuocHop.DA_KET_THUC
    db.session.commit()
    for attempt in (
        lambda: set_layout(meeting.id, room_layout, secretary.id),
        lambda: assign_seat(meeting.id, {"user_id": secretary.id, "vi_tri": "A1"}, secretary.id),
    ):
        try:
            attempt()
            assert False, "Cuộc họp đã kết thúc thì không được sửa sơ đồ"
        except ValueError:
            pass
    chart = get_or_create_chart(meeting.id)
    assert chart.layout == pulled
    assert [(a.user_id, a.vi_tri) for a in chart.assignments] == [(chair.id, "Ghế 20")]


def test_meeting_copy_of_room_layout_is_independent_object(app):
    secretary = _register("thuky_copy@example.com")
    chair = _register("chutri_copy@example.com")
    room = create_room({"ten_phong": "Phòng bản sao", "suc_chua": 10, "vi_tri": "Tầng 1"}, secretary.id)
    room_layout = {"seats": [{"id": "s1", "label": "A1", "x": 10, "y": 10}]}
    set_room_seat_layout(room.id, room_layout, secretary.id)

    chart = get_or_create_chart(_meeting_in_room(secretary, chair, room, "Họp bản sao").id)
    chart.layout["seats"][0]["x"] = 99  # sửa tại chỗ trên bản của cuộc họp
    assert room.seat_layout["seats"][0]["x"] == 10
