import pytest

from app.helpers.errors import AppError, ErrorCode
from app.models.enums import HinhThucThamDu, TrangThaiDiemDanh, TrangThaiMoiHop, VaiTro
from app.services.attendance import bulk_set_attendance, check_in, get_attendance_stats
from app.services.meeting import create_meeting
from app.services.meetingParticipant import (
    add_participant,
    get_participant,
    respond_invite,
    set_attendance_mode,
)
from tests.helpers import create_user, mark_in_progress


def _setup():
    secretary = create_user("thuky@example.com")
    chair = create_user("chutri@example.com")
    member = create_user("congtac@example.com", "Người đi công tác")
    meeting = create_meeting(
        {"tieu_de": "Họp có người dự từ xa", "thoi_gian_bat_dau": "2026-08-20T09:00:00", "chu_tri_user_id": chair.id},
        secretary.id,
    )
    add_participant(meeting.id, {"user_id": member.id, "role": VaiTro.THANH_VIEN}, secretary.id)
    return meeting, secretary, chair, member


def test_default_mode_is_in_person(app):
    meeting, _, _, member = _setup()
    p = get_participant(meeting.id, member.id)
    assert p.hinh_thuc_tham_du == HinhThucThamDu.TRUC_TIEP
    assert p.to_dict()["hinh_thuc_tham_du"] == HinhThucThamDu.TRUC_TIEP


def test_accept_invitation_online(app):
    meeting, _, _, member = _setup()
    p = respond_invite(meeting.id, member.id, TrangThaiMoiHop.DA_CHAP_NHAN, hinh_thuc_tham_du=HinhThucThamDu.TRUC_TUYEN)
    assert p.invite_status == TrangThaiMoiHop.DA_CHAP_NHAN
    assert p.hinh_thuc_tham_du == HinhThucThamDu.TRUC_TUYEN

    # Nhận lại mà không nói hình thức ⇒ giữ nguyên lựa chọn cũ
    p = respond_invite(meeting.id, member.id, TrangThaiMoiHop.DA_CHAP_NHAN)
    assert p.hinh_thuc_tham_du == HinhThucThamDu.TRUC_TUYEN


def test_invalid_mode_rejected(app):
    meeting, _, _, member = _setup()
    with pytest.raises(ValueError):
        respond_invite(meeting.id, member.id, TrangThaiMoiHop.DA_CHAP_NHAN, hinh_thuc_tham_du="BAY_TOI")
    with pytest.raises(ValueError):
        set_attendance_mode(meeting.id, member.id, "BAY_TOI")


def test_online_check_in_and_stats(app):
    meeting, _, chair, member = _setup()
    mark_in_progress(meeting)

    check_in(meeting.id, member.id, hinh_thuc_tham_du=HinhThucThamDu.TRUC_TUYEN)
    check_in(meeting.id, chair.id)

    stats = get_attendance_stats(meeting.id)
    assert stats["by_status"][TrangThaiDiemDanh.CO_MAT] == 2
    assert stats["present_by_mode"] == {HinhThucThamDu.TRUC_TIEP: 1, HinhThucThamDu.TRUC_TUYEN: 1}


def test_secretary_sets_mode_for_someone_else(app):
    meeting, secretary, _, member = _setup()
    p = get_participant(meeting.id, member.id)

    set_attendance_mode(meeting.id, secretary.id, HinhThucThamDu.TRUC_TUYEN, participant_id=p.id)
    assert p.hinh_thuc_tham_du == HinhThucThamDu.TRUC_TUYEN

    # Thành viên thường không sửa được cho người khác
    other = get_participant(meeting.id, secretary.id)
    with pytest.raises(AppError) as err:
        set_attendance_mode(meeting.id, member.id, HinhThucThamDu.TRUC_TUYEN, participant_id=other.id)
    assert err.value.code == ErrorCode.ROLE_NOT_ALLOWED


