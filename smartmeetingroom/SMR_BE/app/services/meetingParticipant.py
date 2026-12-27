from sqlalchemy.orm import joinedload

from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.Meeting import Meeting
from app.models.MeetingParticipant import MeetingParticipant
from app.models.User import User
from app.models.enums import HinhThucThamDu, TrangThaiCuocHop, TrangThaiDiemDanh, TrangThaiMoiHop, VaiTro


def get_participant(meeting_id, user_id):
    return MeetingParticipant.query.filter_by(meeting_id=meeting_id, user_id=user_id).first()


def get_participant_roles(meeting_id, user_id):
    participant = get_participant(meeting_id, user_id)
    return participant.roles if participant else []


def assert_participant(meeting_id, user_id):
    """Raise ValueError nếu user không phải participant của cuộc họp này — chặn xem dữ liệu
    (tài liệu, điểm danh, chương trình họp...) của cuộc họp mà mình không tham gia, kể cả ở
    những API chỉ yêu cầu "đăng nhập" (không gắn với 1 role cụ thể)."""
    if not get_participant(meeting_id, user_id):
        raise AppError(ErrorCode.NOT_MEETING_PARTICIPANT, "Bạn không thuộc cuộc họp này.")


def assert_meeting_status(meeting_id, allowed_statuses, action="thao tác này"):
    """Raise INVALID_STATE nếu cuộc họp không ở 1 trong allowed_statuses — chặn các thao tác "trong
    phiên" (điểm danh, phát biểu, biểu quyết, mic, chia sẻ màn hình...) khi cuộc họp chưa bắt đầu
    hoặc đã kết thúc/huỷ."""
    meeting = db.session.get(Meeting, meeting_id)
    if not meeting:
        raise AppError(ErrorCode.MEETING_NOT_FOUND, "Không tìm thấy cuộc họp.")
    if meeting.trang_thai not in allowed_statuses:
        raise AppError(
            ErrorCode.INVALID_STATE,
            f"Cuộc họp đang ở trạng thái {meeting.trang_thai}, không thể {action}.",
        )
    return meeting


def assert_meeting_in_progress(meeting_id, action="thao tác này"):
    return assert_meeting_status(meeting_id, (TrangThaiCuocHop.DANG_DIEN_RA,), action)


def assert_can_claim_in_room(participant):
    """Có mặt TẠI PHÒNG chỉ được tính khi có người điều hành xác nhận (quét thẻ hoặc điểm danh hộ).
    Riêng người điều hành tự xác nhận được cho mình, phòng khi điện thoại trục trặc."""
    operators = (VaiTro.CHU_TRI, VaiTro.THU_KY, VaiTro.HO_TRO_DIEU_HANH)
    if not any(r in operators for r in participant.roles or []):
        raise AppError(
            ErrorCode.ROLE_NOT_ALLOWED,
            "Dự tại phòng: hãy đưa thẻ điểm danh cho Thư ký quét, hoặc nhờ Thư ký điểm danh hộ.",
        )


def assert_role(meeting_id, user_id, allowed_roles):
    """Raise ValueError nếu user không có BẤT KỲ vai trò nào trong allowed_roles ở cuộc họp này
    (1 user có thể giữ nhiều vai trò cùng lúc — vd vừa THU_KY vừa CHU_TRI)."""
    roles = get_participant_roles(meeting_id, user_id)
    if not any(role in allowed_roles for role in roles):
        raise AppError(ErrorCode.ROLE_NOT_ALLOWED, "Bạn không có quyền thực hiện thao tác này trong cuộc họp.")
    return roles


def list_participants(meeting_id):
    # nạp kèm người + đơn vị: to_dict cần cả hai, để lười thì mỗi người thêm một lượt hỏi CSDL
    return (
        MeetingParticipant.query.filter_by(meeting_id=meeting_id)
        .options(joinedload(MeetingParticipant.user).joinedload(User.don_vi))
        .all()
    )


def list_participants_for_user(meeting_id, current_user_id):
    assert_participant(meeting_id, current_user_id)
    return list_participants(meeting_id)


