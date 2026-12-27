"""Khoá mic + chia sẻ màn hình: chỉ Chủ trì, Thư ký và người ĐANG TỚI LƯỢT phát biểu mới mở được."""

import pytest

from app.extensions import socketio
from app.helpers.SdpGate import strip_outgoing_media
from app.models import db
from app.models.enums import TrangThaiPhien, VaiTro
from app.services.meeting import create_meeting, end_meeting
from app.services.meetingParticipant import get_participant, remove_participant, set_assist_role
from app.services.micState import list_mic_states_for_user, set_mic_state
from app.services.screenShare import can_share, get_active_share, get_active_share_for_user, start_share, stop_share
from app.services.speakingFloor import floor_user_ids, has_floor, release_lost_floor
from app.services.speakingRequest import cancel, current_turn, decide, mark_spoken, queue_dicts, register
from flask_jwt_extended import create_access_token
from tests.helpers import create_user, mark_in_progress

SDP = "\r\n".join(
    [
        "v=0",
        "o=- 1 2 IN IP4 127.0.0.1",
        "s=-",
        "t=0 0",
        "m=audio 9 UDP/TLS/RTP/SAVPF 111",
        "a=mid:0",
        "a=sendrecv",
        "a=rtpmap:111 opus/48000/2",
        "m=video 9 UDP/TLS/RTP/SAVPF 96",
        "a=mid:1",
        "a=sendonly",
        "m=audio 9 UDP/TLS/RTP/SAVPF 111",
        "a=mid:2",
        "a=recvonly",
        "",
    ]
)


class Room:
    def __init__(self, tag, live=True):
        self.chair = create_user(f"ct_{tag}@example.com", "Chủ Trì")
        self.sec = create_user(f"tk_{tag}@example.com", "Thư Ký")
        self.a = create_user(f"a_{tag}@example.com", "Người A")
        self.b = create_user(f"b_{tag}@example.com", "Người B")
        self.meeting = create_meeting(
            {
                "tieu_de": "Họp khoá mic",
                "thoi_gian_bat_dau": "2026-08-20T09:00:00",
                "chu_tri_user_id": self.chair.id,
                "thanh_vien_user_ids": [self.a.id, self.b.id],
            },
            self.sec.id,
        )
        self.id = self.meeting.id
        if live:
            mark_in_progress(self.meeting)

    def approve(self, user, by=None):
        req = register(self.id, user.id)
        decide(self.id, req.id, (by or self.chair).id, True)
        return req


def _muted(room, user, viewer=None):
    states = {s["user_id"]: s["is_muted"] for s in list_mic_states_for_user(room.id, (viewer or room.chair).id)}
    return states.get(user.id, True)


def _denied(fn, *args):
    with pytest.raises(ValueError):
        fn(*args)


def test_member_is_locked_until_approved_and_in_turn(app):
    room = Room("lock")
    # chưa xin: khoá cả hai
    _denied(set_mic_state, room.id, room.a.id, False, room.a.id)
    _denied(start_share, room.id, room.a.id)
    # mới xin, chưa ai đồng ý: vẫn khoá
    ra = register(room.id, room.a.id)
    _denied(set_mic_state, room.id, room.a.id, False, room.a.id)
    _denied(start_share, room.id, room.a.id)
    assert _muted(room, room.a)
    # được đồng ý và tới lượt: mở cả hai
    decide(room.id, ra.id, room.chair.id, True)
    assert set_mic_state(room.id, room.a.id, False, room.a.id).is_muted is False
    assert start_share(room.id, room.a.id).trang_thai == TrangThaiPhien.ACTIVE


def test_approved_but_waiting_for_turn_is_still_locked(app):
    room = Room("wait")
    ra = room.approve(room.a)
    room.approve(room.b)  # B được duyệt nhưng A đang nói
    _denied(set_mic_state, room.id, room.b.id, False, room.b.id)
    _denied(start_share, room.id, room.b.id)
    set_mic_state(room.id, room.a.id, False, room.a.id)
    start_share(room.id, room.a.id)

    mark_spoken(room.id, ra.id, room.chair.id)
    mics, shares = release_lost_floor(room.id)  # route/socket gọi qua broadcast_queue
    assert [m.user_id for m in mics] == [room.a.id]
    assert [s.user_id for s in shares] == [room.a.id]
    # A hết quyền, B lên lượt
    _denied(set_mic_state, room.id, room.a.id, False, room.a.id)
    assert set_mic_state(room.id, room.b.id, False, room.b.id).is_muted is False
    assert start_share(room.id, room.b.id).user_id == room.b.id


