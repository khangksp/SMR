"""Relay tín hiệu WebRTC (offer/answer/ICE candidate) giữa 2 client cụ thể trong cùng cuộc họp —
server không lưu nội dung SDP, chỉ chuyển tiếp cho đúng người nhận (`to_user_id`). Media (âm thanh mic,
hình chia sẻ màn hình) đi thẳng peer-to-peer giữa các trình duyệt sau khi kết nối được thiết lập, không
qua server — nên khoá mic/chia sẻ phải làm ngay ở đây: người chưa được phép nói thì phần gửi tiếng/hình
trong SDP bị gỡ trước khi chuyển đi (helpers/SdpGate.py)."""

from flask_socketio import emit

from app.extensions import socketio
from app.helpers.SocketRoomHelper import meeting_room_name
from app.helpers.RateLimiter import check_rate
from app.helpers.SdpGate import strip_outgoing_media
from app.services.meetingParticipant import get_participant
from app.services.speakingFloor import has_floor
from app.sockets.auth import get_socket_user_id


@socketio.on("webrtc_signal")
def handle_webrtc_signal(data):
    user_id = get_socket_user_id()
    meeting_id = (data or {}).get("meeting_id")
    to_user_id = (data or {}).get("to_user_id")
    kind = (data or {}).get("kind")

    if not user_id or not meeting_id or not to_user_id or kind not in ("offer", "answer", "ice-candidate"):
        return {"status": "error", "message": "Thiếu hoặc sai dữ liệu tín hiệu WebRTC."}

    # Trước đây ai có tài khoản cũng gửi được tín hiệu vào phòng của BẤT KỲ cuộc họp nào (làm nhiễu/quấy rối
    # cuộc họp đang diễn ra). Chỉ thành viên của cuộc họp mới được phát, và có trần số tín hiệu mỗi phút.
    if not get_participant(meeting_id, user_id):
        return {"status": "error", "message": "Bạn không thuộc cuộc họp này."}
    try:
        check_rate(f"webrtc:{user_id}", 1200, 60)
    except ValueError as e:
        return {"status": "error", "message": str(e)}

    payload = (data or {}).get("payload")
    if kind in ("offer", "answer"):
        if not isinstance(payload, dict) or not isinstance(payload.get("sdp"), str):
            return {"status": "error", "message": "Thiếu hoặc sai dữ liệu tín hiệu WebRTC."}
        if not has_floor(meeting_id, user_id):
            payload = {**payload, "sdp": strip_outgoing_media(payload["sdp"])}

    # Broadcast cho cả room (đơn giản, tái dùng room có sẵn) — mỗi client tự lọc theo to_user_id,
    # bỏ qua tín hiệu không phải gửi cho mình. Phòng họp nhỏ nên không đáng lo về băng thông thừa.
    emit(
        "webrtc_signal",
        {
            "meeting_id": meeting_id,
            "from_user_id": user_id,
            "to_user_id": to_user_id,
            "kind": kind,
            "payload": payload,
        },
        room=meeting_room_name(meeting_id),
    )
    return {"status": "ok"}
