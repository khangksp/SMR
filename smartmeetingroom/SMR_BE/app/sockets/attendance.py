from flask_socketio import emit

from app.extensions import socketio
from app.helpers.SocketRoomHelper import meeting_room_name
from app.services.attendance import check_in, get_attendance_stats
from app.sockets.auth import get_socket_user_id


@socketio.on("attendance_check_in")
def handle_check_in(data):
    user_id = get_socket_user_id()
    meeting_id = (data or {}).get("meeting_id")

    if not user_id or not meeting_id:
        return {"status": "error", "message": "Thiếu meeting_id hoặc chưa xác thực."}

    try:
        check_in(
            meeting_id,
            user_id,
            status=(data or {}).get("status", "CO_MAT"),
        )
        from app.services.seatingChart import sync_auto_seats_and_notify

        sync_auto_seats_and_notify(meeting_id)
        stats = get_attendance_stats(meeting_id)
        emit("attendance_updated", stats, room=meeting_room_name(meeting_id))
        return {"status": "ok"}
    except ValueError as ve:
        return {"status": "error", "message": str(ve)}
    except Exception as e:
        return {"status": "error", "message": str(e)}
