from app.models import db
from app.models.MeetingParticipant import MeetingParticipant
from app.models.enums import TrangThaiDiemDanh, TrangThaiMoiHop, VaiTro
from tests.helpers import create_user
from app.services.meeting import create_meeting
from app.services.meetingParticipant import (
    add_participant,
    list_absentees,
    get_participant,
    remove_participant,
    remove_role,
    transfer_role,
    respond_invite,
    set_assist_role,
)


def _register(email):
    return create_user(email)


def _setup_meeting_with_member(secretary_email, chair_email, member_email, tieu_de):
    secretary = _register(secretary_email)
    chair = _register(chair_email)
    member = _register(member_email)

    meeting = create_meeting(
        {
            "tieu_de": tieu_de,
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    participant = add_participant(
        meeting.id, {"user_id": member.id, "role": VaiTro.THANH_VIEN}, secretary.id
    )
    return secretary, chair, member, meeting, participant


def test_can_remove_participant_while_invite_pending(app):
    secretary, _, _, meeting, participant = _setup_meeting_with_member(
        "thuky_rm1@example.com", "chutri_rm1@example.com", "member_rm1@example.com", "Họp xoá khi chờ"
    )
    assert participant.invite_status == TrangThaiMoiHop.CHO_PHAN_HOI

    remove_participant(meeting.id, participant.id, secretary.id)


def test_cannot_remove_participant_after_accepted(app):
    secretary, _, member, meeting, participant = _setup_meeting_with_member(
        "thuky_rm2@example.com", "chutri_rm2@example.com", "member_rm2@example.com", "Họp đã chấp nhận"
    )
    respond_invite(meeting.id, member.id, TrangThaiMoiHop.DA_CHAP_NHAN)

    try:
        remove_participant(meeting.id, participant.id, secretary.id)
        assert False, "Đã chấp nhận lời mời thì không được xoá nữa"
    except ValueError:
        pass


def test_cannot_remove_participant_after_declined(app):
    secretary, _, member, meeting, participant = _setup_meeting_with_member(
        "thuky_rm3@example.com", "chutri_rm3@example.com", "member_rm3@example.com", "Họp đã từ chối"
    )
    respond_invite(meeting.id, member.id, TrangThaiMoiHop.TU_CHOI, "Bận công tác")

    try:
        remove_participant(meeting.id, participant.id, secretary.id)
        assert False, "Đã từ chối lời mời thì không được xoá nữa"
    except ValueError:
        pass


def test_chair_can_grant_and_revoke_assist_role(app):
    secretary, chair, member, meeting, participant = _setup_meeting_with_member(
        "thuky_ar1@example.com", "chutri_ar1@example.com", "member_ar1@example.com", "Họp gán hỗ trợ"
    )

    updated = set_assist_role(meeting.id, participant.id, True, chair.id)
    assert VaiTro.HO_TRO_DIEU_HANH in updated.roles
    assert VaiTro.THANH_VIEN in updated.roles  # không mất vai trò gốc

    updated = set_assist_role(meeting.id, participant.id, False, chair.id)
    assert VaiTro.HO_TRO_DIEU_HANH not in updated.roles
    assert VaiTro.THANH_VIEN in updated.roles


def test_only_chair_can_grant_assist_role(app):
    secretary, _chair, member, meeting, participant = _setup_meeting_with_member(
        "thuky_ar2@example.com", "chutri_ar2@example.com", "member_ar2@example.com", "Họp gán hỗ trợ 2"
    )

    try:
        set_assist_role(meeting.id, participant.id, True, secretary.id)
        assert False, "Thư ký không được gán vai trò hỗ trợ điều hành"
    except ValueError:
        pass


def test_cannot_grant_assist_role_to_self(app):
    _secretary, chair, _member, meeting, _participant = _setup_meeting_with_member(
        "thuky_ar3@example.com", "chutri_ar3@example.com", "member_ar3@example.com", "Họp gán hỗ trợ 3"
    )
    chair_participant = get_participant(meeting.id, chair.id)

    try:
        set_assist_role(meeting.id, chair_participant.id, True, chair.id)
        assert False, "Chủ trì không cần tự gán vai trò hỗ trợ điều hành"
    except ValueError:
        pass


def test_guest_can_only_be_added_as_thanh_vien(app):
    secretary = _register("thuky_guest1@example.com")
    chair = _register("chutri_guest1@example.com")
    guest = create_user("khach1@gmail.com", is_guest=True)

    meeting = create_meeting(
        {
            "tieu_de": "Họp có khách",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )

    participant = add_participant(
        meeting.id, {"user_id": guest.id, "role": VaiTro.THANH_VIEN}, secretary.id
    )
    assert participant.roles == [VaiTro.THANH_VIEN]

    try:
        add_participant(meeting.id, {"user_id": guest.id, "role": VaiTro.THU_KY}, secretary.id)
        assert False, "Tài khoản khách không được gán vai trò THU_KY"
    except ValueError:
        pass


def test_guest_cannot_receive_assist_role(app):
    secretary, chair, _member, meeting, _participant = _setup_meeting_with_member(
        "thuky_guest2@example.com", "chutri_guest2@example.com", "member_guest2@example.com", "Họp khách hỗ trợ"
    )
    guest = create_user("khach2@gmail.com", is_guest=True)
    guest_participant = add_participant(
        meeting.id, {"user_id": guest.id, "role": VaiTro.THANH_VIEN}, secretary.id
    )

    try:
        set_assist_role(meeting.id, guest_participant.id, True, chair.id)
        assert False, "Tài khoản khách không được gán vai trò hỗ trợ điều hành"
    except ValueError:
        pass


def test_late_added_participant_gets_invitation_only_when_meeting_scheduled(app):
    """Thêm người khi cuộc họp còn chuẩn bị tài liệu → KHÔNG gửi thư mời (sẽ gửi hàng loạt lúc chốt
    tài liệu). Thêm người khi cuộc họp ĐÃ LÊN LỊCH → gửi thư mời riêng cho người đó ngay."""
    from app.models import db
    from app.models.Notification import Notification
    from app.models.enums import LoaiThongBao, TrangThaiCuocHop

    secretary, chair, _member, meeting, _p = _setup_meeting_with_member(
        "thuky_late@example.com", "chutri_late@example.com", "member_late@example.com", "Họp mời muộn"
    )
    early = _register("early_late@example.com")
    add_participant(meeting.id, {"user_id": early.id, "role": VaiTro.THANH_VIEN}, secretary.id)
    assert Notification.query.filter_by(user_id=early.id, loai=LoaiThongBao.THU_MOI).count() == 0

    meeting.trang_thai = TrangThaiCuocHop.DA_LEN_LICH
    db.session.commit()

    late = _register("late_late@example.com")
    add_participant(meeting.id, {"user_id": late.id, "role": VaiTro.THANH_VIEN}, secretary.id)
    notes = Notification.query.filter_by(user_id=late.id, loai=LoaiThongBao.THU_MOI).all()
    assert len(notes) == 1 and "Họp mời muộn" in notes[0].noi_dung

    # cộng thêm vai trò cho người đã có mặt -> không gửi lại thư mời
    add_participant(meeting.id, {"user_id": late.id, "role": VaiTro.DON_VI_THAM_VAN}, secretary.id)
    assert Notification.query.filter_by(user_id=late.id, loai=LoaiThongBao.THU_MOI).count() == 1


def test_create_meeting_appoints_chosen_secretary(app):
    """Bổ nhiệm Thư ký ngay lúc lập cuộc họp: người được chọn làm Thư ký, còn người tạo vẫn ở lại
    danh sách với vai Thành viên (nếu bị bỏ hẳn ra thì họ mất luôn cuộc họp vừa lập khỏi màn hình
    của mình — danh sách lọc theo participant chứ không theo created_by)."""
    creator = _register("creator_sec1@example.com")
    chair = _register("chutri_sec1@example.com")
    secretary = _register("thuky_sec1@example.com")

    meeting = create_meeting(
        {
            "tieu_de": "Họp chỉ định thư ký",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
            "thu_ky_user_ids": [secretary.id],
        },
        creator.id,
    )

    assert get_participant(meeting.id, secretary.id).roles == [VaiTro.THU_KY]
    assert get_participant(meeting.id, creator.id).roles == [VaiTro.THANH_VIEN]


def test_create_meeting_defaults_secretary_to_creator(app):
    creator = _register("creator_sec2@example.com")
    chair = _register("chutri_sec2@example.com")

    meeting = create_meeting(
        {
            "tieu_de": "Họp không chỉ định thư ký",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        creator.id,
    )

    assert VaiTro.THU_KY in get_participant(meeting.id, creator.id).roles


def test_chair_hands_over_secretary_role(app):
    """Đổi Thư ký: chỉ Chủ trì giao vai; Thư ký cũ tự lùi về Thành viên, luôn đúng một Thư ký."""
    secretary, chair, member, meeting, participant = _setup_meeting_with_member(
        "thuky_rr1@example.com", "chutri_rr1@example.com", "member_rr1@example.com", "Họp chuyển thư ký"
    )
    # Thư ký tự giao cho người khác: không được — phải đích thân Chủ trì
    try:
        transfer_role(meeting.id, participant.id, VaiTro.THU_KY, secretary.id)
        assert False, "Chỉ Chủ trì mới đổi được Thư ký"
    except ValueError:
        pass

    transfer_role(meeting.id, participant.id, VaiTro.THU_KY, chair.id)
    assert get_participant(meeting.id, secretary.id).roles == [VaiTro.THANH_VIEN]
    assert VaiTro.THU_KY in get_participant(meeting.id, member.id).roles
    holders = [p for p in MeetingParticipant.query.filter_by(meeting_id=meeting.id) if VaiTro.THU_KY in p.roles]
    assert len(holders) == 1


def test_chair_transfers_chair_role(app):
    secretary, chair, member, meeting, participant = _setup_meeting_with_member(
        "thuky_rr5@example.com", "chutri_rr5@example.com", "member_rr5@example.com", "Họp chuyển chủ trì"
    )
    transfer_role(meeting.id, participant.id, VaiTro.CHU_TRI, chair.id)
    assert get_participant(meeting.id, chair.id).roles == [VaiTro.THANH_VIEN]
    assert VaiTro.CHU_TRI in get_participant(meeting.id, member.id).roles
    # Chủ trì cũ hết quyền đổi vai
    try:
        transfer_role(meeting.id, get_participant(meeting.id, chair.id).id, VaiTro.CHU_TRI, chair.id)
        assert False
    except ValueError:
        pass


def test_cannot_add_second_chair_or_secretary(app):
    secretary, chair, member, meeting, participant = _setup_meeting_with_member(
        "thuky_rr6@example.com", "chutri_rr6@example.com", "member_rr6@example.com", "Họp một thư ký"
    )
    for role in (VaiTro.THU_KY, VaiTro.CHU_TRI):
        try:
            add_participant(meeting.id, {"user_id": member.id, "role": role}, secretary.id)
            assert False, f"Không được thêm {role} thứ hai"
        except ValueError:
            pass


def test_cannot_remove_last_secretary_role(app):
    secretary, _chair, _member, meeting, _p = _setup_meeting_with_member(
        "thuky_rr2@example.com", "chutri_rr2@example.com", "member_rr2@example.com", "Họp thư ký cuối"
    )

    try:
        remove_role(meeting.id, get_participant(meeting.id, secretary.id).id, VaiTro.THU_KY, secretary.id)
        assert False, "Không được bỏ vai Thư ký cuối cùng của cuộc họp"
    except ValueError:
        pass


def test_cannot_remove_last_chair_role(app):
    secretary, chair, _member, meeting, _p = _setup_meeting_with_member(
        "thuky_rr3@example.com", "chutri_rr3@example.com", "member_rr3@example.com", "Họp chủ trì cuối"
    )

    try:
        remove_role(meeting.id, get_participant(meeting.id, chair.id).id, VaiTro.CHU_TRI, secretary.id)
        assert False, "Không được bỏ vai Chủ trì cuối cùng của cuộc họp"
    except ValueError:
        pass


def test_remove_role_keeps_other_roles(app):
    secretary, chair, member, meeting, participant = _setup_meeting_with_member(
        "thuky_rr4@example.com", "chutri_rr4@example.com", "member_rr4@example.com", "Họp bỏ 1 vai"
    )
    add_participant(meeting.id, {"user_id": member.id, "role": VaiTro.DON_VI_THAM_VAN}, secretary.id)

    updated = remove_role(meeting.id, participant.id, VaiTro.DON_VI_THAM_VAN, chair.id)

    assert updated.roles == [VaiTro.THANH_VIEN]


def test_member_cannot_remove_role(app):
    _secretary, _chair, member, meeting, participant = _setup_meeting_with_member(
        "thuky_rr5@example.com", "chutri_rr5@example.com", "member_rr5@example.com", "Họp phân quyền bỏ vai"
    )

    try:
        remove_role(meeting.id, participant.id, VaiTro.THANH_VIEN, member.id)
        assert False, "Thành viên thường không được bỏ vai trò của người khác"
    except ValueError:
        pass


def test_declining_requires_a_reason(app):
    _, _, member, meeting, _ = _setup_meeting_with_member(
        "thuky_vm1@example.com", "chutri_vm1@example.com", "member_vm1@example.com", "Họp vắng 1"
    )

    try:
        respond_invite(meeting.id, member.id, TrangThaiMoiHop.TU_CHOI)
        assert False, "Từ chối mà không nêu lý do thì phải bị chặn"
    except ValueError:
        pass

    # Khoảng trắng cũng không tính là lý do
    try:
        respond_invite(meeting.id, member.id, TrangThaiMoiHop.TU_CHOI, "   ")
        assert False, "Lý do toàn khoảng trắng thì phải bị chặn"
    except ValueError:
        pass


def test_declining_marks_absent_and_keeps_reason(app):
    _, _, member, meeting, participant = _setup_meeting_with_member(
        "thuky_vm2@example.com", "chutri_vm2@example.com", "member_vm2@example.com", "Họp vắng 2"
    )

    respond_invite(meeting.id, member.id, TrangThaiMoiHop.TU_CHOI, "  Đi công tác Hà Nội  ")
    assert participant.invite_status == TrangThaiMoiHop.TU_CHOI
    assert participant.ly_do_vang_mat == "Đi công tác Hà Nội"
    assert participant.attendance_status == TrangThaiDiemDanh.VANG_MAT

    absentees = list_absentees(meeting.id, member.id)
    assert [p.id for p in absentees] == [participant.id]


def test_changing_mind_clears_absence(app):
    _, _, member, meeting, participant = _setup_meeting_with_member(
        "thuky_vm3@example.com", "chutri_vm3@example.com", "member_vm3@example.com", "Họp vắng 3"
    )

    respond_invite(meeting.id, member.id, TrangThaiMoiHop.TU_CHOI, "Bận")
    respond_invite(meeting.id, member.id, TrangThaiMoiHop.DA_CHAP_NHAN)

    assert participant.ly_do_vang_mat is None
    assert participant.attendance_status == TrangThaiDiemDanh.CHUA_DIEM_DANH
    assert list_absentees(meeting.id, member.id) == []


def test_declining_does_not_overwrite_present_attendance(app):
    """Đã điểm danh CÓ MẶT rồi mới bấm từ chối: giữ nguyên CO_MAT, không tự xoá dấu đã có mặt."""
    _, _, member, meeting, participant = _setup_meeting_with_member(
        "thuky_vm4@example.com", "chutri_vm4@example.com", "member_vm4@example.com", "Họp vắng 4"
    )
    participant.attendance_status = TrangThaiDiemDanh.CO_MAT
    db.session.commit()

    respond_invite(meeting.id, member.id, TrangThaiMoiHop.TU_CHOI, "Phải về sớm")
    assert participant.attendance_status == TrangThaiDiemDanh.CO_MAT
    # Vẫn nằm trong danh sách vắng vì đã từ chối lời mời
    assert [p.id for p in list_absentees(meeting.id, member.id)] == [participant.id]


def test_listing_people_and_seats_does_not_query_per_person(app):
    """Số lượt hỏi CSDL không được tăng theo số người (45 người vào cùng lúc từng mất hơn một phút)."""
    from sqlalchemy import event

    from app.models import db
    from app.models.MeetingParticipant import MeetingParticipant
    from app.models.SeatingChart.seating_assignment import SeatingAssignment
    from app.services.meetingParticipant import list_participants
    from app.services.seatingChart import get_or_create_chart

    secretary = create_user("thuky_dem@example.com")
    chair = create_user("chutri_dem@example.com")
    meeting_id = create_meeting(
        {"tieu_de": "Đếm", "thoi_gian_bat_dau": "2026-08-20T09:00:00", "chu_tri_user_id": chair.id}, secretary.id
    ).id
    chart_id = get_or_create_chart(meeting_id).id

    def count(extra):
        for i in range(extra):
            u = create_user(f"dem{extra}_{i}@example.com")
            db.session.add(MeetingParticipant(meeting_id=meeting_id, user_id=u.id, roles=["THANH_VIEN"]))
            db.session.add(SeatingAssignment(seating_chart_id=chart_id, user_id=u.id, vi_tri=f"{extra}-{i}"))
        db.session.commit()
        db.session.expunge_all()
        seen = []
        event.listen(db.engine, "before_cursor_execute", lambda *a: seen.append(a[2]))
        [p.to_dict() for p in list_participants(meeting_id)]
        get_or_create_chart(meeting_id).to_dict()
        return len(seen)

    assert count(2) == count(20)