def add_participant(meeting_id, data, current_user_id):
    """Thêm 1 vai trò cho user trong cuộc họp. Nếu user đã có mặt (đang giữ vai trò khác),
    CỘNG THÊM vai trò mới vào cùng 1 dòng thay vì tạo dòng mới hoặc báo lỗi trùng."""
    assert_role(meeting_id, current_user_id, [VaiTro.THU_KY, VaiTro.CHU_TRI])

    user_id = data.get("user_id")
    role = data.get("role")
    if not user_id or role not in VaiTro.ALL:
        raise ValueError("user_id và role hợp lệ là bắt buộc.")

    if role in SINGLE_ROLES:
        label = _ROLE_LABEL[role]
        raise ValueError(
            f"Mỗi cuộc họp chỉ có một {label}. Thêm người này vào cuộc họp với vai trò khác, "
            f"rồi Chủ trì giao vai {label} cho họ."
        )

    if role != VaiTro.THANH_VIEN:
        target_user = db.session.get(User, user_id)
        if target_user and target_user.is_guest:
            raise ValueError("Tài khoản khách chỉ có thể tham dự cuộc họp với vai trò Thành viên.")

    participant = get_participant(meeting_id, user_id)
    if participant and role in participant.roles:
        raise ValueError("Người dùng đã có vai trò này trong cuộc họp.")
    chuc_danh = clean_title(data.get("chuc_danh")) if "chuc_danh" in data else None

    is_new = participant is None
    try:
        if participant:
            participant.roles = [*participant.roles, role]
        else:
            participant = MeetingParticipant(meeting_id=meeting_id, user_id=user_id, roles=[role])
            db.session.add(participant)
        if chuc_danh:
            participant.chuc_danh = chuc_danh
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi thêm người tham dự: {str(e)}")

    # Người mới được thêm SAU khi thư mời đã gửi (cuộc họp đã lên lịch / đang diễn ra) thì gửi thư
    # mời riêng ngay cho họ — không thì họ không bao giờ nhận được (thư mời tự động chỉ gửi 1 lần lúc
    # chốt tài liệu, xem services/notification.py::send_meeting_invitations).
    if is_new:
        from app.models.Meeting import Meeting  # import muộn tránh vòng import
        from app.models.enums import TrangThaiCuocHop
        from app.services.notification import send_invitation_to_user

        meeting = db.session.get(Meeting, meeting_id)
        if meeting and meeting.trang_thai in (TrangThaiCuocHop.DA_LEN_LICH, TrangThaiCuocHop.DANG_DIEN_RA):
            send_invitation_to_user(meeting_id, user_id)

    return participant


def respond_invite(meeting_id, current_user_id, status, ly_do_vang_mat=None, hinh_thuc_tham_du=None):
    """Phản hồi lời mời. Từ chối thì BẮT BUỘC nêu lý do — người
    điều hành cần biết vì sao vắng để còn bố trí người thay / dời lịch, chứ không chỉ thấy con số.
    Nhận lời thì chọn luôn tham dự trực tiếp hay trực tuyến (bỏ trống = giữ như cũ)."""
    if status not in (TrangThaiMoiHop.DA_CHAP_NHAN, TrangThaiMoiHop.TU_CHOI):
        raise ValueError("status không hợp lệ.")
    if hinh_thuc_tham_du is not None and hinh_thuc_tham_du not in HinhThucThamDu.ALL:
        raise ValueError("hinh_thuc_tham_du không hợp lệ.")

    ly_do = (ly_do_vang_mat or "").strip()
    if status == TrangThaiMoiHop.TU_CHOI and not ly_do:
        raise ValueError("Phải nhập lý do vắng mặt khi từ chối lời mời.")

    participant = get_participant(meeting_id, current_user_id)
    if not participant:
        raise AppError(ErrorCode.NOT_MEETING_PARTICIPANT, "Bạn không thuộc danh sách tham dự cuộc họp này.")
    # Đổi ý được nhiều lần (nhận rồi bận / từ chối rồi sắp xếp được) — chỉ khoá khi họp đã xong/huỷ.
    assert_meeting_status(
        meeting_id,
        (TrangThaiCuocHop.DANG_CHUAN_BI_TAI_LIEU, TrangThaiCuocHop.DA_LEN_LICH, TrangThaiCuocHop.DANG_DIEN_RA),
        "phản hồi lời mời",
    )

    if status == TrangThaiMoiHop.DA_CHAP_NHAN and hinh_thuc_tham_du:
        _assert_not_turning_online_into_in_room(participant, hinh_thuc_tham_du)

    try:
        participant.invite_status = status
        if status == TrangThaiMoiHop.TU_CHOI:
            participant.ly_do_vang_mat = ly_do
            # Báo vắng trước thì coi như vắng luôn, khỏi phải chờ điểm danh.
            # Chỉ đổi khi họ CHƯA thực sự có mặt — đã CO_MAT thì giữ nguyên.
            if participant.attendance_status == TrangThaiDiemDanh.CHUA_DIEM_DANH:
                participant.attendance_status = TrangThaiDiemDanh.VANG_MAT
        else:
            participant.ly_do_vang_mat = None
            if hinh_thuc_tham_du:
                participant.hinh_thuc_tham_du = hinh_thuc_tham_du
            # Đổi ý sang tham dự: gỡ dấu vắng đã đặt ở trên, trả về chờ điểm danh.
            if participant.attendance_status == TrangThaiDiemDanh.VANG_MAT:
                participant.attendance_status = TrangThaiDiemDanh.CHUA_DIEM_DANH
        db.session.commit()
        return participant
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi phản hồi lời mời: {str(e)}")


