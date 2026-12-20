from datetime import datetime, timedelta, timezone

from app.models import db
from app.models.Meeting import Meeting
from app.models.MeetingParticipant import MeetingParticipant
from app.models.enums import HinhThucThamDu, TrangThaiCuocHop, TrangThaiDiemDanh, TrangThaiMoiHop, VaiTro
from app.services.meetingParticipant import (
    assert_can_claim_in_room,
    assert_meeting_in_progress,
    assert_participant,
    assert_role,
    get_participant,
)
from app.helpers.QRTokenHelper import verify_pass_token
from app.helpers.EmailTemplate import fmt_vn
from app.helpers.errors import AppError, ErrorCode
from app.helpers.logger import setup_logger

logger = setup_logger()

ALLOWED_STATUSES = [
    TrangThaiDiemDanh.CO_MAT,
    TrangThaiDiemDanh.VANG_MAT,
]


def _mark_accepted_if_present(participant, status):
    """Đã CÓ MẶT thì coi như đã nhận lời mời — tránh cảnh vừa "Có mặt" vừa "Chờ phản hồi" (gặp
    thật 19/10 khi Thư ký điểm danh hộ người chưa bấm nhận lời). Lý do vắng cũ, nếu có, bỏ đi."""
    if status == TrangThaiDiemDanh.CO_MAT and participant.invite_status != TrangThaiMoiHop.DA_CHAP_NHAN:
        participant.invite_status = TrangThaiMoiHop.DA_CHAP_NHAN
        participant.ly_do_vang_mat = None


def _announce_check_in(meeting_id, participants, cach, by_user_id=None):
    """Gửi thư "đã điểm danh" cho những người VỪA chuyển sang Có mặt (gọi sau commit). Lỗi gửi thư chỉ ghi
    log, không làm hỏng việc điểm danh. `cach`: QUET_THE / DIEM_DANH_HO / TU_DIEM_DANH / TRUC_TUYEN."""
    if not participants:
        return
    try:
        from app.services.meetingMail import notify_checked_in  # import muộn: tránh vòng import

        meeting = db.session.get(Meeting, meeting_id)
        if meeting:
            notify_checked_in(meeting, participants, cach, by_user_id)
    except Exception as e:
        logger.error(f"Không gửi được thư điểm danh (cuộc họp {meeting_id}): {e}")


def _stamp_arrival(participant, status, now=None):
    """Giờ đến là lần ĐẦU có mặt: bấm hoặc quét lại không làm người đến sớm thành đến trễ."""
    if (
        status == TrangThaiDiemDanh.CO_MAT
        and participant.attendance_status == TrangThaiDiemDanh.CO_MAT
        and participant.checked_in_at
    ):
        return
    participant.checked_in_at = now or datetime.now(timezone.utc)


def check_in(meeting_id, current_user_id, status=TrangThaiDiemDanh.CO_MAT, hinh_thuc_tham_du=None):
    """Tự điểm danh hoặc báo vắng. Thành viên chỉ tự báo có mặt được khi dự TRỰC TUYẾN: dự tại phòng thì
    phải đưa thẻ cho người điều hành quét, nên ở nhà không tự tính là có mặt ở phòng được."""
    if status not in ALLOWED_STATUSES:
        raise ValueError("attendance_status không hợp lệ.")
    if hinh_thuc_tham_du is not None and hinh_thuc_tham_du not in HinhThucThamDu.ALL:
        raise ValueError("hinh_thuc_tham_du không hợp lệ.")

    participant = get_participant(meeting_id, current_user_id)
    if not participant:
        raise AppError(ErrorCode.NOT_MEETING_PARTICIPANT, "Bạn không thuộc danh sách tham dự cuộc họp này.")
    assert_meeting_in_progress(meeting_id, "điểm danh")
    if status == TrangThaiDiemDanh.CO_MAT and (hinh_thuc_tham_du or participant.hinh_thuc_tham_du) != HinhThucThamDu.TRUC_TUYEN:
        assert_can_claim_in_room(participant)
    meeting = db.session.get(Meeting, meeting_id)
    if meeting and meeting.khoa_diem_danh:
        raise AppError(
            ErrorCode.ATTENDANCE_LOCKED,
            "Điểm danh đã khoá. Cần điểm danh thì nhờ Thư ký hoặc Chủ trì điểm danh hộ.",
        )

    was_present = participant.attendance_status == TrangThaiDiemDanh.CO_MAT
    try:
        _stamp_arrival(participant, status)
        participant.attendance_status = status
        if hinh_thuc_tham_du and status == TrangThaiDiemDanh.CO_MAT:
            participant.hinh_thuc_tham_du = hinh_thuc_tham_du
        _mark_accepted_if_present(participant, status)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi điểm danh: {str(e)}")
    if status == TrangThaiDiemDanh.CO_MAT and not was_present:
        _announce_check_in(meeting_id, [participant], "TU_DIEM_DANH")
    return participant


