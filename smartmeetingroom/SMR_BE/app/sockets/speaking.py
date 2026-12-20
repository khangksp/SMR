from app.extensions import socketio
from app.helpers.FloorBroadcast import broadcast_queue
from app.services.speakingRequest import cancel, decide, mark_spoken, register
from app.sockets.auth import get_socket_user_id


@socketio.on("speaking_register")
def handle_register(data):
    user_id = get_socket_user_id()
    meeting_id = (data or {}).get("meeting_id")
    if not user_id or not meeting_id:
        return {"status": "error", "message": "Thiếu meeting_id hoặc chưa xác thực."}
    try:
        register(meeting_id, user_id)
        broadcast_queue(meeting_id)
        return {"status": "ok"}
    except ValueError as ve:
        return {"status": "error", "message": str(ve)}
    except Exception as e:
        return {"status": "error", "message": str(e)}


@socketio.on("speaking_cancel")
def handle_cancel(data):
    user_id = get_socket_user_id()
    meeting_id = (data or {}).get("meeting_id")
    request_id = (data or {}).get("request_id")
    if not user_id or not meeting_id or not request_id:
        return {"status": "error", "message": "Thiếu dữ liệu."}
    try:
        cancel(meeting_id, request_id, user_id)
        broadcast_queue(meeting_id)
        return {"status": "ok"}
    except ValueError as ve:
        return {"status": "error", "message": str(ve)}
    except Exception as e:
        return {"status": "error", "message": str(e)}


@socketio.on("speaking_decide")
def handle_decide(data):
    user_id = get_socket_user_id()
    meeting_id = (data or {}).get("meeting_id")
    request_id = (data or {}).get("request_id")
    approved = bool((data or {}).get("approved"))
    if not user_id or not meeting_id or not request_id:
        return {"status": "error", "message": "Thiếu dữ liệu."}
    try:
        decide(meeting_id, request_id, user_id, approved)
        broadcast_queue(meeting_id)
        return {"status": "ok"}
    except ValueError as ve:
        return {"status": "error", "message": str(ve)}
    except Exception as e:
        return {"status": "error", "message": str(e)}


@socketio.on("speaking_mark_spoken")
def handle_mark_spoken(data):
    user_id = get_socket_user_id()
    meeting_id = (data or {}).get("meeting_id")
    request_id = (data or {}).get("request_id")
    if not user_id or not meeting_id or not request_id:
        return {"status": "error", "message": "Thiếu dữ liệu."}
    try:
        mark_spoken(meeting_id, request_id, user_id)
        broadcast_queue(meeting_id)
        return {"status": "ok"}
    except ValueError as ve:
        return {"status": "error", "message": str(ve)}
    except Exception as e:
        return {"status": "error", "message": str(e)}