def _assert_not_turning_online_into_in_room(participant, hinh_thuc_tham_du):
    """Đã điểm danh trực tuyến thì không tự đổi thành tại phòng được: cách đó lách được việc quét thẻ."""
    if (
        hinh_thuc_tham_du == HinhThucThamDu.TRUC_TIEP
        and participant.attendance_status == TrangThaiDiemDanh.CO_MAT
        and participant.hinh_thuc_tham_du == HinhThucThamDu.TRUC_TUYEN
    ):
        assert_can_claim_in_room(participant)


def set_attendance_mode(meeting_id, current_user_id, hinh_thuc_tham_du, participant_id=None):
    """Đổi hình thức tham dự. Không có participant_id = tự đổi cho mình; có = Chủ trì/Thư ký/Hỗ trợ
    điều hành sửa giúp người khác (vd người dự gọi báo chọn nhầm)."""
    if hinh_thuc_tham_du not in HinhThucThamDu.ALL:
        raise ValueError("hinh_thuc_tham_du không hợp lệ.")

    if participant_id is None:
        participant = get_participant(meeting_id, current_user_id)
        if not participant:
            raise AppError(ErrorCode.NOT_MEETING_PARTICIPANT, "Bạn không thuộc danh sách tham dự cuộc họp này.")
        _assert_not_turning_online_into_in_room(participant, hinh_thuc_tham_du)
    else:
        assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI, VaiTro.THU_KY, VaiTro.HO_TRO_DIEU_HANH])
        participant = MeetingParticipant.query.filter_by(id=participant_id, meeting_id=meeting_id).first()
        if not participant:
            raise ValueError("Không tìm thấy người tham dự.")

    assert_meeting_status(
        meeting_id,
        (TrangThaiCuocHop.DANG_CHUAN_BI_TAI_LIEU, TrangThaiCuocHop.DA_LEN_LICH, TrangThaiCuocHop.DANG_DIEN_RA),
        "đổi hình thức tham dự",
    )

    try:
        participant.hinh_thuc_tham_du = hinh_thuc_tham_du
        db.session.commit()
        return participant
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi đổi hình thức tham dự: {str(e)}")


def list_absentees(meeting_id, current_user_id):
    """Danh sách vắng mặt của cuộc họp — người đã từ chối lời mời hoặc bị đánh dấu vắng khi điểm
    danh. Ai trong cuộc họp cũng xem được, giống danh sách tham dự."""
    assert_participant(meeting_id, current_user_id)
    return (
        MeetingParticipant.query.filter(
            MeetingParticipant.meeting_id == meeting_id,
            db.or_(
                MeetingParticipant.invite_status == TrangThaiMoiHop.TU_CHOI,
                MeetingParticipant.attendance_status == TrangThaiDiemDanh.VANG_MAT,
            ),
        )
        .order_by(MeetingParticipant.id)
        .all()
    )


TITLE_MAX = 150


def clean_title(value):
    """Chuẩn hoá chức danh: gộp khoảng trắng, rỗng → None, tối đa TITLE_MAX ký tự."""
    text = " ".join(str(value or "").split())
    if len(text) > TITLE_MAX:
        raise ValueError(f"Chức danh tối đa {TITLE_MAX} ký tự.")
    return text or None


