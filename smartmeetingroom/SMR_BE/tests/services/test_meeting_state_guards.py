"""Các thao tác "trong phiên" chỉ hợp lệ khi cuộc họp ĐANG DIỄN RA — trước khi bắt đầu hoặc sau khi
kết thúc phải bị chặn bằng INVALID_STATE (phát hiện qua E2E: sau khi kết thúc vẫn đăng ký phát biểu,
mở biểu quyết, điểm danh được)."""

import pytest

from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.enums import LoaiCuocHop, TrangThaiCuocHop
from app.services import attendance, micState, screenShare, speakingRequest, supportRequest, votingSession
from app.services.meeting import create_meeting
from tests.helpers import create_user, mark_in_progress


def _make():
    secretary = create_user("thuky_guard@example.com")
    chair = create_user("chutri_guard@example.com")
    member = create_user("member_guard@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp guard",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
            "loai_cuoc_hop": LoaiCuocHop.CO_BIEU_QUYET,
            "thanh_vien_user_ids": [member.id],
        },
        secretary.id,
    )
    return meeting, secretary, chair, member


def _assert_invalid_state(fn):
    with pytest.raises(AppError) as exc:
        fn()
    assert exc.value.code == ErrorCode.INVALID_STATE


def test_in_session_actions_blocked_before_start(app):
    meeting, _secretary, chair, member = _make()
    assert meeting.trang_thai == TrangThaiCuocHop.DANG_CHUAN_BI_TAI_LIEU

    _assert_invalid_state(lambda: speakingRequest.register(meeting.id, member.id))
    _assert_invalid_state(lambda: attendance.check_in(meeting.id, member.id))
    _assert_invalid_state(lambda: micState.set_mic_state(meeting.id, member.id, False, member.id))
    _assert_invalid_state(lambda: screenShare.start_share(meeting.id, chair.id))
    _assert_invalid_state(
        lambda: votingSession.create_session(
            meeting.id, {"tieu_de": "?", "cac_lua_chon": ["A", "B"]}, chair.id
        )
    )
    # hỗ trợ: chưa lên lịch cũng chặn (phòng chưa được chuẩn bị cho cuộc họp này)
    _assert_invalid_state(lambda: supportRequest.create_request(meeting.id, member.id, "Máy chiếu"))


def test_in_session_actions_blocked_after_end(app):
    meeting, _secretary, chair, member = _make()
    mark_in_progress(meeting)

    # đang diễn ra → mọi thứ OK
    speakingRequest.register(meeting.id, member.id)
    attendance.check_in(meeting.id, member.id, hinh_thuc_tham_du="TRUC_TUYEN")
    session = votingSession.create_session(
        meeting.id, {"tieu_de": "Thông qua?", "cac_lua_chon": ["Có", "Không"]}, chair.id
    )
    supportRequest.create_request(meeting.id, member.id, "Máy chiếu mờ")

    meeting.trang_thai = TrangThaiCuocHop.DA_KET_THUC
    db.session.commit()

    _assert_invalid_state(lambda: speakingRequest.register(meeting.id, chair.id))
    _assert_invalid_state(lambda: attendance.check_in(meeting.id, chair.id))
    _assert_invalid_state(lambda: votingSession.cast_vote(meeting.id, session.id, member.id, "Có"))
    _assert_invalid_state(lambda: supportRequest.create_request(meeting.id, member.id, "Còn gì nữa"))


def test_support_request_allowed_once_scheduled(app):
    """Yêu cầu hỗ trợ được phép từ lúc ĐÃ LÊN LỊCH (chuẩn bị phòng trước giờ họp)."""
    meeting, _secretary, _chair, member = _make()
    meeting.trang_thai = TrangThaiCuocHop.DA_LEN_LICH
    db.session.commit()
    req = supportRequest.create_request(meeting.id, member.id, "Kiểm tra micro trước giờ họp")
    assert req.id
