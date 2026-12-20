from datetime import timedelta

import pytest

from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.enums import TrangThaiCuocHop, TrangThaiTaiLieu
from app.services.document import (
    chair_review,
    submit_for_chair_review,
    upload_document,
)
from app.services.documentDeadline import (
    default_deadlines,
    extend_deadlines,
    get_deadline_info,
    utc_now,
)
from app.services.meeting import create_meeting, start_meeting, update_meeting
from config import Config
from tests.helpers import create_user


class FakeFile:
    filename = "to_trinh.pdf"

    def save(self, path):
        with open(path, "wb") as f:
            f.write(b"x")


def _iso(dt):
    return dt.isoformat() + "Z"


def _setup(han_nop_in_h=24, han_duyet_in_h=48, start_in_h=72, tag=""):
    secretary = create_user(f"thuky{tag}@example.com")
    chair = create_user(f"chutri{tag}@example.com")
    now = utc_now()
    meeting = create_meeting(
        {
            "tieu_de": "Họp có hạn tài liệu",
            "thoi_gian_bat_dau": _iso(now + timedelta(hours=start_in_h)),
            "chu_tri_user_id": chair.id,
            "han_nop_tai_lieu": _iso(now + timedelta(hours=han_nop_in_h)),
            "han_duyet_tai_lieu": _iso(now + timedelta(hours=han_duyet_in_h)),
        },
        secretary.id,
    )
    return meeting, secretary, chair


def test_default_deadlines_follow_config(app, monkeypatch):
    monkeypatch.setattr(Config, "DOCUMENT_SUBMIT_LEAD_HOURS", 72)
    monkeypatch.setattr(Config, "DOCUMENT_REVIEW_LEAD_HOURS", 24)
    now = utc_now()
    start = now + timedelta(days=10)

    han_nop, han_duyet = default_deadlines(start, now)
    assert han_nop == start - timedelta(hours=72)
    assert han_duyet == start - timedelta(hours=24)


def test_urgent_meeting_splits_remaining_time(app, monkeypatch):
    monkeypatch.setattr(Config, "DOCUMENT_SUBMIT_LEAD_HOURS", 72)
    monkeypatch.setattr(Config, "DOCUMENT_REVIEW_LEAD_HOURS", 24)
    now = utc_now()
    start = now + timedelta(hours=8)  # họp gấp: hạn chuẩn đã trôi qua

    han_nop, han_duyet = default_deadlines(start, now)
    assert han_nop == now + timedelta(hours=4)
    assert han_duyet == now + timedelta(hours=6)


def test_meeting_created_after_its_start_gets_no_deadlines(app, monkeypatch):
    # Lỗi gặp thật 19/10: lập lúc 8:16 cho cuộc họp 8:15 ⇒ hạn 72h/24h nằm sẵn trong quá khứ.
    monkeypatch.setattr(Config, "DOCUMENT_SUBMIT_LEAD_HOURS", 72)
    monkeypatch.setattr(Config, "DOCUMENT_REVIEW_LEAD_HOURS", 24)
    now = utc_now()
    assert default_deadlines(now - timedelta(minutes=1), now) == (None, None)
    assert default_deadlines(now, now) == (None, None)


def test_create_meeting_applies_default_deadlines(app, monkeypatch):
    monkeypatch.setattr(Config, "DOCUMENT_SUBMIT_LEAD_HOURS", 72)
    monkeypatch.setattr(Config, "DOCUMENT_REVIEW_LEAD_HOURS", 24)
    secretary = create_user("thuky@example.com")
    chair = create_user("chutri@example.com")
    start = utc_now().replace(microsecond=0) + timedelta(days=7)

    meeting = create_meeting(
        {"tieu_de": "Họp", "thoi_gian_bat_dau": _iso(start), "chu_tri_user_id": chair.id},
        secretary.id,
    )
    assert meeting.han_nop_tai_lieu == start - timedelta(hours=72)
    assert meeting.han_duyet_tai_lieu == start - timedelta(hours=24)
    assert meeting.to_dict()["han_nop_tai_lieu"].endswith("+00:00")


def test_deadlines_must_be_ordered(app):
    with pytest.raises(ValueError):
        _setup(han_nop_in_h=50, han_duyet_in_h=48, tag="1")
    with pytest.raises(ValueError):
        _setup(han_nop_in_h=10, han_duyet_in_h=80, start_in_h=72, tag="2")


def test_upload_blocked_after_submit_deadline(app):
    meeting, secretary, _ = _setup()
    upload_document(meeting.id, {"tieu_de": "Trước hạn"}, FakeFile(), secretary.id)

    meeting.han_nop_tai_lieu = utc_now() - timedelta(minutes=1)
    db.session.commit()
    with pytest.raises(AppError) as err:
        upload_document(meeting.id, {"tieu_de": "Sau hạn"}, FakeFile(), secretary.id)
    assert err.value.code == ErrorCode.DOCUMENT_DEADLINE_PASSED


