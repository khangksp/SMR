from app.extensions import socketio
from app.helpers.EmailHelper import send_email_async
from app.helpers.EmailTemplate import meeting_url, render_email
from app.helpers.SocketRoomHelper import user_room_name
from app.helpers.logger import setup_logger
from app.models import db
from app.models.Document.document import Document
from app.models.Meeting import Meeting
from app.models.MeetingParticipant import MeetingParticipant
from app.models.Notification import Notification
from app.models.enums import LoaiThongBao, TrangThaiCuocHop, TrangThaiTaiLieu

logger = setup_logger()


def notifications_query(user_id, unread_only=False):
    """Query thông báo của 1 user, mới nhất trước — route tự quyết định .all() hay phân trang."""
    query = Notification.query.filter_by(user_id=user_id)
    if unread_only:
        query = query.filter_by(is_read=False)
    return query.order_by(Notification.created_at.desc(), Notification.id.desc())


def list_notifications_for_user(user_id):
    return notifications_query(user_id).all()


def count_unread(user_id):
    return Notification.query.filter_by(user_id=user_id, is_read=False).count()


def mark_all_as_read(current_user_id):
    """Đánh dấu toàn bộ thông báo chưa đọc của user là đã đọc — trả về số dòng đã cập nhật."""
    try:
        updated = Notification.query.filter_by(user_id=current_user_id, is_read=False).update(
            {"is_read": True}, synchronize_session=False
        )
        db.session.commit()
        return updated
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi cập nhật thông báo: {str(e)}")


def mark_as_read(notification_id, current_user_id):
    notification = Notification.query.filter_by(id=notification_id, user_id=current_user_id).first()
    if not notification:
        raise ValueError("Không tìm thấy thông báo.")

    try:
        notification.is_read = True
        db.session.commit()
        return notification
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi cập nhật thông báo: {str(e)}")


def _create_notification(user_id, meeting_id, loai, noi_dung):
    db.session.add(Notification(user_id=user_id, meeting_id=meeting_id, loai=loai, noi_dung=noi_dung))


def _send_invite_email(participant, meeting):
    """Gửi nền — không chặn request (xem helpers/EmailHelper.py). Mẫu thư ở services/meetingMail.py."""
    from app.services.meetingMail import invitation_email  # import muộn: meetingMail -> models

    from app.services.invitation import get_template

    html, text, images = invitation_email(meeting, participant)
    subject = f"{get_template()['tieu_de_thu']}: {meeting.tieu_de}"
    send_email_async(subject, [participant.user.email], text, html, images)


def send_meeting_invitations(meeting_id):
    """Gửi thư mời (notification hệ thống + email) tới toàn bộ người tham dự cuộc họp (mục 4.1.3)."""
    meeting = db.session.get(Meeting, meeting_id)
    if not meeting:
        raise ValueError("Không tìm thấy cuộc họp.")

    participants = MeetingParticipant.query.filter_by(meeting_id=meeting_id).all()

    try:
        for participant in participants:
            _create_notification(
                user_id=participant.user_id,
                meeting_id=meeting_id,
                loai=LoaiThongBao.THU_MOI,
                noi_dung=f'Bạn được mời tham dự cuộc họp "{meeting.tieu_de}".',
            )
            if participant.user:
                _send_invite_email(participant, meeting)

        meeting.trang_thai = TrangThaiCuocHop.DA_LEN_LICH
        # Vừa nhận thư mời thì khỏi nhắc lịch ngay sau đó cho các mốc đã lọt vào (vd lên lịch sát giờ).
        from app.scheduler.reminder_scheduler import premark_reminders

        premark_reminders(meeting)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi gửi thư mời: {str(e)}")

    # Sau khi commit: push tới app + báo room cá nhân từng người (chuông + danh sách đổi trạng thái).
    from app.services.push import push_to_users  # import muộn: push -> models, tránh vòng import

    push_to_users(
        [p.user_id for p in participants],
        "Thư mời họp",
        f'Bạn được mời tham dự cuộc họp "{meeting.tieu_de}".',
        {"type": "MEETING_INVITATION", "meeting_id": meeting_id},
    )
    for participant in participants:
        room = user_room_name(participant.user_id)
        socketio.emit("notification_created", {"meeting_id": meeting_id, "loai": LoaiThongBao.THU_MOI}, room=room)
        socketio.emit(
            "meeting_status_changed", {"meeting_id": meeting_id, "trang_thai": meeting.trang_thai}, room=room
        )


