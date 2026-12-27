from flask import current_app, request
from flask_socketio import emit, join_room, leave_room

from app.extensions import socketio
from app.helpers.FloorBroadcast import broadcast_released
from app.helpers.SocketRoomHelper import meeting_room_name
from app.services.meetingParticipant import get_participant
from app.services.speakingFloor import release_media
from app.sockets.auth import get_socket_user_id

# Ai đang thật sự có mặt (đã join_meeting) trong từng cuộc họp — chỉ tồn tại trong bộ nhớ tiến
# trình (mất khi restart server), KHÔNG phải dữ liệu nghiệp vụ cần lưu DB, chỉ dùng để trả roster
# ban đầu cho client vừa join (vd để WebRTC mesh — xem useWebRTCMesh.ts FE — biết chủ động nối tới
# những ai ĐÃ có mặt từ trước, vì event participant_joined chỉ bắn cho người vào SAU).
_online_participants: dict[int, set[int]] = {}
# sid -> các meeting_id đã join qua sid đó, để dọn đúng khi mất kết nối đột ngột (đóng tab, rớt mạng)
# thay vì chỉ dựa vào leave_meeting (có thể không kịp gửi).
_sid_meetings: dict[str, set[int]] = {}
# sid -> user_id, để biết một người còn mở cuộc họp ở cửa sổ khác hay không.
_sid_user: dict[str, int] = {}
# sid -> các meeting_id mà THIẾT BỊ này đang nối tiếng/hình (WebRTC). Tính theo thiết bị chứ không theo người: một
# người mở cả web lẫn app thì mỗi nơi là một đầu nối riêng, gộp lại thì chỉ một nơi nghe/thấy được.
_sid_media: dict[str, set[int]] = {}

# Rời phòng rồi chờ bấy nhiêu giây mới tắt mic + dừng chia sẻ của người đó: rớt mạng chốc lát hay tải lại trang
# thì vào lại kịp, không mất lượt đang nói.
LEAVE_GRACE_SECONDS = 8


def _still_in_meeting(meeting_id, user_id):
    return any(meeting_id in meetings and _sid_user.get(sid) == user_id for sid, meetings in _sid_meetings.items())


def release_if_gone(meeting_id, user_id):
    """Người đã rời hẳn phòng họp trực tuyến: tắt mic, dừng phiên chia sẻ còn treo (không thì TV trong phòng 3D cứ
    chờ một màn hình không bao giờ tới, và người sau không chia sẻ được)."""
    if _still_in_meeting(meeting_id, user_id):
        return
    broadcast_released(meeting_id, release_media(meeting_id, [user_id]))


def _release_later(app, meeting_id, user_id):
    socketio.sleep(LEAVE_GRACE_SECONDS)
    with app.app_context():
        try:
            release_if_gone(meeting_id, user_id)
        except Exception:
            from app.models import db

            db.session.rollback()
            app.logger.exception("Không thu được mic / chia sẻ của người đã rời phòng họp.")


def is_media_peer(sid, meeting_id):
    return meeting_id in _sid_media.get(sid, ())


def _leave_media(meeting_id, sid, user_id):
    if is_media_peer(sid, meeting_id):
        _sid_media[sid].discard(meeting_id)
        emit("webrtc_peer_left", {"meeting_id": meeting_id, "sid": sid, "user_id": user_id}, room=meeting_room_name(meeting_id))


def _remove_from_meeting(meeting_id, user_id):
    if _still_in_meeting(meeting_id, user_id):
        return  # còn mở ở thiết bị khác
    online = _online_participants.get(meeting_id)
    if online and user_id in online:
        online.discard(user_id)
        emit("participant_left", {"user_id": user_id}, room=meeting_room_name(meeting_id))
        if not current_app.config.get("TESTING"):  # test gọi thẳng release_if_gone
            socketio.start_background_task(_release_later, current_app._get_current_object(), meeting_id, user_id)


@socketio.on("join_meeting")
def handle_join_meeting(data):
    user_id = get_socket_user_id()
    meeting_id = (data or {}).get("meeting_id")

    if not user_id or not meeting_id:
        return {"status": "error", "message": "Thiếu meeting_id hoặc chưa xác thực."}

    if not get_participant(meeting_id, user_id):
        return {"status": "error", "message": "Bạn không thuộc cuộc họp này."}

    join_room(meeting_room_name(meeting_id))

    online = _online_participants.setdefault(meeting_id, set())
    online_user_ids = [uid for uid in online if uid != user_id]
    online.add(user_id)
    _sid_meetings.setdefault(request.sid, set()).add(meeting_id)
    _sid_user[request.sid] = user_id

    emit("participant_joined", {"user_id": user_id}, room=meeting_room_name(meeting_id))
    # online_user_ids: những ai ĐÃ có mặt trước mình — FE dùng để chủ động nối WebRTC tới họ luôn,
    # không chỉ chờ họ nối tới mình (họ sẽ không gửi participant_joined cho người vào SAU họ nữa).
    ack = {"status": "ok", "online_user_ids": online_user_ids}
    if data.get("media"):
        ack["media_peers"] = [
            {"sid": sid, "user_id": _sid_user[sid]}
            for sid in _sid_media
            if sid != request.sid and is_media_peer(sid, meeting_id)
        ]
        _sid_media.setdefault(request.sid, set()).add(meeting_id)
        emit(
            "webrtc_peer_joined",
            {"meeting_id": meeting_id, "sid": request.sid, "user_id": user_id},
            room=meeting_room_name(meeting_id),
            include_self=False,
        )
    return ack


@socketio.on("leave_meeting")
def handle_leave_meeting(data):
    user_id = get_socket_user_id()
    meeting_id = (data or {}).get("meeting_id")

    if not meeting_id:
        return {"status": "error", "message": "Thiếu meeting_id."}

    leave_room(meeting_room_name(meeting_id))
    _sid_meetings.get(request.sid, set()).discard(meeting_id)
    if user_id:
        _leave_media(meeting_id, request.sid, user_id)
        _remove_from_meeting(meeting_id, user_id)
    return {"status": "ok"}


@socketio.on("disconnect")
def handle_meeting_room_disconnect():
    # Flask-SocketIO chỉ giữ MỘT handler cho mỗi sự kiện — mọi việc cần làm khi mất kết nối đều gọi từ đây.
    try:
        from app.services.accessLog import on_disconnect

        on_disconnect(request.sid)
    except Exception:
        from app.models import db

        db.session.rollback()
    user_id = get_socket_user_id()
    meeting_ids = _sid_meetings.pop(request.sid, set())
    _sid_user.pop(request.sid, None)
    if not user_id:
        _sid_media.pop(request.sid, None)
        return
    for meeting_id in meeting_ids:
        _leave_media(meeting_id, request.sid, user_id)
        _remove_from_meeting(meeting_id, user_id)
    _sid_media.pop(request.sid, None)
