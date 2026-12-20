"""Quyền nói trong phòng họp trực tuyến ("giữ sàn"): AI được mở mic và chia sẻ màn hình ngay lúc này.

Luật (một chỗ duy nhất, mọi nơi khác hỏi qua đây):
- Cuộc họp phải đang diễn ra.
- Chủ trì và Thư ký: luôn được (người điều hành, chính họ là người cho phép người khác nói).
- Mọi người còn lại, kể cả Hỗ trợ điều hành: chỉ khi đã đăng ký phát biểu, được Chủ trì/Thư ký đồng ý
  VÀ tới lượt. Được duyệt mà người trước chưa nói xong thì vẫn khoá.

Khoá ở máy chủ chứ không trông vào việc giao diện ẩn nút: ai gọi thẳng API / Socket.IO cũng bị từ chối, và
`sockets/webrtc_signal.py` gỡ luôn phần tiếng/hình khỏi tín hiệu kết nối của người chưa có quyền.
"""

from datetime import datetime, timezone

from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.Meeting import Meeting
from app.models.MeetingParticipant import MeetingParticipant
from app.models.MicState import MicState
from app.models.ScreenShareSession import ScreenShareSession
from app.models.enums import TrangThaiCuocHop, TrangThaiPhien, VaiTro
from app.services.meetingParticipant import assert_participant
from app.services.speakingRequest import current_turn

# Người điều hành: nói được bất cứ lúc nào, duyệt lượt phát biểu, tắt mic / dừng chia sẻ của người khác.
MODERATOR_ROLES = (VaiTro.CHU_TRI, VaiTro.THU_KY)


def floor_user_ids(meeting_id):
    """Tập user_id đang được mở mic / chia sẻ màn hình. Cuộc họp không diễn ra → rỗng."""
    meeting = db.session.get(Meeting, meeting_id)
    if not meeting or meeting.trang_thai != TrangThaiCuocHop.DANG_DIEN_RA:
        return set()
    participants = MeetingParticipant.query.filter_by(meeting_id=meeting_id).all()
    ids = {p.user_id for p in participants if any(r in MODERATOR_ROLES for r in p.roles or [])}
    turn = current_turn(meeting_id)
    # người đang tới lượt mà đã bị đưa ra khỏi cuộc họp thì thôi
    if turn and any(p.user_id == turn.user_id for p in participants):
        ids.add(turn.user_id)
    return ids


def has_floor(meeting_id, user_id):
    return user_id in floor_user_ids(meeting_id)


def assert_floor(meeting_id, user_id, action):
    """Raise nếu người này chưa được phép nói. `action`: "bật mic", "chia sẻ màn hình"."""
    if has_floor(meeting_id, user_id):
        return
    assert_participant(meeting_id, user_id)
    raise AppError(
        ErrorCode.FLOOR_LOCKED,
        f"Chưa được {action}. Hãy đăng ký phát biểu, khi Chủ trì hoặc Thư ký đồng ý và tới lượt thì nút sẽ mở.",
    )


def release_media(meeting_id, user_ids):
    """Tắt mic + dừng chia sẻ của những người trong `user_ids`. Trả (mic đã tắt, phiên chia sẻ đã dừng)."""
    if not user_ids:
        return [], []
    mics = (
        MicState.query.filter(MicState.meeting_id == meeting_id, MicState.user_id.in_(user_ids))
        .filter(MicState.is_muted.is_(False))
        .all()
    )
    shares = (
        ScreenShareSession.query.filter(
            ScreenShareSession.meeting_id == meeting_id, ScreenShareSession.user_id.in_(user_ids)
        )
        .filter(ScreenShareSession.trang_thai == TrangThaiPhien.ACTIVE)
        .all()
    )
    if not mics and not shares:
        return [], []
    try:
        for m in mics:
            m.is_muted = True
        for s in shares:
            s.trang_thai = TrangThaiPhien.ENDED
            s.ended_at = datetime.now(timezone.utc)
        db.session.commit()
        return mics, shares
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi thu lại mic / chia sẻ màn hình: {str(e)}")


def release_lost_floor(meeting_id):
    """Thu mic + chia sẻ của mọi người KHÔNG còn quyền nói — gọi sau mỗi lần hàng phát biểu, vai trò hay
    trạng thái cuộc họp đổi (nói xong, kết thúc họp, giao lại vai Thư ký...)."""
    allowed = floor_user_ids(meeting_id)
    holders = {
        uid
        for (uid,) in db.session.query(MicState.user_id).filter(
            MicState.meeting_id == meeting_id, MicState.is_muted.is_(False)
        )
    } | {
        uid
        for (uid,) in db.session.query(ScreenShareSession.user_id).filter(
            ScreenShareSession.meeting_id == meeting_id, ScreenShareSession.trang_thai == TrangThaiPhien.ACTIVE
        )
    }
    return release_media(meeting_id, holders - allowed)
