from flask_socketio import emit

from app.extensions import socketio
from app.helpers.SocketRoomHelper import meeting_room_name
from app.services.votingSession import cast_vote, close_session, create_session, get_results
from app.sockets.auth import get_socket_user_id


@socketio.on("voting_create")
def handle_create(data):
    user_id = get_socket_user_id()
    meeting_id = (data or {}).get("meeting_id")
    if not user_id or not meeting_id:
        return {"status": "error", "message": "Thiếu meeting_id hoặc chưa xác thực."}
    try:
        voting_session = create_session(meeting_id, data or {}, user_id)
        emit("voting_started", voting_session.to_dict(), room=meeting_room_name(meeting_id))
        return {"status": "ok", "voting_session_id": voting_session.id}
    except ValueError as ve:
        return {"status": "error", "message": str(ve)}
    except Exception as e:
        return {"status": "error", "message": str(e)}


@socketio.on("voting_cast")
def handle_cast(data):
    user_id = get_socket_user_id()
    meeting_id = (data or {}).get("meeting_id")
    session_id = (data or {}).get("session_id")
    lua_chon = (data or {}).get("lua_chon")
    if not user_id or not meeting_id or not session_id:
        return {"status": "error", "message": "Thiếu dữ liệu."}
    try:
        cast_vote(meeting_id, session_id, user_id, lua_chon)
        results = get_results(meeting_id, session_id)
        emit("voting_results_updated", results, room=meeting_room_name(meeting_id))
        return {"status": "ok"}
    except ValueError as ve:
        return {"status": "error", "message": str(ve)}
    except Exception as e:
        return {"status": "error", "message": str(e)}


@socketio.on("voting_close")
def handle_close(data):
    user_id = get_socket_user_id()
    meeting_id = (data or {}).get("meeting_id")
    session_id = (data or {}).get("session_id")
    if not user_id or not meeting_id or not session_id:
        return {"status": "error", "message": "Thiếu dữ liệu."}
    try:
        close_session(meeting_id, session_id, user_id)
        results = get_results(meeting_id, session_id)
        emit("voting_closed", results, room=meeting_room_name(meeting_id))
        return {"status": "ok"}
    except ValueError as ve:
        return {"status": "error", "message": str(ve)}
    except Exception as e:
        return {"status": "error", "message": str(e)}
