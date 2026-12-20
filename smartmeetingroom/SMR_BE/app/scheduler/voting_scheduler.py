from app.extensions import socketio
from app.helpers.SocketRoomHelper import meeting_room_name
from app.helpers.logger import setup_logger

logger = setup_logger()


def _auto_close(meeting_id, session_id):
    # Import trễ để tránh vòng lặp import (voting_session service cũng cần gọi tới lịch job này).
    from app.models.enums import TrangThaiPhienBieuQuyet
    from app.services.votingSession import close_session, get_results, get_session

    try:
        session_ = get_session(meeting_id, session_id)
        if session_.trang_thai == TrangThaiPhienBieuQuyet.DA_KET_THUC:
            return  # đã được Chủ trì đóng thủ công trước đó, không broadcast lại

        close_session(meeting_id, session_id, current_user_id=None)
        results = get_results(meeting_id, session_id)
        socketio.emit("voting_closed", results, room=meeting_room_name(meeting_id))
    except Exception as e:
        logger.error(f"Lỗi tự động đóng phiên biểu quyết {session_id}: {str(e)}")


def run_auto_close(app, meeting_id, session_id):
    with app.app_context():
        _auto_close(meeting_id, session_id)


def schedule_auto_close(app, scheduler, meeting_id, session_id, run_at):
    scheduler.add_job(
        func=lambda: run_auto_close(app, meeting_id, session_id),
        trigger="date",
        run_date=run_at,
        id=f"voting_auto_close_{session_id}",
        replace_existing=True,
    )