def test_rejected_member_stays_locked(app):
    room = Room("reject")
    req = register(room.id, room.a.id)
    decide(room.id, req.id, room.chair.id, False)
    _denied(set_mic_state, room.id, room.a.id, False, room.a.id)
    assert not can_share(room.id, room.a.id)


def test_moderators_always_have_the_floor_but_assistant_does_not(app):
    room = Room("mod")
    assert set_mic_state(room.id, room.chair.id, False, room.chair.id).is_muted is False
    assert set_mic_state(room.id, room.sec.id, False, room.sec.id).is_muted is False
    set_assist_role(room.id, get_participant(room.id, room.a.id).id, True, room.chair.id)
    _denied(set_mic_state, room.id, room.a.id, False, room.a.id)
    _denied(start_share, room.id, room.a.id)
    assert floor_user_ids(room.id) == {room.chair.id, room.sec.id}


def test_chair_cannot_open_the_mic_of_someone_without_the_floor(app):
    room = Room("force")
    _denied(set_mic_state, room.id, room.a.id, False, room.chair.id)
    _denied(start_share, room.id, room.chair.id, room.a.id)
    room.approve(room.a)
    assert set_mic_state(room.id, room.a.id, False, room.chair.id).is_muted is False
    # Thư ký tắt hộ được nhưng không bật hộ được
    assert set_mic_state(room.id, room.a.id, True, room.sec.id).is_muted is True
    _denied(set_mic_state, room.id, room.a.id, False, room.sec.id)
    # người dự không đụng được mic của người khác
    _denied(set_mic_state, room.id, room.a.id, True, room.b.id)


def test_secretary_can_approve_and_close_a_turn_members_cannot(app):
    room = Room("sec")
    req = register(room.id, room.a.id)
    _denied(decide, room.id, req.id, room.a.id, True)  # tự duyệt cho mình
    _denied(decide, room.id, req.id, room.b.id, True)
    decide(room.id, req.id, room.sec.id, True)
    assert current_turn(room.id).user_id == room.a.id
    _denied(mark_spoken, room.id, req.id, room.b.id)
    mark_spoken(room.id, req.id, room.sec.id)
    assert current_turn(room.id) is None


def test_speaker_can_finish_own_turn_and_waiting_person_can_withdraw(app):
    room = Room("self")
    ra = room.approve(room.a)
    rb = room.approve(room.b)
    _denied(cancel, room.id, ra.id, room.a.id)  # đang nói thì bấm Nói xong, không phải huỷ
    cancel(room.id, rb.id, room.b.id)  # đã duyệt nhưng chưa tới lượt: rút được
    mark_spoken(room.id, ra.id, room.a.id)
    assert current_turn(room.id) is None
    assert not has_floor(room.id, room.a.id)


def test_stale_open_mic_is_reported_as_muted(app):
    """Dòng mic_state còn sót trạng thái bật (dữ liệu cũ) → vẫn trả về là đang tắt, máy người nghe không phát."""
    from app.services.micState import get_or_create_mic_state

    room = Room("stale")
    state = get_or_create_mic_state(room.id, room.a.id)
    state.is_muted = False
    db.session.commit()
    assert _muted(room, room.a)


def test_stale_share_of_someone_without_floor_does_not_block(app):
    from app.models.ScreenShareSession import ScreenShareSession

    room = Room("staleshare")
    db.session.add(ScreenShareSession(meeting_id=room.id, user_id=room.a.id))
    db.session.commit()
    assert get_active_share_for_user(room.id, room.b.id) is None
    assert start_share(room.id, room.chair.id).user_id == room.chair.id


def test_everything_is_closed_when_the_meeting_ends(app):
    room = Room("end")
    set_mic_state(room.id, room.chair.id, False, room.chair.id)
    start_share(room.id, room.chair.id)
    end_meeting(room.id, room.chair.id)
    assert floor_user_ids(room.id) == set()
    mics, shares = release_lost_floor(room.id)
    assert len(mics) == 1 and len(shares) == 1
    _denied(set_mic_state, room.id, room.chair.id, False, room.chair.id)
    _denied(start_share, room.id, room.chair.id)


def test_removed_speaker_gives_up_the_turn(app):
    room = Room("kick")
    room.approve(room.a)
    room.approve(room.b)
    remove_participant(room.id, get_participant(room.id, room.a.id).id, room.sec.id)
    assert current_turn(room.id).user_id == room.b.id
    assert not has_floor(room.id, room.a.id)


def test_secretary_can_stop_someones_share(app):
    room = Room("stop")
    room.approve(room.a)
    s = start_share(room.id, room.a.id)
    _denied(stop_share, room.id, s.id, room.b.id)
    stop_share(room.id, s.id, room.sec.id)
    assert get_active_share(room.id) is None


