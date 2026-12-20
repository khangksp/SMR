from app.models.Notification import Notification
from app.models.enums import LoaiThongBao, TrangThaiBienBan, TrangThaiCuocHop
from tests.helpers import create_user
from app.services.meeting import create_meeting
from app.services.meetingMinutes import (
    chair_review,
    create_draft,
    get_full_minutes,
    submit_for_approval,
    update_draft,
)


def _register(email):
    return create_user(email)


def _make_meeting():
    secretary = _register("thuky_bb@example.com")
    chair = _register("chutri_bb@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp biên bản",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    return meeting, secretary, chair


def test_only_secretary_can_create_draft(app):
    meeting, secretary, chair = _make_meeting()

    try:
        create_draft(meeting.id, chair.id)
        assert False, "Chủ trì không được tạo biên bản"
    except ValueError:
        pass

    minutes = create_draft(meeting.id, secretary.id)
    assert minutes.trang_thai == TrangThaiBienBan.DU_THAO

    try:
        create_draft(meeting.id, secretary.id)
        assert False, "Không được tạo 2 biên bản cho 1 cuộc họp"
    except ValueError:
        pass


def test_full_approval_flow_closes_meeting(app):
    meeting, secretary, chair = _make_meeting()
    create_draft(meeting.id, secretary.id)

    update_draft(
        meeting.id,
        {
            "noi_dung_chinh": "Thông qua kế hoạch quý IV",
            "y_kien_thao_luan": "Không có ý kiến khác",
            "ket_luan_chu_tri": "Thống nhất thông qua",
        },
        None,
        secretary.id,
    )

    minutes = submit_for_approval(meeting.id, secretary.id)
    assert minutes.trang_thai == TrangThaiBienBan.CHO_DUYET

    try:
        chair_review(meeting.id, secretary.id, approved=True)
        assert False, "Chỉ Chủ trì được duyệt biên bản"
    except ValueError:
        pass

    minutes = chair_review(meeting.id, chair.id, approved=True)
    assert minutes.trang_thai == TrangThaiBienBan.DA_DUYET
    assert minutes.approved_by == chair.id

    summary = get_full_minutes(meeting.id, secretary.id)
    assert summary["meeting"]["trang_thai"] == TrangThaiCuocHop.DA_KET_THUC
    assert summary["minutes"]["ket_luan_chu_tri"] == "Thống nhất thông qua"


def test_chair_rejects_minutes_back_to_draft(app):
    meeting, secretary, chair = _make_meeting()
    create_draft(meeting.id, secretary.id)
    submit_for_approval(meeting.id, secretary.id)

    minutes = chair_review(meeting.id, chair.id, approved=False)
    assert minutes.trang_thai == TrangThaiBienBan.DU_THAO


class FakeFile:
    def __init__(self, filename="bien_ban.pdf", content=b"fake content"):
        self.filename = filename
        self._content = content

    def save(self, path):
        with open(path, "wb") as f:
            f.write(self._content)


def test_update_draft_can_attach_file(app):
    meeting, secretary, chair = _make_meeting()
    create_draft(meeting.id, secretary.id)

    minutes = update_draft(meeting.id, {"noi_dung_chinh": "Nội dung"}, FakeFile(), secretary.id)
    assert minutes.file_path is not None
    assert minutes.file_path.endswith("bien_ban.pdf")


def test_approving_minutes_notifies_participants(app):
    meeting, secretary, chair = _make_meeting()
    create_draft(meeting.id, secretary.id)
    submit_for_approval(meeting.id, secretary.id)

    chair_review(meeting.id, chair.id, approved=True)

    notis = Notification.query.filter_by(
        meeting_id=meeting.id, loai=LoaiThongBao.BIEN_BAN_CONG_BO
    ).all()
    notified_user_ids = {n.user_id for n in notis}
    assert notified_user_ids == {secretary.id, chair.id}


def test_get_full_minutes_requires_participant(app):
    meeting, secretary, chair = _make_meeting()
    outsider = _register("outsider_bb@example.com")

    try:
        get_full_minutes(meeting.id, outsider.id)
        assert False, "Người ngoài cuộc họp không được xem biên bản"
    except ValueError:
        pass