def test_review_still_open_between_deadlines_then_blocked(app):
    meeting, secretary, chair = _setup()
    doc = upload_document(meeting.id, {"tieu_de": "Tờ trình"}, FakeFile(), secretary.id)

    # Qua hạn nộp nhưng chưa tới hạn duyệt: vẫn gửi duyệt / duyệt được
    meeting.han_nop_tai_lieu = utc_now() - timedelta(minutes=1)
    db.session.commit()
    submit_for_chair_review(meeting.id, doc.id, secretary.id)

    # Qua hạn duyệt: mọi bước duyệt bị chặn
    meeting.han_duyet_tai_lieu = utc_now() - timedelta(minutes=1)
    meeting.han_nop_tai_lieu = meeting.han_duyet_tai_lieu - timedelta(hours=1)
    db.session.commit()
    with pytest.raises(AppError) as err:
        chair_review(meeting.id, doc.id, chair.id, approved=True, skip_consultation=True)
    assert err.value.code == ErrorCode.DOCUMENT_DEADLINE_PASSED


def test_meeting_cannot_start_until_documents_finalized(app):
    meeting, secretary, chair = _setup()
    upload_document(meeting.id, {"tieu_de": "Tờ trình"}, FakeFile(), secretary.id)

    with pytest.raises(AppError) as err:
        start_meeting(meeting.id, chair.id)
    assert err.value.code == ErrorCode.INVALID_STATE


def test_chair_extends_with_reason_and_history(app):
    meeting, secretary, chair = _setup()
    doc = upload_document(meeting.id, {"tieu_de": "Tờ trình"}, FakeFile(), secretary.id)
    submit_for_chair_review(meeting.id, doc.id, secretary.id)
    meeting.han_nop_tai_lieu = utc_now() - timedelta(hours=2)
    meeting.han_duyet_tai_lieu = utc_now() - timedelta(hours=1)
    db.session.commit()

    new_nop = utc_now() + timedelta(hours=1)
    new_duyet = utc_now() + timedelta(hours=5)
    payload = {"han_nop_tai_lieu": _iso(new_nop), "han_duyet_tai_lieu": _iso(new_duyet)}

    # Thiếu lý do
    with pytest.raises(ValueError):
        extend_deadlines(meeting.id, {**payload, "ly_do": "  "}, chair.id)
    # Thư ký không được gia hạn
    with pytest.raises(AppError) as err:
        extend_deadlines(meeting.id, {**payload, "ly_do": "Thiếu số liệu"}, secretary.id)
    assert err.value.code == ErrorCode.ROLE_NOT_ALLOWED

    extend_deadlines(meeting.id, {**payload, "ly_do": "Chờ số liệu phòng Tài chính"}, chair.id)
    # Gia hạn xong thì duyệt tiếp được, chốt hết tài liệu ⇒ thư mời gửi đi, cuộc họp lên lịch
    chair_review(meeting.id, doc.id, chair.id, approved=True, skip_consultation=True)
    assert doc.trang_thai == TrangThaiTaiLieu.DA_CHOT
    assert meeting.trang_thai == TrangThaiCuocHop.DA_LEN_LICH

    _, history = get_deadline_info(meeting.id, secretary.id)
    assert len(history) == 1
    assert history[0].ly_do == "Chờ số liệu phòng Tài chính"
    assert history[0].to_dict()["nguoi_gia_han"] == chair.ho_va_ten


def test_chair_removes_deadlines_for_urgent_meeting(app):
    meeting, secretary, chair = _setup()
    meeting.han_nop_tai_lieu = utc_now() - timedelta(hours=2)
    meeting.han_duyet_tai_lieu = utc_now() - timedelta(hours=1)
    db.session.commit()

    with pytest.raises(ValueError):
        extend_deadlines(meeting.id, {"bo_han": True, "ly_do": ""}, chair.id)
    extend_deadlines(meeting.id, {"bo_han": True, "ly_do": "Họp đột xuất"}, chair.id)
    assert meeting.han_nop_tai_lieu is None and meeting.han_duyet_tai_lieu is None
    # Bỏ hạn rồi thì Thư ký tải tài liệu lên lại được
    upload_document(meeting.id, {"tieu_de": "Bổ sung"}, FakeFile(), secretary.id)

    _, history = get_deadline_info(meeting.id, chair.id)
    assert history[0].han_nop_moi is None and history[0].ly_do == "Họp đột xuất"
    # Đã không giới hạn thì không "bỏ hạn" thêm lần nữa
    with pytest.raises(ValueError):
        extend_deadlines(meeting.id, {"bo_han": True, "ly_do": "Lần hai"}, chair.id)


def test_extend_rejects_deadline_in_the_past(app):
    meeting, _, chair = _setup()
    with pytest.raises(ValueError):
        extend_deadlines(
            meeting.id,
            {
                "han_nop_tai_lieu": _iso(utc_now() - timedelta(hours=3)),
                "han_duyet_tai_lieu": _iso(utc_now() - timedelta(hours=1)),
                "ly_do": "Thử",
            },
            chair.id,
        )


def test_rescheduling_shifts_deadlines(app):
    meeting, secretary, _ = _setup()
    old_nop, old_duyet, old_start = meeting.han_nop_tai_lieu, meeting.han_duyet_tai_lieu, meeting.thoi_gian_bat_dau

    update_meeting(meeting.id, {"thoi_gian_bat_dau": _iso(old_start + timedelta(days=2))}, secretary.id)
    assert meeting.han_nop_tai_lieu == old_nop + timedelta(days=2)
    assert meeting.han_duyet_tai_lieu == old_duyet + timedelta(days=2)
