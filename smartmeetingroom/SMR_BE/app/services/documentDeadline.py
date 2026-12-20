"""Khung thời gian TÀI LIỆU trước giờ họp (yêu cầu của CBHD, 17/10/2026).

Tài liệu, biên bản phải được gửi lên trong một khoảng thời gian cố định trước cuộc họp và phải
được xem, duyệt xong trong khoảng thời gian đó thì cuộc họp mới bắt đầu được:

    lập cuộc họp ──► han_nop_tai_lieu ──► han_duyet_tai_lieu ──► thoi_gian_bat_dau
    └ Thư ký tải tài liệu mới ┘
    └──────── gửi duyệt · tham vấn · hoàn thiện · chốt ───────┘

- Mặc định hạn nộp / hạn duyệt = giờ họp trừ Config.DOCUMENT_SUBMIT_LEAD_HOURS /
  DOCUMENT_REVIEW_LEAD_HOURS. Cuộc họp gấp (hạn mặc định đã trôi qua lúc lập) thì chia đều khoảng
  thời gian còn lại: nộp ở 1/2, duyệt ở 3/4.
- Thư ký đặt hạn khác được ngay lúc lập. Sau đó CHỈ Chủ trì được gia hạn, bắt buộc ghi lý do và mỗi
  lần gia hạn được lưu vào MeetingDeadlineLog.
- Dời giờ họp thì hai hạn dời theo cùng một khoảng (giữ nguyên số giờ trước giờ họp).
- Quá hạn duyệt mà còn tài liệu chưa chốt thì thư mời không được gửi, cuộc họp vẫn ở
  DANG_CHUAN_BI_TAI_LIEU và không bắt đầu được — Chủ trì phải gia hạn.
"""

from datetime import datetime, timedelta, timezone

from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.Meeting import Meeting
from app.models.MeetingDeadlineLog import MeetingDeadlineLog
from app.models.enums import TrangThaiCuocHop, VaiTro
from app.services.meetingParticipant import assert_participant, assert_role
from config import Config


