from app.models.enums import LoaiCuocHop, TrangThaiPhienBieuQuyet
from tests.helpers import create_user, mark_in_progress
from app.services.meeting import create_meeting
from app.services.meetingParticipant import add_participant
from app.services.votingSession import cast_vote, close_session, create_session, get_results


def _register(email):
    return create_user(email)


def _make_voting_meeting():
    secretary = _register("thuky_bq@example.com")
    chair = _register("chutri_bq@example.com")
    member = _register("thanhvien_bq@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp biểu quyết",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
            "loai_cuoc_hop": LoaiCuocHop.CO_BIEU_QUYET,
            "thanh_vien_user_ids": [member.id],
        },
        secretary.id,
    )
    mark_in_progress(meeting)
    return meeting, secretary, chair, member


def test_create_session_requires_voting_meeting_type(app):
    secretary = _register("thuky_bq2@example.com")
    chair = _register("chutri_bq2@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp thường",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    mark_in_progress(meeting)

    try:
        create_session(
            meeting.id, {"tieu_de": "Biểu quyết X", "cac_lua_chon": ["Đồng ý", "Không đồng ý"]}, chair.id
        )
        assert False, "Cuộc họp không biểu quyết không được tạo phiên"
    except ValueError:
        pass


def test_voting_full_flow(app):
    meeting, secretary, chair, member = _make_voting_meeting()

    try:
        create_session(
            meeting.id,
            {"tieu_de": "Thông qua kế hoạch", "cac_lua_chon": ["Đồng ý", "Không đồng ý"]},
            secretary.id,
        )
        assert False, "Chỉ Chủ trì được khởi tạo phiên biểu quyết"
    except ValueError:
        pass

    session_ = create_session(
        meeting.id,
        {
            "tieu_de": "Thông qua kế hoạch",
            "cac_lua_chon": ["Đồng ý", "Không đồng ý"],
            "thoi_luong_giay": 120,
        },
        chair.id,
    )
    assert session_.trang_thai == TrangThaiPhienBieuQuyet.DANG_DIEN_RA

    cast_vote(meeting.id, session_.id, chair.id, "Đồng ý")
    cast_vote(meeting.id, session_.id, member.id, "Đồng ý")
    cast_vote(meeting.id, session_.id, member.id, "Không đồng ý")  # đổi ý -> ghi đè, không cộng dồn

    results = get_results(meeting.id, session_.id)
    assert results["total_votes"] == 2
    assert results["tally"]["Đồng ý"] == 1
    assert results["tally"]["Không đồng ý"] == 1

    try:
        close_session(meeting.id, session_.id, secretary.id)
        assert False, "Chỉ Chủ trì được đóng phiên"
    except ValueError:
        pass

    closed = close_session(meeting.id, session_.id, chair.id)
    assert closed.trang_thai == TrangThaiPhienBieuQuyet.DA_KET_THUC

    try:
        cast_vote(meeting.id, session_.id, chair.id, "Đồng ý")
        assert False, "Không được vote sau khi phiên đã đóng"
    except ValueError:
        pass


def test_cannot_open_two_sessions_at_once(app):
    meeting, secretary, chair, member = _make_voting_meeting()

    create_session(
        meeting.id, {"tieu_de": "Phiên 1", "cac_lua_chon": ["A", "B"]}, chair.id
    )

    try:
        create_session(meeting.id, {"tieu_de": "Phiên 2", "cac_lua_chon": ["A", "B"]}, chair.id)
        assert False, "Không được mở 2 phiên biểu quyết cùng lúc"
    except ValueError:
        pass


def test_scheduler_auto_close_job_is_scheduled(app):
    from app.extensions import scheduler

    meeting, secretary, chair, member = _make_voting_meeting()
    session_ = create_session(
        meeting.id,
        {"tieu_de": "Phiên tự đóng", "cac_lua_chon": ["A", "B"], "thoi_luong_giay": 30},
        chair.id,
    )

    job = scheduler.get_job(f"voting_auto_close_{session_.id}")
    assert job is not None