# ---------- tín hiệu WebRTC ----------


def test_sdp_gate_turns_sending_into_receive_only():
    out = strip_outgoing_media(SDP)
    assert "a=sendrecv" not in out and "a=sendonly" not in out
    assert out.count("a=recvonly") == 2 and out.count("a=inactive") == 1
    assert len(out.split("\r\n")) == len(SDP.split("\r\n"))


def test_sdp_gate_handles_missing_direction_and_odd_formatting():
    # không ghi hướng = gửi và nhận theo chuẩn → phải bị ghi rõ là chỉ nhận
    bare = "v=0\r\ns=-\r\nm=audio 9 X 111\r\na=mid:0\r\nm=video 9 X 96\r\na=mid:1\r\n"
    out = strip_outgoing_media(bare)
    assert out.count("a=recvonly") == 2
    assert out.index("a=mid:0") < out.index("a=recvonly") < out.index("m=video")
    # hướng ghi ở đầu phiên, chữ hoa, dấu cách thừa, xuống dòng kiểu \n
    odd = "v=0\ns=-\na=sendonly\nm=audio 9 X 111\na=mid:0\nm=video 9 X 96\nA=SendRecv \n"
    low = strip_outgoing_media(odd).lower()
    assert "a=sendrecv" not in low and "a=sendonly" not in low
    # trộn hai kiểu xuống dòng để giấu hướng gửi
    mixed = "v=0\r\ns=-\r\nm=audio 9 X 111\r\na=mid:0\na=sendrecv\r\n"
    assert "sendrecv" not in strip_outgoing_media(mixed)
    # đường dữ liệu không phải tiếng/hình thì giữ nguyên
    data = "v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=mid:0\r\n"
    assert strip_outgoing_media(data) == data


def _socket(app, user):
    c = socketio.test_client(app, auth={"token": create_access_token(identity=str(user.id))})
    assert c.is_connected()
    return c


def _names(client):
    return [(m["name"], m["args"][0] if m["args"] else None) for m in client.get_received()]


def test_signal_from_locked_member_loses_its_outgoing_media(app):
    room = Room("sig")
    ca, cc = _socket(app, room.a), _socket(app, room.chair)
    for c in (ca, cc):
        assert c.emit("join_meeting", {"meeting_id": room.id, "media": True}, callback=True)["status"] == "ok"
        c.get_received()
    ack = ca.emit("join_meeting", {"meeting_id": room.id, "media": True}, callback=True)
    chair_sid = ack["media_peers"][0]["sid"]
    cc.get_received()

    def send(kind="offer"):
        ack = ca.emit(
            "webrtc_signal",
            {"meeting_id": room.id, "to_sid": chair_sid, "kind": kind, "payload": {"type": kind, "sdp": SDP}},
            callback=True,
        )
        assert ack["status"] == "ok"
        return next(d["payload"]["sdp"] for n, d in _names(cc) if n == "webrtc_signal")

    for kind in ("offer", "answer"):
        assert "a=sendrecv" not in send(kind) and "a=sendonly" not in send(kind)
    req = register(room.id, room.a.id)
    assert "a=sendrecv" not in send()  # mới xin, chưa được đồng ý
    decide(room.id, req.id, room.chair.id, True)
    assert send() == SDP  # tới lượt: đi nguyên vẹn
    mark_spoken(room.id, req.id, room.chair.id)
    assert "a=sendrecv" not in send()

    bad = ca.emit(
        "webrtc_signal",
        {"meeting_id": room.id, "to_sid": chair_sid, "kind": "offer", "payload": {"type": "offer", "sdp": [SDP]}},
        callback=True,
    )
    assert bad["status"] == "error"
    ca.disconnect()
    cc.disconnect()


