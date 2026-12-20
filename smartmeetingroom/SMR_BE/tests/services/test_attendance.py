import pytest

from app.models.enums import TrangThaiDiemDanh, VaiTro
from app.services.attendance import (
    bulk_set_attendance,
    check_in,
    get_attendance_stats,
    set_attendance_for_participant,
)
from tests.helpers import create_user, mark_in_progress
from app.services.meeting import create_meeting
from app.services.meetingParticipant import add_participant, get_participant, set_assist_role


def _register(email):
    return create_user(email)


def _make_meeting():
    secretary = _register("thuky_dd@example.com")
    chair = _register("chutri_dd@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp điểm danh",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    mark_in_progress(meeting)
    return meeting, secretary, chair


def test_check_in_updates_status_and_stats(app):
    meeting, secretary, chair = _make_meeting()

    check_in(meeting.id, secretary.id, status=TrangThaiDiemDanh.CO_MAT)
    check_in(meeting.id, chair.id, status=TrangThaiDiemDanh.VANG_MAT)

    stats = get_attendance_stats(meeting.id)
    assert stats["total"] == 2
    assert stats["by_status"][TrangThaiDiemDanh.CO_MAT] == 1
    assert stats["by_status"][TrangThaiDiemDanh.VANG_MAT] == 1


def test_check_in_requires_participant(app):
    meeting, secretary, chair = _make_meeting()
    outsider = _register("outsider_dd@example.com")

    try:
        check_in(meeting.id, outsider.id, status=TrangThaiDiemDanh.CO_MAT)
        assert False, "Người ngoài cuộc họp không được điểm danh"
    except ValueError:
        pass


def test_assist_role_can_mark_attendance_for_others(app):
    meeting, secretary, chair = _make_meeting()
    helper = _register("helper_att@example.com")
    add_participant(meeting.id, {"user_id": helper.id, "role": VaiTro.THANH_VIEN}, secretary.id)
    helper_participant = get_participant(meeting.id, helper.id)
    set_assist_role(meeting.id, helper_participant.id, True, chair.id)

    chair_participant = get_participant(meeting.id, chair.id)
    updated = set_attendance_for_participant(
        meeting.id, chair_participant.id, helper.id, TrangThaiDiemDanh.CO_MAT
    )
    assert updated.attendance_status == TrangThaiDiemDanh.CO_MAT


def test_regular_member_cannot_mark_attendance_for_others(app):
    meeting, secretary, chair = _make_meeting()
    member = _register("member_att@example.com")
    add_participant(meeting.id, {"user_id": member.id, "role": VaiTro.THANH_VIEN}, secretary.id)
    chair_participant = get_participant(meeting.id, chair.id)

    try:
        set_attendance_for_participant(
            meeting.id, chair_participant.id, member.id, TrangThaiDiemDanh.CO_MAT
        )
        assert False, "Thành viên thường không được điểm danh hộ người khác"
    except ValueError:
        pass


def test_bulk_set_attendance_marks_multiple_participants(app):
    meeting, secretary, chair = _make_meeting()
    member1 = _register("member1_bulk@example.com")
    member2 = _register("member2_bulk@example.com")
    add_participant(meeting.id, {"user_id": member1.id, "role": VaiTro.THANH_VIEN}, secretary.id)
    add_participant(meeting.id, {"user_id": member2.id, "role": VaiTro.THANH_VIEN}, secretary.id)
    p1 = get_participant(meeting.id, member1.id)
    p2 = get_participant(meeting.id, member2.id)

    updated = bulk_set_attendance(
        meeting.id, [p1.id, p2.id], secretary.id, TrangThaiDiemDanh.CO_MAT
    )
    assert {p.id for p in updated} == {p1.id, p2.id}
    assert all(p.attendance_status == TrangThaiDiemDanh.CO_MAT for p in updated)


def test_bulk_set_attendance_rejects_participant_outside_meeting(app):
    meeting, secretary, chair = _make_meeting()
    other_chair = _register("other_chair_bulk@example.com")
    other_meeting = create_meeting(
        {
            "tieu_de": "Họp khác",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": other_chair.id,
        },
        secretary.id,
    )
    outsider_participant = get_participant(other_meeting.id, other_chair.id)

    try:
        bulk_set_attendance(
            meeting.id, [outsider_participant.id], secretary.id, TrangThaiDiemDanh.CO_MAT
        )
        assert False, "Không được điểm danh hàng loạt cho người ngoài cuộc họp"
    except ValueError:
        pass


def test_delegation_status_is_gone(app):
    meeting, secretary, chair = _make_meeting()
    with pytest.raises(ValueError):
        check_in(meeting.id, secretary.id, status="UY_QUYEN")
    with pytest.raises(ValueError):
        set_attendance_for_participant(meeting.id, get_participant(meeting.id, secretary.id).id, chair.id, "UY_QUYEN")