def set_attendance_for_participant(meeting_id, participant_id, current_user_id, status):
    """Chủ trì/Thư ký/người giữ quyền tạm thời Hỗ trợ điều hành điểm danh thay cho người không tự
    thao tác được."""
    assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI, VaiTro.THU_KY, VaiTro.HO_TRO_DIEU_HANH])
    if status not in ALLOWED_STATUSES:
        raise ValueError("attendance_status không hợp lệ.")

    participant = MeetingParticipant.query.filter_by(id=participant_id, meeting_id=meeting_id).first()
    if not participant:
        raise ValueError("Không tìm thấy người tham dự.")

    was_present = participant.attendance_status == TrangThaiDiemDanh.CO_MAT
    try:
        _stamp_arrival(participant, status)
        participant.attendance_status = status
        _mark_accepted_if_present(participant, status)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi điểm danh: {str(e)}")
    if status == TrangThaiDiemDanh.CO_MAT and not was_present:
        self_mark = participant.user_id == current_user_id
        _announce_check_in(
            meeting_id, [participant], "TU_DIEM_DANH" if self_mark else "DIEM_DANH_HO", None if self_mark else current_user_id
        )
    return participant


def bulk_set_attendance(meeting_id, participant_ids, current_user_id, status):
    """Điểm danh hộ nhiều người cùng lúc (tích chọn nhiều dòng rồi điểm danh 1 lượt)."""
    assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI, VaiTro.THU_KY, VaiTro.HO_TRO_DIEU_HANH])
    if status not in (TrangThaiDiemDanh.CO_MAT, TrangThaiDiemDanh.VANG_MAT):
        raise ValueError("Điểm danh hàng loạt chỉ hỗ trợ trạng thái Có mặt hoặc Vắng mặt.")
    if not participant_ids:
        raise ValueError("Cần chọn ít nhất 1 người tham dự.")

    participants = MeetingParticipant.query.filter(
        MeetingParticipant.meeting_id == meeting_id,
        MeetingParticipant.id.in_(participant_ids),
    ).all()
    if len(participants) != len(set(participant_ids)):
        raise ValueError("Có người tham dự không thuộc cuộc họp này.")

    newly = [p for p in participants if p.attendance_status != TrangThaiDiemDanh.CO_MAT]
    try:
        now = datetime.now(timezone.utc)
        for participant in participants:
            _stamp_arrival(participant, status, now)
            participant.attendance_status = status
            _mark_accepted_if_present(participant, status)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi điểm danh hàng loạt: {str(e)}")
    if status == TrangThaiDiemDanh.CO_MAT:
        _announce_check_in(meeting_id, newly, "DIEM_DANH_HO", current_user_id)
    return participants


def _assert_pass_of_this_meeting(token, meeting_id):
    """Thẻ thật (đúng chữ ký) nhưng của cuộc họp KHÁC → nói rõ là cuộc họp nào, hay gặp khi một người có nhiều
    thư mời (vd tạo thử nhiều cuộc họp cùng tên) rồi mở nhầm thư."""
    parts = (token or "").strip().split(".")
    if len(parts) != 4 or not parts[1].isdigit() or int(parts[1]) == int(meeting_id):
        return
    other_id = int(parts[1])
    try:
        verify_pass_token(token, other_id)
    except AppError:
        return  # thẻ giả — để verify_pass_token bên dưới báo "không hợp lệ"
    other = db.session.get(Meeting, other_id)
    name = f'"{other.tieu_de}"' if other else "khác"
    raise AppError(ErrorCode.VALIDATION_ERROR, f"Thẻ này là của cuộc họp {name}, không phải cuộc họp đang quét.")