def utc_now():
    """Giờ hiện tại dạng naive UTC — đúng quy ước lưu DB."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _fmt(dt):
    # Thông báo lỗi hiển thị cho người dùng Việt Nam ⇒ đổi sang giờ Việt Nam (UTC+7).
    return (dt + timedelta(hours=7)).strftime("%H:%M %d/%m/%Y")


def default_deadlines(start, now=None):
    """(han_nop, han_duyet) mặc định cho một cuộc họp bắt đầu lúc `start` (naive UTC)."""
    if start is None:
        return None, None
    now = now or utc_now()
    submit_lead = Config.DOCUMENT_SUBMIT_LEAD_HOURS
    review_lead = Config.DOCUMENT_REVIEW_LEAD_HOURS
    if submit_lead <= 0 or review_lead <= 0:
        return None, None
    if start <= now:
        # Lập cuộc họp khi giờ họp đã tới / đã qua (họp đột xuất): không còn khoảng nào để đặt hạn —
        # hạn tính lùi từ giờ họp sẽ nằm sẵn trong quá khứ và khoá cứng cả việc gia hạn.
        return None, None

    han_nop = start - timedelta(hours=submit_lead)
    han_duyet = start - timedelta(hours=review_lead)
    if han_nop < now and start > now:
        # Họp gấp: không đủ thời gian theo hạn chuẩn ⇒ chia đều phần thời gian còn lại.
        remaining = start - now
        han_nop = now + remaining / 2
        han_duyet = now + remaining * 3 / 4
    return han_nop, han_duyet


def validate_deadlines(han_nop, han_duyet, start):
    """Hạn nộp ≤ hạn duyệt ≤ giờ họp. Cả hai cùng có hoặc cùng không."""
    if (han_nop is None) != (han_duyet is None):
        raise ValueError("Phải đặt cả hạn nộp lẫn hạn duyệt tài liệu.")
    if han_nop is None:
        return
    if han_nop > han_duyet:
        raise ValueError("Hạn nộp tài liệu phải trước hạn duyệt.")
    if start is not None and han_duyet > start:
        raise ValueError("Hạn duyệt tài liệu phải trước giờ bắt đầu cuộc họp.")


def assert_submission_open(meeting):
    """Thư ký tải tài liệu MỚI lên — chỉ trước hạn nộp."""
    if meeting.han_nop_tai_lieu and utc_now() > meeting.han_nop_tai_lieu:
        raise AppError(
            ErrorCode.DOCUMENT_DEADLINE_PASSED,
            f"Đã quá hạn nộp tài liệu ({_fmt(meeting.han_nop_tai_lieu)}). Liên hệ Chủ trì để gia hạn.",
        )


def assert_review_open(meeting):
    """Mọi bước duyệt tài liệu — chỉ trước hạn duyệt."""
    if meeting.han_duyet_tai_lieu and utc_now() > meeting.han_duyet_tai_lieu:
        raise AppError(
            ErrorCode.DOCUMENT_DEADLINE_PASSED,
            f"Đã quá hạn duyệt tài liệu ({_fmt(meeting.han_duyet_tai_lieu)}). Chủ trì cần gia hạn "
            "trước khi tiếp tục duyệt.",
        )


def shift_deadlines(meeting, old_start, new_start):
    """Dời giờ họp ⇒ dời hai hạn theo cùng một khoảng. Không tự commit.

    Dời rồi mà hạn duyệt vẫn nằm trong quá khứ (vd cuộc họp lỡ giờ, hạn cũ tính lùi 72/24 giờ) thì
    dời theo chẳng giúp gì — đặt lại hạn mặc định theo giờ họp mới, họp gấp thì chia đều thời gian
    còn lại (default_deadlines)."""
    if not old_start or not new_start or old_start == new_start:
        return
    delta = new_start - old_start
    if meeting.han_nop_tai_lieu:
        meeting.han_nop_tai_lieu += delta
    if meeting.han_duyet_tai_lieu:
        meeting.han_duyet_tai_lieu += delta
    if meeting.han_duyet_tai_lieu and meeting.han_duyet_tai_lieu <= utc_now() < new_start:
        han_nop, han_duyet = default_deadlines(new_start)
        if han_duyet is not None:
            meeting.han_nop_tai_lieu, meeting.han_duyet_tai_lieu = han_nop, han_duyet


def _get_meeting(meeting_id):
    meeting = db.session.get(Meeting, meeting_id)
    if not meeting:
        raise AppError(ErrorCode.MEETING_NOT_FOUND, "Không tìm thấy cuộc họp.")
    return meeting


def get_deadline_info(meeting_id, current_user_id):
    meeting = _get_meeting(meeting_id)
    assert_participant(meeting_id, current_user_id)
    history = (
        MeetingDeadlineLog.query.filter_by(meeting_id=meeting_id)
        .order_by(MeetingDeadlineLog.created_at.desc(), MeetingDeadlineLog.id.desc())
        .all()
    )
    return meeting, history


def extend_deadlines(meeting_id, data, current_user_id):
    """Chủ trì gia hạn (hoặc đặt lại) hạn nộp / hạn duyệt tài liệu — bắt buộc có lý do."""
    from app.services.meeting import _parse_datetime  # import muộn: meeting.py import ngược file này

    meeting = _get_meeting(meeting_id)
    assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI])

    if meeting.trang_thai not in (TrangThaiCuocHop.DANG_CHUAN_BI_TAI_LIEU, TrangThaiCuocHop.DA_LEN_LICH):
        raise AppError(ErrorCode.INVALID_STATE, "Chỉ gia hạn tài liệu được khi cuộc họp chưa bắt đầu.")

    ly_do = (data.get("ly_do") or "").strip()
    if not ly_do:
        raise ValueError("Vui lòng nhập lý do gia hạn.")

    if data.get("bo_han"):
        # Họp đột xuất / giờ họp đã tới mà tài liệu chưa chốt: không còn khoảng nào để đặt hạn mới
        # trước giờ họp, nên cho Chủ trì bỏ hẳn hạn (vẫn bắt buộc lý do, vẫn ghi lịch sử).
        if meeting.han_nop_tai_lieu is None and meeting.han_duyet_tai_lieu is None:
            raise ValueError("Cuộc họp này đang không giới hạn thời gian tài liệu.")
        han_nop = han_duyet = None
    else:
        han_nop = _parse_datetime(data.get("han_nop_tai_lieu"), "han_nop_tai_lieu")
        han_duyet = _parse_datetime(data.get("han_duyet_tai_lieu"), "han_duyet_tai_lieu")
        if han_nop is None or han_duyet is None:
            raise ValueError("Phải đặt cả hạn nộp lẫn hạn duyệt tài liệu.")
        validate_deadlines(han_nop, han_duyet, meeting.thoi_gian_bat_dau)
        if han_duyet <= utc_now():
            raise ValueError("Hạn duyệt mới phải ở sau thời điểm hiện tại.")
        if han_nop == meeting.han_nop_tai_lieu and han_duyet == meeting.han_duyet_tai_lieu:
            raise ValueError("Hạn mới trùng với hạn hiện tại.")

    from app.scheduler.reminder_scheduler import reset_review_reminder  # import muộn: tránh vòng import

    try:
        log = MeetingDeadlineLog(
            meeting_id=meeting_id,
            han_nop_cu=meeting.han_nop_tai_lieu,
            han_nop_moi=han_nop,
            han_duyet_cu=meeting.han_duyet_tai_lieu,
            han_duyet_moi=han_duyet,
            ly_do=ly_do,
            changed_by=current_user_id,
        )
        db.session.add(log)
        meeting.han_nop_tai_lieu = han_nop
        meeting.han_duyet_tai_lieu = han_duyet
        reset_review_reminder(meeting)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi gia hạn tài liệu: {str(e)}")

    from app.services.meetingMail import notify_deadlines_extended

    notify_deadlines_extended(meeting, log)
    return meeting
