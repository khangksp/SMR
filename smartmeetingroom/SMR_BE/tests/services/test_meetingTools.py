"""Bốn chức năng thêm ngày 20/10/2026: chặn trùng phòng/trùng chủ trì, nhân bản cuộc họp,
khoá điểm danh, xuất danh sách điểm danh ra Excel."""

import io

import pytest
from openpyxl import load_workbook

from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.AgendaItem import AgendaItem
from app.models.MeetingParticipant import MeetingParticipant
from app.models.Room import Room
from app.models.enums import TrangThaiCuocHop, TrangThaiDiemDanh, VaiTro
from tests.helpers import create_user, mark_in_progress


def _room(name="Phòng A1"):
    room = Room(ten_phong=name, suc_chua=20, vi_tri="Tầng 1")
    db.session.add(room)
    db.session.commit()
    return room


def _meeting(chair, start, end=None, room=None, title="Họp"):
    from app.services.meeting import create_meeting

    data = {"tieu_de": title, "thoi_gian_bat_dau": start, "chu_tri_user_id": chair.id}
    if end:
        data["thoi_gian_ket_thuc"] = end
    if room:
        data["room_id"] = room.id
    return create_meeting(data, chair.id)


# ---------------------------------------------------------------- trùng lịch


def test_same_room_overlapping_time_is_rejected(app):
    a = create_user("chair_a@example.com")
    b = create_user("chair_b@example.com")
    room = _room()
    _meeting(a, "2026-11-02T02:00:00", "2026-11-02T04:00:00", room, "Giao ban")
    with pytest.raises(AppError) as err:
        _meeting(b, "2026-11-02T03:00:00", "2026-11-02T05:00:00", room)
    assert err.value.code == ErrorCode.ROOM_BUSY
    assert "Giao ban" in str(err.value)


def test_back_to_back_and_other_room_are_allowed(app):
    a = create_user("chair_a@example.com")
    b = create_user("chair_b@example.com")
    room, other = _room(), _room("Phòng ISRC")
    _meeting(a, "2026-11-02T02:00:00", "2026-11-02T04:00:00", room)
    _meeting(b, "2026-11-02T04:00:00", "2026-11-02T05:00:00", room)  # nối tiếp, không chồng
    _meeting(b, "2026-11-02T02:30:00", "2026-11-02T03:00:00", other)  # cùng giờ, khác phòng


def test_cancelled_meeting_does_not_block_room(app):
    a = create_user("chair_a@example.com")
    room = _room()
    m = _meeting(a, "2026-11-02T02:00:00", "2026-11-02T04:00:00", room)
    m.trang_thai = TrangThaiCuocHop.DA_HUY
    db.session.commit()
    _meeting(create_user("chair_b@example.com"), "2026-11-02T02:00:00", "2026-11-02T04:00:00", room)


def test_chair_cannot_chair_two_meetings_at_once(app):
    a = create_user("chair_a@example.com")
    _meeting(a, "2026-11-02T02:00:00", "2026-11-02T04:00:00", title="Hội đồng")
    with pytest.raises(AppError) as err:
        _meeting(a, "2026-11-02T03:30:00")  # chưa có giờ kết thúc ⇒ tính 2 giờ
    assert err.value.code == ErrorCode.CHAIR_BUSY


def test_moving_meeting_into_busy_room_is_rejected(app):
    from app.services.meeting import update_meeting

    a = create_user("chair_a@example.com")
    b = create_user("chair_b@example.com")
    room = _room()
    _meeting(a, "2026-11-02T02:00:00", "2026-11-02T04:00:00", room)
    m = _meeting(b, "2026-11-02T06:00:00", "2026-11-02T07:00:00", room)
    with pytest.raises(AppError) as err:
        update_meeting(m.id, {"thoi_gian_bat_dau": "2026-11-02T03:00:00"}, b.id)
    assert err.value.code == ErrorCode.ROOM_BUSY
    # Sửa thứ khác (tiêu đề) thì không bị chặn vì lịch không đổi
    update_meeting(m.id, {"tieu_de": "Đổi tên"}, b.id)


# ---------------------------------------------------------------- nhân bản


def test_clone_copies_people_and_agenda_but_not_attendance(app):
    from app.services.meeting import clone_meeting
    from app.services.meetingParticipant import add_participant

    chair = create_user("chair_a@example.com")
    member = create_user("member@example.com")
    room = _room()
    src = _meeting(chair, "2026-11-02T02:00:00", "2026-11-02T03:30:00", room, "Giao ban tuần")
    add_participant(src.id, {"user_id": member.id, "role": VaiTro.THANH_VIEN}, chair.id)
    db.session.add(AgendaItem(meeting_id=src.id, thu_tu=1, tieu_de="Báo cáo tuần", thoi_luong_phut=20))
    p = MeetingParticipant.query.filter_by(meeting_id=src.id, user_id=member.id).first()
    p.attendance_status = TrangThaiDiemDanh.CO_MAT
    p.roles = [VaiTro.THANH_VIEN, VaiTro.HO_TRO_DIEU_HANH]
    db.session.commit()

    copy = clone_meeting(src.id, {"thoi_gian_bat_dau": "2026-11-09T02:00:00"}, chair.id)

    assert copy.id != src.id
    assert copy.tieu_de == "Giao ban tuần"
    assert copy.room_id == room.id
    assert copy.trang_thai == TrangThaiCuocHop.DANG_CHUAN_BI_TAI_LIEU
    assert copy.thoi_gian_ket_thuc - copy.thoi_gian_bat_dau == src.thoi_gian_ket_thuc - src.thoi_gian_bat_dau
    people = {x.user_id: x for x in MeetingParticipant.query.filter_by(meeting_id=copy.id)}
    assert set(people) == {chair.id, member.id}
    assert VaiTro.CHU_TRI in people[chair.id].roles
    assert people[member.id].roles == [VaiTro.THANH_VIEN]  # quyền tạm Hỗ trợ điều hành không mang theo
    assert people[member.id].attendance_status == TrangThaiDiemDanh.CHUA_DIEM_DANH
    assert [a.tieu_de for a in copy.agenda_items] == ["Báo cáo tuần"]


