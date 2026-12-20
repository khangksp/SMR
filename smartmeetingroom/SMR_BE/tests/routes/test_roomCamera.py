"""Quyền xem camera phòng họp: vé chỉ cấp cho người tham dự cuộc họp ĐANG DIỄN RA; luồng/ảnh phải
có vé hợp lệ của đúng phòng. Không chạm camera thật (không gọi tới ffmpeg)."""

import time

import pytest
from flask_jwt_extended import create_access_token

from app.helpers.CameraTokenHelper import create_camera_token, verify_camera_token
from app.helpers.errors import AppError
from app.models import db
from app.models.Room import Room
from tests.helpers import create_user, mark_in_progress


def _setup(app):
    from app.services.meeting import create_meeting

    room = Room(ten_phong="Phòng ISRC", suc_chua=20, vi_tri="Tầng 1", camera_url="rtsp://10.0.0.9:554/live")
    db.session.add(room)
    db.session.commit()
    chair = create_user("chair_cam@example.com")
    outsider = create_user("outsider_cam@example.com")
    meeting = create_meeting(
        {"tieu_de": "Họp", "thoi_gian_bat_dau": "2026-11-02T02:00:00", "chu_tri_user_id": chair.id, "room_id": room.id},
        chair.id,
    )
    return room, chair, outsider, meeting


def _get(client, url, user):
    token = create_access_token(identity=str(user.id))
    return client.get(url, headers={"Authorization": f"Bearer {token}"})


def test_ticket_only_while_meeting_in_progress(client, app):
    room, chair, _outsider, meeting = _setup(app)
    res = _get(client, f"/api/v1/meetings/{meeting.id}/camera", chair)
    assert res.status_code == 200
    assert res.get_json()["data"]["available"] is False

    mark_in_progress(meeting)
    data = _get(client, f"/api/v1/meetings/{meeting.id}/camera", chair).get_json()["data"]
    assert data["available"] is True
    assert data["stream_url"].startswith(f"/api/v1/rooms/{room.id}/camera/stream?t=")
    assert "10.0.0.9" not in data["stream_url"]  # không lộ địa chỉ/mật khẩu camera


def test_outsider_gets_no_ticket(client, app):
    _room, _chair, outsider, meeting = _setup(app)
    mark_in_progress(meeting)
    res = _get(client, f"/api/v1/meetings/{meeting.id}/camera", outsider)
    assert res.status_code in (400, 403)


def test_stream_requires_valid_ticket_for_that_room(client, app):
    room, *_ = _setup(app)
    assert client.get(f"/api/v1/rooms/{room.id}/camera/stream").status_code == 403
    assert client.get(f"/api/v1/rooms/{room.id}/camera/snapshot?t=abc").status_code == 403
    other_room_token, _ = create_camera_token(room.id + 1)
    assert client.get(f"/api/v1/rooms/{room.id}/camera/snapshot?t={other_room_token}").status_code == 403


def test_expired_ticket_rejected(app):
    token, _ = create_camera_token(5, ttl_seconds=-1)
    with pytest.raises(AppError):
        verify_camera_token(token, 5)
    good, exp = create_camera_token(5)
    verify_camera_token(good, 5)
    assert exp > time.time()


def test_camera_url_must_not_contain_password(app):
    from app.services.room import create_room

    admin = create_user("admin_cam@example.com")
    with pytest.raises(ValueError):
        create_room({"ten_phong": "P", "suc_chua": 5, "vi_tri": "T1", "camera_url": "rtsp://u:p@10.0.0.9/live"}, admin.id)


def test_credentials_are_injected_only_internally(app, monkeypatch):
    from app.services import cameraRelay
    from config import Config

    monkeypatch.setattr(Config, "CAMERA_CREDENTIALS", "10.0.0.9=FIRA:P@ss,10.0.0.10=x:y")
    url = cameraRelay.with_credentials("rtsp://10.0.0.9:554/cam/realmonitor?channel=1&subtype=1")
    assert url == "rtsp://FIRA:P%40ss@10.0.0.9:554/cam/realmonitor?channel=1&subtype=1"
    assert cameraRelay.with_credentials("rtsp://10.0.0.99/live") == "rtsp://10.0.0.99/live"
