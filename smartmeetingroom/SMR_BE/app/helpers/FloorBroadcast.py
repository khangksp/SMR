"""Phát sự kiện về lượt phát biểu + thu lại mic / chia sẻ màn hình của người hết quyền nói.

Mọi chỗ đổi hàng phát biểu, vai trò hay trạng thái cuộc họp (route REST lẫn Socket.IO) đều gọi qua đây, để không
chỗ nào quên tắt mic của người vừa nói xong."""

from app.extensions import socketio
from app.helpers.SocketRoomHelper import meeting_room_name, user_room_name
from app.models import db
from app.models.Meeting import Meeting
from app.services.speakingFloor import release_lost_floor
from app.services.speakingRequest import queue_dicts

# meeting_id → {(request_id, "now" | "next")} đã báo riêng cho người đó rồi, khỏi báo lại mỗi lần hàng đổi.
_announced: dict[int, set[tuple[int, str]]] = {}


def broadcast_released(meeting_id, released=None):
    """Thu mic + chia sẻ của người không còn quyền nói rồi báo cho cả phòng. `released` có sẵn thì chỉ báo."""
    mics, shares = released if released is not None else release_lost_floor(meeting_id)
    room = meeting_room_name(meeting_id)
    for m in mics:
        socketio.emit("mic_state_changed", m.to_dict(), room=room)
    for s in shares:
        socketio.emit("screen_share_changed", s.to_dict(), room=room)


def _announce_turns(meeting_id, queue):
    """Báo RIÊNG cho người vừa tới lượt và người kế tiếp (room cá nhân): đang ở trang khác vẫn biết mà chuẩn bị."""
    by_turn = {d["luot"]: d for d in queue if d["luot"]}
    now = {}
    if 1 in by_turn:
        now[(by_turn[1]["id"], "now")] = by_turn[1]
    if 2 in by_turn:
        now[(by_turn[2]["id"], "next")] = by_turn[2]
    before = _announced.get(meeting_id, set())
    if now:
        _announced[meeting_id] = set(now)
    else:
        _announced.pop(meeting_id, None)
    fresh = {k: d for k, d in now.items() if k not in before}
    if not fresh:
        return
    meeting = db.session.get(Meeting, meeting_id)
    for (request_id, kind), d in fresh.items():
        socketio.emit(
            "speaking_turn",
            {
                "meeting_id": meeting_id,
                "tieu_de": meeting.tieu_de if meeting else None,
                "request_id": request_id,
                "kind": kind,
                "cho_nguoi": d["cho_nguoi"],
            },
            room=user_room_name(d["user_id"]),
        )


def broadcast_queue(meeting_id):
    """Hàng phát biểu vừa đổi: thu quyền người hết lượt, báo hàng mới cho cả phòng, báo riêng người sắp tới lượt."""
    released = release_lost_floor(meeting_id)
    queue = queue_dicts(meeting_id)
    socketio.emit(
        "speaking_queue_updated", {"meeting_id": meeting_id, "queue": queue}, room=meeting_room_name(meeting_id)
    )
    broadcast_released(meeting_id, released)
    _announce_turns(meeting_id, queue)