def _assert_pass_window_open(meeting_id):
    from config import Config

    meeting = db.session.get(Meeting, meeting_id)
    if not meeting:
        raise AppError(ErrorCode.MEETING_NOT_FOUND, "Không tìm thấy cuộc họp.")
    if meeting.trang_thai == TrangThaiCuocHop.DANG_DIEN_RA:
        return
    opens_at = meeting.thoi_gian_bat_dau - timedelta(minutes=Config.PASS_CHECKIN_OPEN_MINUTES)
    if meeting.trang_thai == TrangThaiCuocHop.DA_LEN_LICH:
        if datetime.now(timezone.utc).replace(tzinfo=None) >= opens_at:
            return
        raise AppError(
            ErrorCode.INVALID_STATE,
            f"Chưa tới giờ điểm danh: quét được từ {fmt_vn(opens_at)} "
            f"({Config.PASS_CHECKIN_OPEN_MINUTES} phút trước giờ họp).",
        )
    raise AppError(
        ErrorCode.INVALID_STATE,
        "Cuộc họp đã kết thúc hoặc đã huỷ." if meeting.trang_thai in (TrangThaiCuocHop.DA_KET_THUC, TrangThaiCuocHop.DA_HUY)
        else "Cuộc họp chưa gửi thư mời nên chưa điểm danh được.",
    )


def check_in_with_pass(meeting_id, current_user_id, token):
    """Thư ký/Chủ trì/Hỗ trợ quét THẺ ĐIỂM DANH (mã QR riêng của từng người, gửi kèm thư mời) mà người
    dự đưa ra ở cửa phòng → điểm danh CÓ MẶT tại phòng cho người đó. Vẫn được khi điểm danh đã khoá:
    khoá chỉ chặn tự điểm danh, còn đây là người điều hành trực tiếp xác nhận.

    Mở từ PASS_CHECKIN_OPEN_MINUTES phút trước giờ họp (cuộc họp đã lên lịch) tới khi kết thúc — người dự đến
    sớm thì Thư ký quét luôn ở cửa, không phải chờ bấm Bắt đầu.

    Trả về (participant, da_diem_danh_truoc) — quét lại người đã có mặt thì không ghi đè giờ đến."""
    assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI, VaiTro.THU_KY, VaiTro.HO_TRO_DIEU_HANH])
    _assert_pass_of_this_meeting(token, meeting_id)
    user_id = verify_pass_token(token, meeting_id)
    _assert_pass_window_open(meeting_id)
    participant = get_participant(meeting_id, user_id)
    if not participant:
        raise AppError(ErrorCode.NOT_MEETING_PARTICIPANT, "Chủ thẻ không còn trong danh sách tham dự cuộc họp này.")
    if participant.attendance_status == TrangThaiDiemDanh.CO_MAT:
        if participant.hinh_thuc_tham_du == HinhThucThamDu.TRUC_TIEP:
            return participant, True
        # Đã tự điểm danh trực tuyến nhưng thẻ được quét ngay tại phòng ⇒ thực ra đang ở phòng.
        participant.hinh_thuc_tham_du = HinhThucThamDu.TRUC_TIEP
        db.session.commit()
        return participant, False

    try:
        _stamp_arrival(participant, TrangThaiDiemDanh.CO_MAT)
        participant.attendance_status = TrangThaiDiemDanh.CO_MAT
        participant.hinh_thuc_tham_du = HinhThucThamDu.TRUC_TIEP
        _mark_accepted_if_present(participant, TrangThaiDiemDanh.CO_MAT)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi điểm danh: {str(e)}")
    _announce_check_in(meeting_id, [participant], "QUET_THE", current_user_id)
    return participant, False


