from datetime import datetime, timezone

from app.helpers.FileStorageHelper import save_file
from app.models import db
from app.models.MeetingMinutes import MeetingMinutes
from app.models.MeetingParticipant import MeetingParticipant
from app.models.enums import TrangThaiBienBan, TrangThaiCuocHop, VaiTro
from app.services.meeting import get_meeting_by_id
from app.services.meetingParticipant import assert_participant, assert_role, get_participant
from app.services.minutesComment import open_count
from app.services.minutesEditor import assert_assignments, assignment_problems, document_payload
from app.services.notification import notify_minutes_published


def get_minutes(meeting_id):
    minutes = MeetingMinutes.query.filter_by(meeting_id=meeting_id).first()
    if not minutes:
        raise ValueError("Cuộc họp chưa có biên bản.")
    return minutes


def get_minutes_for_user(meeting_id, current_user_id):
    assert_participant(meeting_id, current_user_id)
    return get_minutes(meeting_id)


def create_draft(meeting_id, current_user_id):
    get_meeting_by_id(meeting_id)
    assert_role(meeting_id, current_user_id, [VaiTro.THU_KY])

    if MeetingMinutes.query.filter_by(meeting_id=meeting_id).first():
        raise ValueError("Cuộc họp đã có biên bản.")

    try:
        minutes = MeetingMinutes(meeting_id=meeting_id, created_by=current_user_id)
        db.session.add(minutes)
        db.session.commit()
        return minutes
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi tạo biên bản: {str(e)}")


def update_draft(meeting_id, data, file_storage, current_user_id):
    assert_role(meeting_id, current_user_id, [VaiTro.THU_KY])
    minutes = get_minutes(meeting_id)

    if minutes.trang_thai != TrangThaiBienBan.DU_THAO:
        raise ValueError("Chỉ được chỉnh sửa biên bản khi đang ở trạng thái dự thảo.")

    try:
        for field in ("noi_dung_chinh", "y_kien_thao_luan", "ket_luan_chu_tri"):
            if field in data:
                setattr(minutes, field, data[field])
        if file_storage:
            minutes.file_path = save_file(meeting_id, file_storage, subfolder="minutes")
        db.session.commit()
        return minutes
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi cập nhật biên bản: {str(e)}")


def submit_for_approval(meeting_id, current_user_id):
    assert_role(meeting_id, current_user_id, [VaiTro.THU_KY])
    minutes = get_minutes(meeting_id)

    if minutes.trang_thai != TrangThaiBienBan.DU_THAO:
        raise ValueError(f"Biên bản đang ở trạng thái {minutes.trang_thai}, không thể gửi duyệt.")
    assert_assignments(minutes.blocks)

    try:
        minutes.trang_thai = TrangThaiBienBan.CHO_DUYET
        db.session.commit()
        return minutes
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi gửi biên bản duyệt: {str(e)}")


def chair_review(meeting_id, current_user_id, approved):
    """Chủ trì phê duyệt biên bản. Nếu duyệt -> lưu trữ & đánh dấu cuộc họp kết thúc, nếu không
    -> trả về cho Thư ký chỉnh sửa lại."""
    assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI])
    minutes = get_minutes(meeting_id)

    if minutes.trang_thai != TrangThaiBienBan.CHO_DUYET:
        raise ValueError(f"Biên bản đang ở trạng thái {minutes.trang_thai}, không thể duyệt.")
    if approved:
        assert_assignments(minutes.blocks)  # trả lại thì luôn được, duyệt thì việc giao phải đủ R, A

    try:
        if approved:
            minutes.trang_thai = TrangThaiBienBan.DA_DUYET
            minutes.approved_by = current_user_id
            minutes.approved_at = datetime.now(timezone.utc)

            meeting = get_meeting_by_id(meeting_id)
            meeting.trang_thai = TrangThaiCuocHop.DA_KET_THUC
            notify_minutes_published(meeting_id)
        else:
            minutes.trang_thai = TrangThaiBienBan.DU_THAO

        db.session.commit()
        return minutes
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi duyệt biên bản: {str(e)}")


def get_full_minutes(meeting_id, current_user_id):
    """Tra cứu biên bản đầy đủ (mục 6.2): thông tin cuộc họp + thành phần tham dự lấy trực tiếp
    từ Meeting/MeetingParticipant (không lưu trùng), ghép với nội dung biên bản đã soạn."""
    me = get_participant(meeting_id, current_user_id)
    if not me:
        raise ValueError("Bạn không thuộc cuộc họp này.")

    meeting = get_meeting_by_id(meeting_id)
    participants = MeetingParticipant.query.filter_by(meeting_id=meeting_id).all()
    minutes = MeetingMinutes.query.filter_by(meeting_id=meeting_id).first()

    # Biên bản soạn trên trang Soạn biên bản: Chủ trì, Thư ký luôn xem được; người khác xem khi đã công bố.
    document = None
    manager = any(r in (me.roles or []) for r in (VaiTro.CHU_TRI, VaiTro.THU_KY))
    if minutes and minutes.blocks and (manager or minutes.trang_thai == TrangThaiBienBan.DA_DUYET):
        meta, blocks = document_payload(meeting, minutes)
        document = {
            "meta": meta,
            "blocks": blocks,
            "ghi_chu_chua_xu_ly": open_count(meeting_id) if manager else 0,
            "loi_giao_viec": assignment_problems(blocks) if manager else [],
        }

    return {
        "meeting": meeting.to_dict(),
        "participants": [p.to_dict() for p in participants],
        "minutes": minutes.to_dict() if minutes else None,
        "document": document,
    }