def test_marked_present_counts_as_accepted(app):
    # Gặp thật 19/10: Thư ký điểm danh hộ hàng loạt ⇒ người đó "Có mặt" mà thư mời vẫn "Chờ phản hồi".
    meeting, secretary, chair, member = _setup()
    mark_in_progress(meeting)
    p = get_participant(meeting.id, member.id)
    assert p.invite_status == TrangThaiMoiHop.CHO_PHAN_HOI

    bulk_set_attendance(meeting.id, [p.id], secretary.id, TrangThaiDiemDanh.CO_MAT)
    assert p.invite_status == TrangThaiMoiHop.DA_CHAP_NHAN

    # Tự điểm danh cũng vậy; còn đánh dấu VẮNG thì không đụng tới thư mời
    q = get_participant(meeting.id, chair.id)
    check_in(meeting.id, chair.id, status=TrangThaiDiemDanh.VANG_MAT)
    assert q.invite_status == TrangThaiMoiHop.CHO_PHAN_HOI
    check_in(meeting.id, chair.id, hinh_thuc_tham_du=HinhThucThamDu.TRUC_TUYEN)
    assert q.invite_status == TrangThaiMoiHop.DA_CHAP_NHAN
    assert q.hinh_thuc_tham_du == HinhThucThamDu.TRUC_TUYEN


def test_member_cannot_claim_in_room_but_operator_can(app):
    meeting, secretary, chair, member = _setup()
    mark_in_progress(meeting)

    for kwargs in ({}, {"hinh_thuc_tham_du": HinhThucThamDu.TRUC_TIEP}):
        with pytest.raises(AppError) as err:
            check_in(meeting.id, member.id, **kwargs)
        assert err.value.code == ErrorCode.ROLE_NOT_ALLOWED
    assert get_participant(meeting.id, member.id).attendance_status == TrangThaiDiemDanh.CHUA_DIEM_DANH

    # Vẫn tự báo được: vắng mặt, và có mặt trực tuyến
    assert check_in(meeting.id, member.id, status=TrangThaiDiemDanh.VANG_MAT).attendance_status == TrangThaiDiemDanh.VANG_MAT
    assert check_in(meeting.id, member.id, hinh_thuc_tham_du=HinhThucThamDu.TRUC_TUYEN).attendance_status == TrangThaiDiemDanh.CO_MAT

    # Thư ký và Chủ trì tự xác nhận có mặt tại phòng được
    assert check_in(meeting.id, secretary.id).hinh_thuc_tham_du == HinhThucThamDu.TRUC_TIEP
    assert check_in(meeting.id, chair.id, hinh_thuc_tham_du=HinhThucThamDu.TRUC_TIEP).attendance_status == TrangThaiDiemDanh.CO_MAT


def test_online_member_cannot_switch_self_to_in_room_after_check_in(app):
    meeting, secretary, _, member = _setup()
    mark_in_progress(meeting)
    p = get_participant(meeting.id, member.id)

    # Chưa điểm danh thì đổi hình thức thoải mái
    set_attendance_mode(meeting.id, member.id, HinhThucThamDu.TRUC_TUYEN)
    set_attendance_mode(meeting.id, member.id, HinhThucThamDu.TRUC_TIEP)
    set_attendance_mode(meeting.id, member.id, HinhThucThamDu.TRUC_TUYEN)
    check_in(meeting.id, member.id)

    with pytest.raises(AppError):
        set_attendance_mode(meeting.id, member.id, HinhThucThamDu.TRUC_TIEP)
    with pytest.raises(AppError):
        respond_invite(meeting.id, member.id, TrangThaiMoiHop.DA_CHAP_NHAN, hinh_thuc_tham_du=HinhThucThamDu.TRUC_TIEP)
    db_mode = get_participant(meeting.id, member.id).hinh_thuc_tham_du
    assert db_mode == HinhThucThamDu.TRUC_TUYEN

    # Thư ký sửa giúp thì được
    set_attendance_mode(meeting.id, secretary.id, HinhThucThamDu.TRUC_TIEP, participant_id=p.id)
    assert p.hinh_thuc_tham_du == HinhThucThamDu.TRUC_TIEP
