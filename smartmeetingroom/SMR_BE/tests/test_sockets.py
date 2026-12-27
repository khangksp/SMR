from flask_jwt_extended import create_access_token

from app.extensions import socketio
from app.models import db
from app.models.Meeting import Meeting
from tests.helpers import create_user, mark_in_progress


def _make_user_and_token(email):
    user = create_user(email)
    token = create_access_token(identity=str(user.id))
    return user.to_dict(), token


def test_socket_connect_requires_token(app):
    socket_client = socketio.test_client(app)
    assert not socket_client.is_connected()


def test_socket_join_meeting_and_attendance_broadcast(app, client):
    secretary, secretary_token = _make_user_and_token("thuky_socket@example.com")
    chair, _ = _make_user_and_token("chutri_socket@example.com")

    resp = client.post(
        "/api/v1/meetings",
        json={
            "tieu_de": "Họp socket",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair["id"],
        },
        headers={"Authorization": f"Bearer {secretary_token}"},
    )
    meeting_id = resp.get_json()["data"]["id"]
    mark_in_progress(db.session.get(Meeting, meeting_id))  # điểm danh chỉ được khi đang diễn ra

    socket_client = socketio.test_client(app, auth={"token": secretary_token})
    assert socket_client.is_connected()

    ack = socket_client.emit("join_meeting", {"meeting_id": meeting_id}, callback=True)
    assert ack["status"] == "ok"

    socket_client.get_received()  # bỏ qua broadcast participant_joined

    ack = socket_client.emit(
        "attendance_check_in", {"meeting_id": meeting_id, "status": "CO_MAT"}, callback=True
    )
    assert ack["status"] == "ok"

    received = socket_client.get_received()
    event_names = [msg["name"] for msg in received]
    assert "attendance_updated" in event_names

    socket_client.disconnect()


def test_socket_join_meeting_returns_roster_of_who_is_already_there(app, client):
    secretary, secretary_token = _make_user_and_token("thuky_roster@example.com")
    chair, chair_token = _make_user_and_token("chutri_roster@example.com")

    resp = client.post(
        "/api/v1/meetings",
        json={
            "tieu_de": "Họp roster",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair["id"],
        },
        headers={"Authorization": f"Bearer {secretary_token}"},
    )
    meeting_id = resp.get_json()["data"]["id"]

    secretary_socket = socketio.test_client(app, auth={"token": secretary_token})
    ack = secretary_socket.emit("join_meeting", {"meeting_id": meeting_id}, callback=True)
    assert ack["status"] == "ok"
    assert ack["online_user_ids"] == []

    # Người vào SAU phải thấy được người ĐÃ có mặt trong roster trả về — đây là phần bù cho việc
    # event participant_joined chỉ bắn cho người vào sau, không giúp người mới biết ai đã ở đó.
    chair_socket = socketio.test_client(app, auth={"token": chair_token})
    ack = chair_socket.emit("join_meeting", {"meeting_id": meeting_id}, callback=True)
    assert ack["status"] == "ok"
    assert ack["online_user_ids"] == [secretary["id"]]

    secretary_socket.disconnect()
    chair_socket.disconnect()


def test_socket_disconnect_removes_from_roster(app, client):
    secretary, secretary_token = _make_user_and_token("thuky_roster2@example.com")
    chair, chair_token = _make_user_and_token("chutri_roster2@example.com")

    resp = client.post(
        "/api/v1/meetings",
        json={
            "tieu_de": "Họp roster 2",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair["id"],
        },
        headers={"Authorization": f"Bearer {secretary_token}"},
    )
    meeting_id = resp.get_json()["data"]["id"]

    secretary_socket = socketio.test_client(app, auth={"token": secretary_token})
    secretary_socket.emit("join_meeting", {"meeting_id": meeting_id}, callback=True)
    secretary_socket.disconnect()

    chair_socket = socketio.test_client(app, auth={"token": chair_token})
    ack = chair_socket.emit("join_meeting", {"meeting_id": meeting_id}, callback=True)
    assert ack["online_user_ids"] == []

    chair_socket.disconnect()


def test_webrtc_signal_goes_to_one_device_not_to_every_device_of_that_person(app, client):
    """Chủ trì mở cả web lẫn app: mỗi thiết bị là một đầu nối riêng, đóng một nơi không cắt nơi kia."""
    secretary, secretary_token = _make_user_and_token("thuky_webrtc@example.com")
    chair, chair_token = _make_user_and_token("chutri_webrtc@example.com")

    resp = client.post(
        "/api/v1/meetings",
        json={
            "tieu_de": "Họp WebRTC",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair["id"],
        },
        headers={"Authorization": f"Bearer {secretary_token}"},
    )
    meeting_id = resp.get_json()["data"]["id"]
    join = {"meeting_id": meeting_id, "media": True}

    web = socketio.test_client(app, auth={"token": chair_token})
    phone = socketio.test_client(app, auth={"token": chair_token})
    listener = socketio.test_client(app, auth={"token": chair_token})  # chỉ nghe tin, không nối tiếng/hình
    sender = socketio.test_client(app, auth={"token": secretary_token})
    assert web.emit("join_meeting", join, callback=True)["media_peers"] == []
    web_sid = phone.emit("join_meeting", join, callback=True)["media_peers"][0]["sid"]
    listener.emit("join_meeting", {"meeting_id": meeting_id}, callback=True)
    peers = sender.emit("join_meeting", join, callback=True)["media_peers"]
    assert [p["user_id"] for p in peers] == [chair["id"]] * 2
    phone_sid = next(p["sid"] for p in peers if p["sid"] != web_sid)
    for c in (web, phone, listener, sender):
        c.get_received()

    def signals(c):
        return [m["args"][0] for m in c.get_received() if m["name"] == "webrtc_signal"]

    offer = {"meeting_id": meeting_id, "to_sid": phone_sid, "kind": "offer", "payload": {"type": "offer", "sdp": "fake-sdp"}}
    assert sender.emit("webrtc_signal", offer, callback=True)["status"] == "ok"
    got = signals(phone)
    assert len(got) == 1 and got[0]["from_user_id"] == secretary["id"] and got[0]["payload"]["sdp"] == "fake-sdp"
    assert signals(web) == [] and signals(listener) == []

    listener.disconnect()
    web.disconnect()
    received = sender.get_received()
    assert [m["args"][0]["sid"] for m in received if m["name"] == "webrtc_peer_left"] == [web_sid]
    assert not [m for m in received if m["name"] == "participant_left"]  # vẫn còn trên điện thoại
    assert sender.emit("webrtc_signal", offer, callback=True)["status"] == "ok"
    assert sender.emit("webrtc_signal", {**offer, "to_sid": web_sid}, callback=True)["status"] == "error"

    phone.disconnect()
    sender.disconnect()


def test_socket_join_meeting_rejects_non_participant(app, client):
    _, secretary_token = _make_user_and_token("thuky_socket2@example.com")
    chair, _ = _make_user_and_token("chutri_socket2@example.com")
    outsider, outsider_token = _make_user_and_token("outsider_socket@example.com")

    resp = client.post(
        "/api/v1/meetings",
        json={
            "tieu_de": "Họp socket 2",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair["id"],
        },
        headers={"Authorization": f"Bearer {secretary_token}"},
    )
    meeting_id = resp.get_json()["data"]["id"]

    socket_client = socketio.test_client(app, auth={"token": outsider_token})
    ack = socket_client.emit("join_meeting", {"meeting_id": meeting_id}, callback=True)
    assert ack["status"] == "error"

    socket_client.disconnect()
