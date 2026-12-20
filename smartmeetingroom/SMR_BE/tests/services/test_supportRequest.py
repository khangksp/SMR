from app.models.enums import TrangThaiYeuCauHoTro, VaiTro
from tests.helpers import create_user, mark_in_progress
from app.services.meeting import create_meeting
from app.services.meetingParticipant import add_participant, get_participant, set_assist_role
from app.services.supportRequest import (
    cancel_request,
    create_request,
    list_requests,
    resolve_request,
)


def _register(email):
    return create_user(email)


def _make_meeting_with_member():
    secretary = _register("thuky_sp@example.com")
    chair = _register("chutri_sp@example.com")
    member = _register("member_sp@example.com")

    meeting = create_meeting(
        {
            "tieu_de": "Họp yêu cầu hỗ trợ",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    mark_in_progress(meeting)
    add_participant(meeting.id, {"user_id": member.id, "role": VaiTro.THANH_VIEN}, secretary.id)
    return meeting, secretary, chair, member


def test_member_can_create_and_cancel_own_request(app):
    meeting, _secretary, _chair, member = _make_meeting_with_member()

    req = create_request(meeting.id, member.id, "Máy chiếu không lên hình", "Phòng A1")
    assert req.trang_thai == TrangThaiYeuCauHoTro.CHO_XU_LY
    assert req.dia_diem == "Phòng A1"

    cancelled = cancel_request(meeting.id, req.id, member.id)
    assert cancelled.trang_thai == TrangThaiYeuCauHoTro.DA_HUY


def test_create_request_requires_content(app):
    meeting, _secretary, _chair, member = _make_meeting_with_member()

    try:
        create_request(meeting.id, member.id, "   ")
        assert False, "Nội dung rỗng phải bị từ chối"
    except ValueError:
        pass


def test_member_only_sees_own_requests_but_chair_sees_all(app):
    meeting, secretary, chair, member = _make_meeting_with_member()
    other = _register("member2_sp@example.com")
    add_participant(meeting.id, {"user_id": other.id, "role": VaiTro.THANH_VIEN}, secretary.id)

    create_request(meeting.id, member.id, "Yêu cầu của member 1")
    create_request(meeting.id, other.id, "Yêu cầu của member 2")

    assert len(list_requests(meeting.id, member.id)) == 1
    assert len(list_requests(meeting.id, other.id)) == 1
    assert len(list_requests(meeting.id, chair.id)) == 2
    assert len(list_requests(meeting.id, secretary.id)) == 2


def test_only_manager_roles_can_resolve(app):
    meeting, secretary, chair, member = _make_meeting_with_member()
    req = create_request(meeting.id, member.id, "Cần nước uống")

    try:
        resolve_request(meeting.id, req.id, member.id, note="Đã mang tới")
        assert False, "Thành viên thường không được tự xử lý yêu cầu"
    except ValueError:
        pass

    resolved = resolve_request(meeting.id, req.id, chair.id, note="Đã xử lý")
    assert resolved.trang_thai == TrangThaiYeuCauHoTro.DA_XU_LY
    assert resolved.resolved_by == chair.id
    assert resolved.resolved_note == "Đã xử lý"


def test_assist_role_grants_resolve_permission(app):
    meeting, secretary, chair, member = _make_meeting_with_member()
    helper = _register("assist_sp@example.com")
    add_participant(meeting.id, {"user_id": helper.id, "role": VaiTro.THANH_VIEN}, secretary.id)

    req = create_request(meeting.id, member.id, "Cần micro dự phòng")

    try:
        resolve_request(meeting.id, req.id, helper.id)
        assert False, "Chưa được gán vai trò hỗ trợ điều hành thì không được xử lý"
    except ValueError:
        pass

    helper_participant = get_participant(meeting.id, helper.id)
    set_assist_role(meeting.id, helper_participant.id, True, chair.id)

    resolved = resolve_request(meeting.id, req.id, helper.id)
    assert resolved.trang_thai == TrangThaiYeuCauHoTro.DA_XU_LY
    assert resolved.resolved_by == helper.id


def test_create_request_notifies_managers_not_requester(app):
    """Yêu cầu mới phải tạo Notification (loại YEU_CAU_HO_TRO) cho Chủ trì + Thư ký, không cho
    chính người gửi lẫn thành viên thường khác."""
    from app.models.Notification import Notification
    from app.models.enums import LoaiThongBao
    from app.services.supportRequest import get_manager_user_ids

    meeting, secretary, chair, member = _make_meeting_with_member()
    other = _register("member3_sp@example.com")
    add_participant(meeting.id, {"user_id": other.id, "role": VaiTro.THANH_VIEN}, secretary.id)

    assert set(get_manager_user_ids(meeting.id)) == {secretary.id, chair.id}
    assert set(get_manager_user_ids(meeting.id, exclude_user_id=secretary.id)) == {chair.id}

    create_request(meeting.id, member.id, "Mất tiếng loa", "Dãy B")

    notified = Notification.query.filter_by(meeting_id=meeting.id, loai=LoaiThongBao.YEU_CAU_HO_TRO).all()
    assert {n.user_id for n in notified} == {secretary.id, chair.id}
    assert all("Mất tiếng loa" in n.noi_dung and "Dãy B" in n.noi_dung for n in notified)