def set_participant_title(meeting_id, participant_id, chuc_danh, current_user_id):
    """Thư ký / Chủ trì đặt chức danh trong cuộc họp cho một người dự (bỏ trống = xoá). Cuộc họp đã huỷ thì
    thôi; đã kết thúc vẫn sửa được — biên bản và danh sách điểm danh xuất sau buổi họp vẫn cần đúng chức danh."""
    assert_role(meeting_id, current_user_id, [VaiTro.THU_KY, VaiTro.CHU_TRI])
    participant = MeetingParticipant.query.filter_by(id=participant_id, meeting_id=meeting_id).first()
    if not participant:
        raise AppError(ErrorCode.NOT_FOUND, "Không tìm thấy người tham dự.")
    if participant.meeting and participant.meeting.trang_thai == TrangThaiCuocHop.DA_HUY:
        raise AppError(ErrorCode.INVALID_STATE, "Cuộc họp đã huỷ.")
    participant.chuc_danh = clean_title(chuc_danh)
    db.session.commit()
    return participant


def set_assist_role(meeting_id, participant_id, granted, current_user_id):
    """Chủ trì gán/bỏ quyền TẠM THỜI 'Hỗ trợ điều hành' cho 1 người tham dự đang có trong cuộc
    họp — chỉ thêm/bớt đúng 1 vai trò này, không đụng tới các vai trò khác họ đang giữ."""
    assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI])

    participant = MeetingParticipant.query.filter_by(id=participant_id, meeting_id=meeting_id).first()
    if not participant:
        raise ValueError("Không tìm thấy người tham dự.")
    if participant.user_id == current_user_id:
        raise ValueError("Chủ trì không cần tự gán vai trò hỗ trợ điều hành cho chính mình.")
    if granted and participant.user and participant.user.is_guest:
        raise ValueError("Tài khoản khách không thể được gán vai trò hỗ trợ điều hành.")

    roles = list(participant.roles)
    has_role = VaiTro.HO_TRO_DIEU_HANH in roles
    if granted and not has_role:
        roles.append(VaiTro.HO_TRO_DIEU_HANH)
    elif not granted and has_role:
        roles.remove(VaiTro.HO_TRO_DIEU_HANH)
    else:
        return participant

    try:
        participant.roles = roles
        db.session.commit()
        return participant
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi cập nhật vai trò hỗ trợ điều hành: {str(e)}")


# Mỗi cuộc họp có ĐÚNG MỘT Chủ trì và ĐÚNG MỘT Thư ký (một người có thể kiêm cả hai). Đây là chủ ý của SMR: một đầu mối
# rõ ràng cho mỗi việc. Đổi người giữ vai chỉ qua transfer_role, do chính Chủ trì làm.
SINGLE_ROLES = (VaiTro.CHU_TRI, VaiTro.THU_KY)

# Tên vai trò để ghép vào thông báo lỗi (người dùng không đọc mã THU_KY/CHU_TRI).
_ROLE_LABEL = {
    VaiTro.CHU_TRI: "Chủ trì",
    VaiTro.THU_KY: "Thư ký",
    VaiTro.THANH_VIEN: "Thành viên",
    VaiTro.DON_VI_THAM_VAN: "Đơn vị tham vấn",
    VaiTro.HO_TRO_DIEU_HANH: "Hỗ trợ điều hành",
}


def transfer_role(meeting_id, participant_id, role, current_user_id):
    """Chủ trì GIAO vai Chủ trì hoặc Thư ký cho một người đang có trong cuộc họp. Người đang giữ vai đó (kể cả
    chính Chủ trì khi chuyển quyền chủ trì) bỏ vai, hết vai nào thì lùi về Thành viên — sau thao tác vẫn đúng
    một người giữ mỗi vai. Chỉ Chủ trì làm được: đổi Thư ký phải do đích thân Chủ trì quyết."""
    if role not in SINGLE_ROLES:
        raise ValueError("Chỉ giao được vai Chủ trì hoặc Thư ký.")
    assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI])
    label = _ROLE_LABEL[role]

    meeting = db.session.get(Meeting, meeting_id)
    if not meeting or meeting.trang_thai in (TrangThaiCuocHop.DA_HUY, TrangThaiCuocHop.DA_KET_THUC):
        raise AppError(ErrorCode.INVALID_STATE, "Cuộc họp đã kết thúc hoặc đã huỷ, không đổi vai trò được nữa.")

    target = MeetingParticipant.query.filter_by(id=participant_id, meeting_id=meeting_id).first()
    if not target:
        raise ValueError("Không tìm thấy người tham dự.")
    if target.user and target.user.is_guest:
        raise ValueError(f"Tài khoản khách (ngoài trường) không giữ được vai {label}.")

    holders = [
        p for p in MeetingParticipant.query.filter_by(meeting_id=meeting_id).all() if role in (p.roles or [])
    ]
    if holders == [target]:
        return target

    if role == VaiTro.CHU_TRI:
        # Người nhận đang chủ trì cuộc họp khác trùng giờ thì chặn như lúc tạo họp
        from app.services.meeting import assert_no_schedule_conflict  # import muộn: meeting → meetingParticipant

        assert_no_schedule_conflict(
            meeting.thoi_gian_bat_dau, meeting.thoi_gian_ket_thuc, chair_user_id=target.user_id, exclude_meeting_id=meeting_id
        )

    try:
        for p in holders:
            if p is target:
                continue
            p.roles = [r for r in p.roles if r != role] or [VaiTro.THANH_VIEN]
        roles = [r for r in (target.roles or []) if r != VaiTro.HO_TRO_DIEU_HANH or role != VaiTro.CHU_TRI]
        if role not in roles:
            roles.append(role)
        target.roles = roles
        db.session.commit()
        return target
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi giao vai {label}: {str(e)}")


