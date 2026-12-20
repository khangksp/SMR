from flask_socketio import emit

from app.extensions import socketio
from app.helpers.SocketRoomHelper import meeting_room_name
from app.services.micState import set_mic_state
from app.services.screenShare import start_share, stop_share
from app.sockets.auth import get_socket_user_id


@socketio.on("screen_share_start")
def handle_share_start(data):
    user_id = get_socket_user_id()
    meeting_id = (data or {}).get("meeting_id")
    if not user_id or not meeting_id:
        return {"status": "error", "message": "Thiếu meeting_id hoặc chưa xác thực."}
    try:
        share = start_share(meeting_id, user_id, (data or {}).get("target_user_id"))
        emit("screen_share_changed", share.to_dict(), room=meeting_room_name(meeting_id))
        return {"status": "ok"}
    except ValueError as ve:
        return {"status": "error", "message": str(ve)}
    except Exception as e:
        return {"status": "error", "message": str(e)}


@socketio.on("screen_share_stop")
def handle_share_stop(data):
    user_id = get_socket_user_id()
    meeting_id = (data or {}).get("meeting_id")
    session_id = (data or {}).get("session_id")
    if not user_id or not meeting_id or not session_id:
        return {"status": "error", "message": "Thiếu dữ liệu."}
    try:
        share = stop_share(meeting_id, session_id, user_id)
        emit("screen_share_changed", share.to_dict(), room=meeting_room_name(meeting_id))
        return {"status": "ok"}
    except ValueError as ve:
        return {"status": "error", "message": str(ve)}
    except Exception as e:
        return {"status": "error", "message": str(e)}


@socketio.on("mic_set_state")
def handle_mic_set_state(data):
    user_id = get_socket_user_id()
    meeting_id = (data or {}).get("meeting_id")
    target_user_id = (data or {}).get("target_user_id") or user_id
    is_muted = bool((data or {}).get("is_muted", True))
    if not user_id or not meeting_id:
        return {"status": "error", "message": "Thiếu meeting_id hoặc chưa xác thực."}
    try:
        state = set_mic_state(meeting_id, target_user_id, is_muted, user_id)
        emit("mic_state_changed", state.to_dict(), room=meeting_room_name(meeting_id))
        return {"status": "ok"}
    except ValueError as ve:
        return {"status": "error", "message": str(ve)}
    except Exception as e:
        return {"status": "error", "message": str(e)}