def test_clone_at_same_time_in_same_room_is_rejected(app):
    from app.services.meeting import clone_meeting

    chair = create_user("chair_a@example.com")
    src = _meeting(chair, "2026-11-02T02:00:00", "2026-11-02T03:00:00", _room())
    with pytest.raises(AppError):
        clone_meeting(src.id, {"thoi_gian_bat_dau": "2026-11-02T02:00:00"}, chair.id)


def test_member_cannot_clone(app):
    from app.services.meeting import clone_meeting
    from app.services.meetingParticipant import add_participant

    chair = create_user("chair_a@example.com")
    member = create_user("member@example.com")
    src = _meeting(chair, "2026-11-02T02:00:00")
    add_participant(src.id, {"user_id": member.id, "role": VaiTro.THANH_VIEN}, chair.id)
    with pytest.raises(AppError):
        clone_meeting(src.id, {"thoi_gian_bat_dau": "2026-11-09T02:00:00"}, member.id)


# ---------------------------------------------------------------- khoá điểm danh


def test_locked_attendance_blocks_self_check_in_but_not_secretary(app):
    from app.services.attendance import check_in, get_attendance_stats, set_attendance_for_participant, set_attendance_lock
    from app.services.meetingParticipant import add_participant

    chair = create_user("chair_a@example.com")
    member = create_user("member@example.com")
    m = _meeting(chair, "2026-11-02T02:00:00")
    add_participant(m.id, {"user_id": member.id, "role": VaiTro.THANH_VIEN}, chair.id)
    mark_in_progress(m)

    set_attendance_lock(m.id, chair.id, True)
    assert get_attendance_stats(m.id)["khoa_diem_danh"] is True
    with pytest.raises(AppError) as err:
        check_in(m.id, member.id, hinh_thuc_tham_du="TRUC_TUYEN")
    assert err.value.code == ErrorCode.ATTENDANCE_LOCKED

    p = MeetingParticipant.query.filter_by(meeting_id=m.id, user_id=member.id).first()
    set_attendance_for_participant(m.id, p.id, chair.id, TrangThaiDiemDanh.CO_MAT)  # Thư ký vẫn sửa được

    set_attendance_lock(m.id, chair.id, False)
    check_in(m.id, member.id, hinh_thuc_tham_du="TRUC_TUYEN")


def test_member_cannot_lock_attendance(app):
    from app.services.attendance import set_attendance_lock
    from app.services.meetingParticipant import add_participant

    chair = create_user("chair_a@example.com")
    member = create_user("member@example.com")
    m = _meeting(chair, "2026-11-02T02:00:00")
    add_participant(m.id, {"user_id": member.id, "role": VaiTro.THANH_VIEN}, chair.id)
    with pytest.raises(AppError):
        set_attendance_lock(m.id, member.id, True)


# ---------------------------------------------------------------- xuất Excel


def test_export_attendance_xlsx(app):
    from app.services.attendanceExport import export_attendance_xlsx
    from app.services.meetingParticipant import add_participant

    chair = create_user("chair_a@example.com", "Nguyễn Chủ Trì")
    member = create_user("member@example.com", "Trần Thành Viên")
    m = _meeting(chair, "2026-11-02T02:00:00", "2026-11-02T03:00:00", _room(), "Họp xuất Excel")
    add_participant(m.id, {"user_id": member.id, "role": VaiTro.THANH_VIEN}, chair.id)
    p = MeetingParticipant.query.filter_by(meeting_id=m.id, user_id=member.id).first()
    p.attendance_status = TrangThaiDiemDanh.VANG_MAT
    p.ly_do_vang_mat = "Đi công tác"
    db.session.commit()

    stream, filename = export_attendance_xlsx(m.id, chair.id)
    assert filename.endswith(".xlsx")
    ws = load_workbook(io.BytesIO(stream.read())).active
    values = [[c for c in row] for row in ws.iter_rows(values_only=True)]
    flat = [str(v) for row in values for v in row if v is not None]
    assert "Họp xuất Excel" in flat
    assert "Nguyễn Chủ Trì" in flat and "Trần Thành Viên" in flat
    assert "Đi công tác" in flat and "Vắng mặt" in flat
    # Chủ trì đứng trước thành viên
    assert flat.index("Nguyễn Chủ Trì") < flat.index("Trần Thành Viên")


def test_member_cannot_export(app):
    from app.services.attendanceExport import export_attendance_xlsx
    from app.services.meetingParticipant import add_participant

    chair = create_user("chair_a@example.com")
    member = create_user("member@example.com")
    m = _meeting(chair, "2026-11-02T02:00:00")
    add_participant(m.id, {"user_id": member.id, "role": VaiTro.THANH_VIEN}, chair.id)
    with pytest.raises(AppError):
        export_attendance_xlsx(m.id, member.id)


def test_export_route_returns_xlsx(client, app):
    from flask_jwt_extended import create_access_token

    chair = create_user("chair_a@example.com")
    m = _meeting(chair, "2026-11-02T02:00:00")
    token = create_access_token(identity=str(chair.id))
    res = client.get(f"/api/v1/meetings/{m.id}/attendance/export", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 200
    assert res.mimetype == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    assert res.data[:2] == b"PK"  # file zip (xlsx)
