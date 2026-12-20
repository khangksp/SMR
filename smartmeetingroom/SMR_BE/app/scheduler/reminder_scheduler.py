"""Nhắc lịch họp và nhắc hạn duyệt tài liệu — chạy mỗi phút trong BackgroundScheduler chung.

Nhắc lịch: các mốc Config.MEETING_REMINDER_MINUTES (mặc định 1 ngày và 30 phút trước giờ họp) cho
cuộc họp ĐÃ LÊN LỊCH. Mỗi lượt chỉ gửi MỘT thư cho mốc nhỏ nhất đã tới (lỡ vài mốc vì máy chủ tắt
thì không dội cả loạt thư), nội dung ghi thời gian còn lại thật, rồi đánh dấu mọi mốc từ đó trở lên
là đã nhắc. Vừa gửi thư mời / vừa đổi giờ họp thì `premark_reminders` đánh dấu trước các mốc đã lọt
vào, để không nhận thư nhắc ngay sau thư mời.

Nhắc hạn duyệt: cuộc họp còn đang chuẩn bị tài liệu, hạn duyệt còn ≤ DOCUMENT_DEADLINE_REMINDER_MINUTES
mà vẫn còn tài liệu chưa chốt → báo Chủ trì + Thư ký một lần.
"""

from datetime import datetime, timedelta, timezone

from app.helpers.logger import setup_logger
from app.models import db
from app.models.Document.document import Document
from app.models.Meeting import Meeting
from app.models.enums import TrangThaiCuocHop, TrangThaiTaiLieu
from config import Config

logger = setup_logger()

REVIEW_KEY = "han_duyet"


def _utc_now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def premark_reminders(meeting, now=None):
    """Đánh dấu "đã nhắc" mọi mốc mà thời gian còn lại tới giờ họp đã nhỏ hơn. Không tự commit."""
    now = now or _utc_now()
    if not meeting.thoi_gian_bat_dau:
        return
    left = (meeting.thoi_gian_bat_dau - now).total_seconds() / 60
    done = set(meeting.da_nhac or [])
    done |= {str(m) for m in Config.MEETING_REMINDER_MINUTES if left <= m}
    meeting.da_nhac = sorted(done)


def reset_meeting_reminders(meeting, now=None):
    """Đổi giờ họp: nhắc lại theo giờ mới (giữ dấu nhắc hạn duyệt). Không tự commit."""
    meeting.da_nhac = [k for k in (meeting.da_nhac or []) if k == REVIEW_KEY]
    premark_reminders(meeting, now)


def reset_review_reminder(meeting):
    """Gia hạn tài liệu: được nhắc hạn duyệt lại theo hạn mới. Không tự commit."""
    meeting.da_nhac = [k for k in (meeting.da_nhac or []) if k != REVIEW_KEY]


def run_reminders(now=None):
    """Một lượt quét. Trả về số lượt nhắc đã gửi (để test)."""
    from app.services.meetingMail import notify_review_deadline_near, send_meeting_reminder

    now = now or _utc_now()
    marks = sorted(Config.MEETING_REMINDER_MINUTES)
    sent = 0

    if marks:
        horizon = now + timedelta(minutes=marks[-1])
        meetings = Meeting.query.filter(
            Meeting.trang_thai == TrangThaiCuocHop.DA_LEN_LICH,
            Meeting.thoi_gian_bat_dau > now,
            Meeting.thoi_gian_bat_dau <= horizon,
        ).all()
        for m in meetings:
            left = (m.thoi_gian_bat_dau - now).total_seconds() / 60
            done = set(m.da_nhac or [])
            due = [mk for mk in marks if left <= mk and str(mk) not in done]
            if not due:
                continue
            m.da_nhac = sorted(done | {str(mk) for mk in marks if left <= mk})
            db.session.commit()
            send_meeting_reminder(m, max(1, round(left)))
            sent += 1

    window = Config.DOCUMENT_DEADLINE_REMINDER_MINUTES
    if window > 0:
        meetings = Meeting.query.filter(
            Meeting.trang_thai == TrangThaiCuocHop.DANG_CHUAN_BI_TAI_LIEU,
            Meeting.han_duyet_tai_lieu > now,
            Meeting.han_duyet_tai_lieu <= now + timedelta(minutes=window),
        ).all()
        for m in meetings:
            if REVIEW_KEY in (m.da_nhac or []):
                continue
            pending = Document.query.filter(
                Document.meeting_id == m.id, Document.trang_thai != TrangThaiTaiLieu.DA_CHOT
            ).count()
            m.da_nhac = sorted(set(m.da_nhac or []) | {REVIEW_KEY})
            db.session.commit()
            if pending:
                notify_review_deadline_near(m, pending)
                sent += 1
    return sent


def _job(app):
    with app.app_context():
        try:
            run_reminders()
        except Exception as e:
            db.session.rollback()
            logger.error(f"Lỗi quét nhắc lịch: {e}")
        try:
            from app.services.meetingTask import run_task_reminders

            run_task_reminders()
        except Exception as e:
            db.session.rollback()
            logger.error(f"Lỗi quét nhắc hạn công việc: {e}")


def start_reminder_scheduler(app, scheduler):
    scheduler.add_job(
        func=lambda: _job(app),
        trigger="interval",
        seconds=60,
        id="meeting_reminders",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