def send_invitation_to_user(meeting_id, user_id):
    """Gửi thư mời (thông báo + email + push + socket) cho MỘT người — dùng khi thêm người vào cuộc
    họp đã lên lịch/đang diễn ra (thư mời hàng loạt đã gửi trước đó). Tự commit; lỗi email chỉ log."""
    meeting = db.session.get(Meeting, meeting_id)
    participant = MeetingParticipant.query.filter_by(meeting_id=meeting_id, user_id=user_id).first()
    if not meeting or not participant:
        return
    try:
        _create_notification(
            user_id=user_id,
            meeting_id=meeting_id,
            loai=LoaiThongBao.THU_MOI,
            noi_dung=f'Bạn được mời tham dự cuộc họp "{meeting.tieu_de}".',
        )
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        logger.error(f"Không tạo được thông báo thư mời cho user {user_id}: {e}")
        return
    if participant.user:
        _send_invite_email(participant, meeting)

    from app.services.push import push_to_users  # import muộn: push -> models, tránh vòng import

    push_to_users(
        [user_id],
        "Thư mời họp",
        f'Bạn được mời tham dự cuộc họp "{meeting.tieu_de}".',
        {"type": "MEETING_INVITATION", "meeting_id": meeting_id},
    )
    room = user_room_name(user_id)
    socketio.emit("notification_created", {"meeting_id": meeting_id, "loai": LoaiThongBao.THU_MOI}, room=room)
    socketio.emit("meeting_status_changed", {"meeting_id": meeting_id, "trang_thai": meeting.trang_thai}, room=room)


def maybe_send_invitations_after_document_finalized(meeting_id):
    """Theo mục 4.1.3: khi TOÀN BỘ tài liệu của cuộc họp đã được chốt thì tự động gửi thư mời."""
    meeting = db.session.get(Meeting, meeting_id)
    # Duyệt thêm tài liệu lúc đang họp / đã họp xong: gửi thư mời nữa là cuộc họp bị kéo về Đã lên lịch.
    if not meeting or meeting.trang_thai not in (
        TrangThaiCuocHop.DANG_CHUAN_BI_TAI_LIEU,
        TrangThaiCuocHop.DA_LEN_LICH,
    ):
        return
    documents = Document.query.filter_by(meeting_id=meeting_id).all()
    if not documents:
        return
    if all(doc.trang_thai == TrangThaiTaiLieu.DA_CHOT for doc in documents):
        send_meeting_invitations(meeting_id)


def _send_minutes_published_email(user, meeting):
    """Gửi nền — không chặn request (xem helpers/EmailHelper.py)."""
    html, text = render_email(
        "Biên bản cuộc họp đã công bố",
        f'Biên bản cuộc họp "{meeting.tieu_de}" đã được Chủ trì phê duyệt và công bố.',
        [("Cuộc họp", meeting.tieu_de)],
        cta=("Xem biên bản", meeting_url(meeting.id, "minutes")),
    )
    send_email_async(f"Biên bản cuộc họp đã công bố: {meeting.tieu_de}", [user.email], text, html)


def notify_minutes_published(meeting_id):
    """Thông báo (trong hệ thống + email) tới toàn bộ người tham dự khi biên bản cuộc họp được
    Chủ trì phê duyệt/công bố — gắn liền với biên bản
    cuộc họp đã có sẵn thay vì tách thành model/role riêng.
    Không tự commit — dùng chung transaction với nơi gọi (giống _create_notification)."""
    meeting = db.session.get(Meeting, meeting_id)
    if not meeting:
        return

    participants = MeetingParticipant.query.filter_by(meeting_id=meeting_id).all()
    for participant in participants:
        _create_notification(
            user_id=participant.user_id,
            meeting_id=meeting_id,
            loai=LoaiThongBao.BIEN_BAN_CONG_BO,
            noi_dung=f'Biên bản cuộc họp "{meeting.tieu_de}" đã được công bố.',
        )
        if participant.user:
            _send_minutes_published_email(participant.user, meeting)