def remove_role(meeting_id, participant_id, role, current_user_id):
    """Bỏ MỘT vai trò của 1 người tham dự mà KHÔNG xoá họ khỏi cuộc họp — đây là cách chuyển giao
    Thư ký/Chủ trì: bổ nhiệm thêm người mới rồi bỏ vai của người cũ.

    Không cho bỏ vai Thư ký/Chủ trì cuối cùng (cuộc họp sẽ không còn ai điều hành được). Bỏ hết vai
    thì người đó lùi về Thành viên chứ không biến mất khỏi danh sách."""
    assert_role(meeting_id, current_user_id, [VaiTro.THU_KY, VaiTro.CHU_TRI])

    if role not in VaiTro.ALL:
        raise ValueError("Vai trò không hợp lệ.")

    participant = MeetingParticipant.query.filter_by(id=participant_id, meeting_id=meeting_id).first()
    if not participant:
        raise ValueError("Không tìm thấy người tham dự.")
    if role not in (participant.roles or []):
        raise ValueError("Người này không giữ vai trò đó.")

    if role in SINGLE_ROLES:
        label = _ROLE_LABEL[role]
        raise AppError(
            ErrorCode.INVALID_STATE,
            f"Cuộc họp luôn phải có một {label} nên không bỏ vai này được. Muốn đổi người, Chủ trì giao vai "
            f"{label} cho người khác — người đang giữ sẽ tự chuyển về Thành viên.",
        )

    remaining = [r for r in participant.roles if r != role] or [VaiTro.THANH_VIEN]

    try:
        participant.roles = remaining
        db.session.commit()
        return participant
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi bỏ vai trò: {str(e)}")


def remove_participant(meeting_id, participant_id, current_user_id):
    assert_role(meeting_id, current_user_id, [VaiTro.THU_KY])

    participant = MeetingParticipant.query.filter_by(id=participant_id, meeting_id=meeting_id).first()
    if not participant:
        raise ValueError("Không tìm thấy người tham dự.")

    # Đã phản hồi lời mời (chấp nhận/từ chối) rồi thì phản hồi đó là dữ liệu cần giữ lại — chỉ được
    # xoá thẳng khỏi danh sách khi lời mời còn đang CHỜ phản hồi (chưa ai làm gì với nó cả).
    if participant.invite_status != TrangThaiMoiHop.CHO_PHAN_HOI:
        raise ValueError("Người này đã phản hồi lời mời, không thể xoá khỏi danh sách nữa.")

    for required_role in SINGLE_ROLES:
        if required_role in participant.roles:
            label = _ROLE_LABEL[required_role]
            raise ValueError(
                f"Chưa xoá được người này vì họ đang là {label}. Chủ trì giao vai {label} cho người khác trước, rồi mới xoá."
            )

    from app.models.SpeakingRequest import SpeakingRequest
    from app.models.enums import TrangThaiPhatBieu

    try:
        # Đang xếp hàng / đang giữ lượt phát biểu mà bị đưa ra khỏi cuộc họp: bỏ lượt, khỏi kẹt người xếp sau.
        SpeakingRequest.query.filter(
            SpeakingRequest.meeting_id == meeting_id,
            SpeakingRequest.user_id == participant.user_id,
            SpeakingRequest.trang_thai.in_([TrangThaiPhatBieu.DANG_CHO, TrangThaiPhatBieu.DA_CHAP_NHAN]),
        ).update({"trang_thai": TrangThaiPhatBieu.DA_HUY}, synchronize_session=False)
        db.session.delete(participant)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi xoá người tham dự: {str(e)}")
