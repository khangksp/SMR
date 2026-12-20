from app.models.enums import VaiTro
from tests.helpers import create_user
from app.services.agendaItem import add_item, update_item
from app.services.meeting import create_meeting
from app.services.meetingParticipant import add_participant


class FakeFile:
    def __init__(self, filename="tai_lieu.pdf", content=b"fake content"):
        self.filename = filename
        self._content = content

    def save(self, path):
        with open(path, "wb") as f:
            f.write(self._content)


def _register(email):
    return create_user(email)


def _make_meeting():
    secretary = _register("thuky_ct@example.com")
    chair = _register("chutri_ct@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp chương trình",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    return meeting, secretary, chair


def test_add_item_with_presenter_and_file(app):
    meeting, secretary, chair = _make_meeting()

    item = add_item(
        meeting.id,
        {"tieu_de": "Báo cáo quý", "nguoi_trinh_bay_user_id": str(chair.id)},
        FakeFile(),
        secretary.id,
    )
    assert item.nguoi_trinh_bay_user_id == chair.id
    assert item.file_path is not None
    assert item.file_path.endswith("tai_lieu.pdf")


def test_add_item_presenter_must_be_participant(app):
    meeting, secretary, chair = _make_meeting()
    outsider = _register("outsider_ct@example.com")

    try:
        add_item(
            meeting.id,
            {"tieu_de": "Báo cáo quý", "nguoi_trinh_bay_user_id": str(outsider.id)},
            None,
            secretary.id,
        )
        assert False, "Người trình bày phải là người tham dự cuộc họp"
    except ValueError:
        pass


def test_update_item_can_change_presenter_and_replace_file(app):
    meeting, secretary, chair = _make_meeting()
    member = _register("member_ct@example.com")
    add_participant(meeting.id, {"user_id": member.id, "role": VaiTro.THANH_VIEN}, secretary.id)

    item = add_item(meeting.id, {"tieu_de": "Báo cáo quý"}, None, secretary.id)
    assert item.nguoi_trinh_bay_user_id is None

    updated = update_item(
        meeting.id,
        item.id,
        {"nguoi_trinh_bay_user_id": str(member.id)},
        FakeFile(filename="slide.pptx"),
        secretary.id,
    )
    assert updated.nguoi_trinh_bay_user_id == member.id
    assert updated.file_path.endswith("slide.pptx")


def test_update_item_presenter_must_be_participant(app):
    meeting, secretary, chair = _make_meeting()
    outsider = _register("outsider_ct2@example.com")

    item = add_item(meeting.id, {"tieu_de": "Báo cáo quý"}, None, secretary.id)

    try:
        update_item(
            meeting.id, item.id, {"nguoi_trinh_bay_user_id": str(outsider.id)}, None, secretary.id
        )
        assert False, "Người trình bày phải là người tham dự cuộc họp"
    except ValueError:
        pass