def auto_check_in_online(meeting_id, current_user_id):
    """Tự điểm danh trực tuyến khi người dự mở tab "Trong cuộc họp" (kể cả đi từ nút trong thư mời).

    Chỉ áp dụng cho người đã chọn dự trực tuyến, hoặc chưa phản hồi thư mời và không giữ vai trò điều
    hành. Người đã nhận dự TẠI PHÒNG thì không tự tính: mở link ở nhà không chứng minh có mặt ở phòng.
    Trả về (participant, kết quả): checked_in / already / not_live / locked / not_attending / in_person."""
    participant = get_participant(meeting_id, current_user_id)
    if not participant:
        raise AppError(ErrorCode.NOT_MEETING_PARTICIPANT, "Bạn không thuộc danh sách tham dự cuộc họp này.")
    meeting = db.session.get(Meeting, meeting_id)
    if not meeting or meeting.trang_thai != TrangThaiCuocHop.DANG_DIEN_RA:
        return participant, "not_live"
    if participant.attendance_status == TrangThaiDiemDanh.CO_MAT:
        return participant, "already"
    if participant.attendance_status != TrangThaiDiemDanh.CHUA_DIEM_DANH:
        return participant, "not_attending"  # đã báo vắng: tôn trọng khai báo trước đó
    if meeting.khoa_diem_danh:
        return participant, "locked"

    chose_online = participant.hinh_thuc_tham_du == HinhThucThamDu.TRUC_TUYEN
    is_operator = any(r in (VaiTro.CHU_TRI, VaiTro.THU_KY, VaiTro.HO_TRO_DIEU_HANH) for r in participant.roles or [])
    undecided = participant.invite_status == TrangThaiMoiHop.CHO_PHAN_HOI and not is_operator
    if not (chose_online or undecided):
        return participant, "in_person"

    try:
        _stamp_arrival(participant, TrangThaiDiemDanh.CO_MAT)
        participant.attendance_status = TrangThaiDiemDanh.CO_MAT
        participant.hinh_thuc_tham_du = HinhThucThamDu.TRUC_TUYEN
        _mark_accepted_if_present(participant, TrangThaiDiemDanh.CO_MAT)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi tự điểm danh: {str(e)}")
    _announce_check_in(meeting_id, [participant], "TRUC_TUYEN")
    return participant, "checked_in"


def set_attendance_lock(meeting_id, current_user_id, locked):
    """Thư ký/Chủ trì khoá (hoặc mở lại) điểm danh — thường khoá sau khi họp được một lúc để chốt sĩ
    số, không cho ai đến muộn tự bấm "Có mặt" nữa."""
    assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI, VaiTro.THU_KY])
    meeting = db.session.get(Meeting, meeting_id)
    if not meeting:
        raise AppError(ErrorCode.MEETING_NOT_FOUND, "Không tìm thấy cuộc họp.")
    meeting.khoa_diem_danh = bool(locked)
    db.session.commit()
    return meeting


def get_attendance_stats_for_user(meeting_id, current_user_id):
    assert_participant(meeting_id, current_user_id)
    return get_attendance_stats(meeting_id)


def get_attendance_stats(meeting_id):
    participants = MeetingParticipant.query.filter_by(meeting_id=meeting_id).all()
    by_status = {
        TrangThaiDiemDanh.CHUA_DIEM_DANH: 0,
        TrangThaiDiemDanh.CO_MAT: 0,
        TrangThaiDiemDanh.VANG_MAT: 0,
    }
    # Trong số người CÓ MẶT: bao nhiêu người tại phòng, bao nhiêu người từ xa.
    present_by_mode = {HinhThucThamDu.TRUC_TIEP: 0, HinhThucThamDu.TRUC_TUYEN: 0}
    for p in participants:
        by_status[p.attendance_status] = by_status.get(p.attendance_status, 0) + 1
        if p.attendance_status == TrangThaiDiemDanh.CO_MAT:
            present_by_mode[p.hinh_thuc_tham_du] = present_by_mode.get(p.hinh_thuc_tham_du, 0) + 1

    meeting = db.session.get(Meeting, meeting_id)
    return {
        "meeting_id": meeting_id,
        # Gửi kèm trong sự kiện attendance_updated nên mọi máy biết ngay khi điểm danh bị khoá/mở.
        "khoa_diem_danh": bool(meeting and meeting.khoa_diem_danh),
        "total": len(participants),
        "by_status": by_status,
        "present_by_mode": present_by_mode,
        "participants": [p.to_dict() for p in participants],
    }
