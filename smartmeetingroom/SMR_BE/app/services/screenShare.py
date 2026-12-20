from datetime import datetime, timezone

from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.ScreenShareSession import ScreenShareSession
from app.models.enums import TrangThaiPhien, VaiTro
from app.services.meetingParticipant import assert_meeting_in_progress, assert_participant, assert_role
from app.services.speakingFloor import MODERATOR_ROLES, assert_floor, has_floor, release_lost_floor


def get_active_share(meeting_id):
    return ScreenShareSession.query.filter_by(
        meeting_id=meeting_id, trang_thai=TrangThaiPhien.ACTIVE
    ).first()


def get_active_share_for_user(meeting_id, current_user_id):
    assert_participant(meeting_id, current_user_id)
    share = get_active_share(meeting_id)
    # phiên còn sót của người đã hết quyền nói: coi như không có ai chia sẻ
    return share if share and has_floor(meeting_id, share.user_id) else None


def can_share(meeting_id, user_id):
    """Ai được chia sẻ màn hình: cùng một khoá với mic — Chủ trì, Thư ký, hoặc người đang tới lượt phát biểu."""
    return has_floor(meeting_id, user_id)


def start_share(meeting_id, current_user_id, target_user_id=None):
    """Bắt đầu chia sẻ: người đang được phép nói (xem can_share) tự chia sẻ; Chủ trì có thể tạo phiên cho
    người khác (target_user_id) — người đó cũng phải đang được phép nói và vẫn phải tự bấm trên máy mình."""
    assert_meeting_in_progress(meeting_id, "chia sẻ màn hình")
    if target_user_id and target_user_id != current_user_id:
        assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI])
    user_id = target_user_id or current_user_id
    assert_floor(meeting_id, user_id, "chia sẻ màn hình")

    release_lost_floor(meeting_id)  # phiên còn sót của người đã hết lượt thì dọn, đừng để chặn người sau
    if get_active_share(meeting_id):
        raise AppError(ErrorCode.SCREEN_SHARE_BUSY, "Đã có người đang chia sẻ màn hình.")

    try:
        session_ = ScreenShareSession(meeting_id=meeting_id, user_id=user_id)
        db.session.add(session_)
        db.session.commit()
        # Vừa bắt đầu đúng lúc lượt kết thúc: đọc lại sau khi ghi, hết quyền thì dừng ngay.
        if not has_floor(meeting_id, user_id):
            session_.trang_thai = TrangThaiPhien.ENDED
            session_.ended_at = datetime.now(timezone.utc)
            db.session.commit()
        return session_
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi bắt đầu chia sẻ màn hình: {str(e)}")


def stop_share(meeting_id, session_id, current_user_id):
    session_ = ScreenShareSession.query.filter_by(id=session_id, meeting_id=meeting_id).first()
    if not session_:
        raise ValueError("Không tìm thấy phiên chia sẻ.")
    if session_.user_id != current_user_id:
        assert_role(meeting_id, current_user_id, MODERATOR_ROLES)
    if session_.trang_thai != TrangThaiPhien.ACTIVE:
        raise ValueError("Phiên chia sẻ đã kết thúc.")

    try:
        session_.trang_thai = TrangThaiPhien.ENDED
        session_.ended_at = datetime.now(timezone.utc)
        db.session.commit()
        return session_
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi dừng chia sẻ màn hình: {str(e)}")
