from app.models.enums import VaiTro, TrangThaiPhien
from tests.helpers import create_user, mark_in_progress
from app.services.meeting import create_meeting
from app.services.micState import set_mic_state
from app.services.screenShare import start_share, stop_share


def _register(email):
    return create_user(email)


def _make_meeting():
    secretary = _register("thuky_ss@example.com")
    chair = _register("chutri_ss@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp chia sẻ màn hình",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    mark_in_progress(meeting)
    return meeting, secretary, chair


def test_share_permission_and_blocks_second_session(app):
    """Chủ trì/Thư ký/Hỗ trợ điều hành hoặc người đang được cho phát biểu mới chia sẻ được; thành viên
    thường bị chặn; không có 2 phiên cùng lúc."""
    from app.services.meeting import _ensure_role
    from app.services.speakingRequest import decide, register

    meeting, secretary, chair = _make_meeting()
    member = _register("member_ss@example.com")
    _ensure_role(meeting.id, member.id, VaiTro.THANH_VIEN)
    from app.models import db

    db.session.commit()

    try:
        start_share(meeting.id, member.id)
        assert False, "Thành viên thường không được tự chia sẻ màn hình"
    except ValueError:
        pass

    # Thư ký được chia sẻ
    s1 = start_share(meeting.id, secretary.id)
    stop_share(meeting.id, s1.id, secretary.id)

    # Thành viên được Chủ trì duyệt phát biểu → được chia sẻ
    req = register(meeting.id, member.id)
    decide(meeting.id, req.id, chair.id, True)
    s2 = start_share(meeting.id, member.id)
    stop_share(meeting.id, s2.id, chair.id)  # Chủ trì dừng hộ được

    session_ = start_share(meeting.id, chair.id)
    assert session_.trang_thai == TrangThaiPhien.ACTIVE

    try:
        start_share(meeting.id, chair.id)
        assert False, "Không được có 2 phiên chia sẻ cùng lúc"
    except ValueError:
        pass

    session_ = stop_share(meeting.id, session_.id, chair.id)
    assert session_.trang_thai == TrangThaiPhien.ENDED


def test_mic_self_toggle_and_chair_can_force_mute_others(app):
    meeting, secretary, chair = _make_meeting()

    state = set_mic_state(meeting.id, secretary.id, False, secretary.id)
    assert state.is_muted is False

    try:
        set_mic_state(meeting.id, secretary.id, True, chair.id)
    except ValueError:
        assert False, "Chủ trì phải được phép ép tắt mic người khác"

    try:
        set_mic_state(meeting.id, chair.id, False, secretary.id)
        assert False, "Thư ký không được đổi mic của người khác"
    except ValueError:
        pass
