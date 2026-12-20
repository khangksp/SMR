from datetime import datetime, timezone

from app.models import db
from app.models.Meeting import Meeting
from app.models.MeetingParticipant import MeetingParticipant
from app.models.Notification import Notification
from app.models.SupportRequest import SupportRequest
from app.models.enums import LoaiThongBao, TrangThaiYeuCauHoTro, VaiTro
from app.services.meetingParticipant import assert_meeting_status, assert_participant, get_participant, get_participant_roles
from app.helpers.errors import AppError, ErrorCode
from app.models.enums import TrangThaiCuocHop

# Chủ trì/Thư ký luôn xử lý được yêu cầu hỗ trợ; người được Chủ trì gán tạm quyền
# HO_TRO_DIEU_HANH cũng xử lý được — không cần phải là 1 trong 4 vai trò cố định.
_SUPPORT_MANAGER_ROLES = [VaiTro.CHU_TRI, VaiTro.THU_KY, VaiTro.HO_TRO_DIEU_HANH]


def _can_manage(meeting_id, current_user_id):
    roles = get_participant_roles(meeting_id, current_user_id)
    return any(role in _SUPPORT_MANAGER_ROLES for role in roles)


def get_manager_user_ids(meeting_id, exclude_user_id=None):
    """Danh sách user_id có quyền xử lý yêu cầu hỗ trợ trong cuộc họp (Chủ trì/Thư ký/Hỗ trợ điều
    hành) — dùng để biết phải báo cho ai khi có yêu cầu mới. `exclude_user_id`: bỏ chính người gửi
    (Thư ký tự gửi yêu cầu thì không cần tự báo cho mình)."""
    participants = MeetingParticipant.query.filter_by(meeting_id=meeting_id).all()
    return [
        p.user_id
        for p in participants
        if p.user_id != exclude_user_id and any(role in _SUPPORT_MANAGER_ROLES for role in p.roles)
    ]


def list_requests(meeting_id, current_user_id):
    """Chủ trì/Thư ký/người hỗ trợ điều hành xem được TOÀN BỘ yêu cầu trong cuộc họp; thành viên
    thường chỉ xem được yêu cầu của chính mình (giống mức riêng tư của ghi chú cá nhân)."""
    assert_participant(meeting_id, current_user_id)
    query = SupportRequest.query.filter_by(meeting_id=meeting_id)
    if not _can_manage(meeting_id, current_user_id):
        query = query.filter_by(user_id=current_user_id)
    return query.order_by(SupportRequest.created_at.desc()).all()


def create_request(meeting_id, current_user_id, noi_dung, dia_diem=None):
    if not get_participant(meeting_id, current_user_id):
        raise AppError(ErrorCode.NOT_MEETING_PARTICIPANT, "Bạn không thuộc cuộc họp này.")
    # Cho phép từ lúc đã lên lịch (chuẩn bị phòng) tới khi đang họp; kết thúc/huỷ thì thôi.
    assert_meeting_status(
        meeting_id, (TrangThaiCuocHop.DA_LEN_LICH, TrangThaiCuocHop.DANG_DIEN_RA), "gửi yêu cầu hỗ trợ"
    )

    noi_dung = (noi_dung or "").strip()
    if not noi_dung:
        raise ValueError("Nội dung yêu cầu hỗ trợ là bắt buộc.")

    try:
        req = SupportRequest(
            meeting_id=meeting_id,
            user_id=current_user_id,
            noi_dung=noi_dung,
            dia_diem=(dia_diem or "").strip() or None,
            trang_thai=TrangThaiYeuCauHoTro.CHO_XU_LY,
        )
        db.session.add(req)

        # Thông báo (chuông) cho từng người có quyền xử lý — trước đây yêu cầu chỉ nằm trong card
        # ở tab "Trong cuộc họp", người xử lý đang ở màn hình khác không hề biết có yêu cầu mới.
        # Cùng transaction với SupportRequest (giống notification.py::_create_notification).
        meeting = db.session.get(Meeting, meeting_id)
        requester = get_participant(meeting_id, current_user_id).user
        ten_nguoi_gui = requester.ho_va_ten if requester else "Một thành viên"
        noi_dung_tb = f'{ten_nguoi_gui} cần hỗ trợ: "{noi_dung}"'
        if req.dia_diem:
            noi_dung_tb += f" (tại {req.dia_diem})"
        if meeting:
            noi_dung_tb += f' — cuộc họp "{meeting.tieu_de}"'
        for manager_id in get_manager_user_ids(meeting_id, exclude_user_id=current_user_id):
            db.session.add(
                Notification(
                    user_id=manager_id,
                    meeting_id=meeting_id,
                    loai=LoaiThongBao.YEU_CAU_HO_TRO,
                    noi_dung=noi_dung_tb[:1000],
                )
            )

        db.session.commit()
        return req
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi gửi yêu cầu hỗ trợ: {str(e)}")


def cancel_request(meeting_id, request_id, current_user_id):
    req = SupportRequest.query.filter_by(id=request_id, meeting_id=meeting_id).first()
    if not req:
        raise ValueError("Không tìm thấy yêu cầu hỗ trợ.")
    if req.user_id != current_user_id:
        raise AppError(ErrorCode.FORBIDDEN, "Bạn chỉ có thể huỷ yêu cầu của chính mình.")
    if req.trang_thai != TrangThaiYeuCauHoTro.CHO_XU_LY:
        raise ValueError("Chỉ có thể huỷ khi đang chờ xử lý.")

    try:
        req.trang_thai = TrangThaiYeuCauHoTro.DA_HUY
        db.session.commit()
        return req
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi huỷ yêu cầu hỗ trợ: {str(e)}")


def resolve_request(meeting_id, request_id, current_user_id, note=None):
    if not _can_manage(meeting_id, current_user_id):
        raise AppError(ErrorCode.ROLE_NOT_ALLOWED, "Bạn không có quyền xử lý yêu cầu hỗ trợ.")

    req = SupportRequest.query.filter_by(id=request_id, meeting_id=meeting_id).first()
    if not req:
        raise ValueError("Không tìm thấy yêu cầu hỗ trợ.")
    if req.trang_thai != TrangThaiYeuCauHoTro.CHO_XU_LY:
        raise ValueError("Yêu cầu không còn ở trạng thái chờ xử lý.")

    try:
        req.trang_thai = TrangThaiYeuCauHoTro.DA_XU_LY
        req.resolved_by = current_user_id
        req.resolved_note = (note or "").strip() or None
        req.resolved_at = datetime.now(timezone.utc)
        db.session.commit()
        return req
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi xử lý yêu cầu hỗ trợ: {str(e)}")
