from app.models import db
from app.models.enums import TrangThaiCuocHop
from tests.helpers import create_user
from app.services.meeting import create_meeting, end_meeting, start_meeting


def _register(email):
    return create_user(email)


def _make_scheduled_meeting(secretary_id, chair_id, tieu_de):
    meeting = create_meeting(
        {
            "tieu_de": tieu_de,
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair_id,
        },
        secretary_id,
    )
    # create_meeting() luôn bắt đầu ở DANG_CHUAN_BI_TAI_LIEU — set thẳng DA_LEN_LICH cho test, bỏ
    # qua bước duyệt tài liệu đầy đủ (đã test riêng ở test_document.py).
    meeting.trang_thai = TrangThaiCuocHop.DA_LEN_LICH
    db.session.commit()
    return meeting


def test_chair_can_start_and_end_meeting(app):
    secretary = _register("thuky_lifecycle@example.com")
    chair = _register("chutri_lifecycle@example.com")
    meeting = _make_scheduled_meeting(secretary.id, chair.id, "Họp bắt đầu/kết thúc")

    meeting = start_meeting(meeting.id, chair.id)
    assert meeting.trang_thai == TrangThaiCuocHop.DANG_DIEN_RA

    meeting = end_meeting(meeting.id, chair.id)
    assert meeting.trang_thai == TrangThaiCuocHop.DA_KET_THUC


def test_cannot_start_meeting_not_yet_scheduled(app):
    secretary = _register("thuky_lifecycle2@example.com")
    chair = _register("chutri_lifecycle2@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp chưa lên lịch",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    assert meeting.trang_thai == TrangThaiCuocHop.DANG_CHUAN_BI_TAI_LIEU

    try:
        start_meeting(meeting.id, chair.id)
        assert False, "Chưa DA_LEN_LICH thì chưa bắt đầu được"
    except ValueError:
        pass


def test_cannot_end_meeting_not_in_progress(app):
    secretary = _register("thuky_lifecycle3@example.com")
    chair = _register("chutri_lifecycle3@example.com")
    meeting = _make_scheduled_meeting(secretary.id, chair.id, "Họp chưa bắt đầu")

    try:
        end_meeting(meeting.id, chair.id)
        assert False, "Chưa DANG_DIEN_RA thì chưa kết thúc được"
    except ValueError:
        pass


def test_secretary_can_start_meeting(app):
    secretary = _register("thuky_lifecycle4@example.com")
    chair = _register("chutri_lifecycle4@example.com")
    meeting = _make_scheduled_meeting(secretary.id, chair.id, "Họp Thư ký bắt đầu")

    started = start_meeting(meeting.id, secretary.id)
    assert started.trang_thai == "DANG_DIEN_RA"
    assert started.bat_dau_thuc_te is not None
