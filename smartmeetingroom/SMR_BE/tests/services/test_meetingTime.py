from datetime import timedelta

import pytest

from app.models import db
from app.services.documentDeadline import utc_now
from app.services.meeting import create_meeting, update_meeting
from config import Config
from tests.helpers import create_user


def _iso(dt):
    return dt.isoformat() + "Z"


def _users():
    return create_user("thuky@example.com"), create_user("chutri@example.com")


def test_create_rejects_end_before_start(app):
    secretary, chair = _users()
    start = utc_now() + timedelta(days=1)
    with pytest.raises(ValueError, match="kết thúc phải sau"):
        create_meeting(
            {
                "tieu_de": "Họp",
                "thoi_gian_bat_dau": _iso(start),
                "thoi_gian_ket_thuc": _iso(start - timedelta(hours=1)),
                "chu_tri_user_id": chair.id,
            },
            secretary.id,
        )


def test_update_rejects_end_before_start(app):
    # Lỗi gặp thật 19/10: sửa giờ bắt đầu 12:00 mà giờ kết thúc vẫn 10:49 → vẫn lưu được.
    secretary, chair = _users()
    start = utc_now().replace(microsecond=0) + timedelta(days=1)
    meeting = create_meeting(
        {
            "tieu_de": "Họp",
            "thoi_gian_bat_dau": _iso(start),
            "thoi_gian_ket_thuc": _iso(start + timedelta(hours=2)),
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    with pytest.raises(ValueError, match="kết thúc phải sau"):
        update_meeting(
            meeting.id,
            {"thoi_gian_bat_dau": _iso(start + timedelta(hours=3)), "thoi_gian_ket_thuc": _iso(start + timedelta(hours=2))},
            secretary.id,
        )
    db.session.refresh(meeting)
    assert meeting.thoi_gian_bat_dau == start  # không lưu gì


def test_moving_start_alone_keeps_duration(app):
    secretary, chair = _users()
    start = utc_now().replace(microsecond=0) + timedelta(days=1)
    meeting = create_meeting(
        {
            "tieu_de": "Họp",
            "thoi_gian_bat_dau": _iso(start),
            "thoi_gian_ket_thuc": _iso(start + timedelta(hours=2)),
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    update_meeting(meeting.id, {"thoi_gian_bat_dau": _iso(start + timedelta(hours=5))}, secretary.id)
    assert meeting.thoi_gian_ket_thuc == start + timedelta(hours=7)


def test_moving_start_recomputes_deadlines_left_in_the_past(app, monkeypatch):
    monkeypatch.setattr(Config, "DOCUMENT_SUBMIT_LEAD_HOURS", 72)
    monkeypatch.setattr(Config, "DOCUMENT_REVIEW_LEAD_HOURS", 24)
    secretary, chair = _users()
    now = utc_now().replace(microsecond=0)
    # Cuộc họp lỡ giờ: hạn cũ tính lùi 72/24 giờ từ giờ họp đã qua
    meeting = create_meeting(
        {
            "tieu_de": "Họp",
            "thoi_gian_bat_dau": _iso(now - timedelta(minutes=10)),
            "chu_tri_user_id": chair.id,
            "han_nop_tai_lieu": _iso(now - timedelta(hours=72)),
            "han_duyet_tai_lieu": _iso(now - timedelta(hours=24)),
        },
        secretary.id,
    )
    new_start = now + timedelta(hours=3)
    update_meeting(meeting.id, {"thoi_gian_bat_dau": _iso(new_start)}, secretary.id)
    # Dời theo vẫn còn trong quá khứ ⇒ đặt lại theo thời gian còn lại tới giờ họp mới
    assert now < meeting.han_nop_tai_lieu < meeting.han_duyet_tai_lieu < new_start