def test_socket_events_respect_the_lock_and_close_media_after_the_turn(app):
    room = Room("evt")
    ca, cb, cs = _socket(app, room.a), _socket(app, room.b), _socket(app, room.sec)
    for c in (ca, cb, cs):
        c.emit("join_meeting", {"meeting_id": room.id}, callback=True)

    # gọi thẳng Socket.IO, không qua nút bấm: vẫn bị từ chối
    assert ca.emit("mic_set_state", {"meeting_id": room.id, "is_muted": False}, callback=True)["status"] == "error"
    assert ca.emit("screen_share_start", {"meeting_id": room.id}, callback=True)["status"] == "error"

    ids = {}
    for c, u in ((ca, room.a), (cb, room.b)):
        c.emit("speaking_register", {"meeting_id": room.id}, callback=True)
        ids[u.id] = next(q["id"] for q in queue_dicts(room.id) if q["user_id"] == u.id)
    for c in (ca, cb, cs):
        c.get_received()
    assert (
        ca.emit(
            "speaking_decide", {"meeting_id": room.id, "request_id": ids[room.a.id], "approved": True}, callback=True
        )["status"]
        == "error"
    )
    for u in (room.a, room.b):  # Thư ký duyệt cả hai
        ack = cs.emit(
            "speaking_decide", {"meeting_id": room.id, "request_id": ids[u.id], "approved": True}, callback=True
        )
        assert ack["status"] == "ok"

    # báo riêng: A tới lượt, B sắp tới lượt và biết đang đợi ai
    turn_a = [d for n, d in _names(ca) if n == "speaking_turn"]
    turn_b = [d for n, d in _names(cb) if n == "speaking_turn"]
    assert [d["kind"] for d in turn_a] == ["now"]
    assert [(d["kind"], d["cho_nguoi"]) for d in turn_b] == [("next", "Người A")]

    assert ca.emit("mic_set_state", {"meeting_id": room.id, "is_muted": False}, callback=True)["status"] == "ok"
    assert ca.emit("screen_share_start", {"meeting_id": room.id}, callback=True)["status"] == "ok"
    for c in (ca, cb, cs):
        c.get_received()

    # A tự bấm Nói xong → mic tắt, chia sẻ dừng, B lên lượt; mọi máy đều được báo
    ack = ca.emit("speaking_mark_spoken", {"meeting_id": room.id, "request_id": ids[room.a.id]}, callback=True)
    assert ack["status"] == "ok"
    events = _names(cb)
    assert any(n == "mic_state_changed" and d["user_id"] == room.a.id and d["is_muted"] for n, d in events)
    assert any(n == "screen_share_changed" and d["trang_thai"] == TrangThaiPhien.ENDED for n, d in events)
    assert [d["kind"] for n, d in events if n == "speaking_turn"] == ["now"]
    queue = next(d for n, d in events if n == "speaking_queue_updated")
    assert queue["meeting_id"] == room.id
    for c in (ca, cb, cs):
        c.disconnect()


def test_leaving_the_room_closes_mic_and_share(app):
    from app.sockets.meeting_room import release_if_gone

    room = Room("gone")
    set_mic_state(room.id, room.chair.id, False, room.chair.id)
    start_share(room.id, room.chair.id)
    one, two = _socket(app, room.chair), _socket(app, room.chair)
    for c in (one, two):
        c.emit("join_meeting", {"meeting_id": room.id}, callback=True)
    one.disconnect()
    release_if_gone(room.id, room.chair.id)  # còn mở ở cửa sổ khác: giữ nguyên
    assert get_active_share(room.id) is not None and not _muted(room, room.chair)
    two.disconnect()
    release_if_gone(room.id, room.chair.id)
    assert get_active_share(room.id) is None and _muted(room, room.chair)


def test_rest_routes_return_floor_locked(app, client):
    room = Room("rest")
    headers = {"Authorization": f"Bearer {create_access_token(identity=str(room.a.id))}"}
    r = client.put(f"/api/v1/meetings/{room.id}/mic-states", json={"is_muted": False}, headers=headers)
    assert r.status_code == 403 and r.get_json()["code"] == "FLOOR_LOCKED"
    r = client.post(f"/api/v1/meetings/{room.id}/screen-share/start", json={}, headers=headers)
    assert r.status_code == 403 and r.get_json()["code"] == "FLOOR_LOCKED"
    # người ngoài cuộc họp: báo không thuộc cuộc họp, không lộ gì thêm
    out = create_user("ngoai_rest@example.com", "Người Ngoài")
    h2 = {"Authorization": f"Bearer {create_access_token(identity=str(out.id))}"}
    r = client.put(f"/api/v1/meetings/{room.id}/mic-states", json={"is_muted": False}, headers=h2)
    assert r.get_json()["code"] == "NOT_MEETING_PARTICIPANT"


def test_transfer_of_secretary_role_takes_the_floor_away(app, client):
    room = Room("xfer")
    set_mic_state(room.id, room.sec.id, False, room.sec.id)
    headers = {"Authorization": f"Bearer {create_access_token(identity=str(room.chair.id))}"}
    pid = get_participant(room.id, room.a.id).id
    r = client.put(f"/api/v1/meetings/{room.id}/participants/{pid}/roles/{VaiTro.THU_KY}", headers=headers)
    assert r.status_code == 200
    assert _muted(room, room.sec)
    assert has_floor(room.id, room.a.id) and not has_floor(room.id, room.sec.id)


def test_not_started_meeting_is_locked_for_everyone(app):
    room = Room("early", live=False)
    _denied(set_mic_state, room.id, room.chair.id, False, room.chair.id)
    _denied(start_share, room.id, room.chair.id)
