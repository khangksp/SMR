from tests.helpers import create_user
from app.services.meeting import create_meeting
from app.services.meetingLookup import get_meeting_summary
from app.services.personalNote import create_note


def _register(email):
    return create_user(email)


def test_summary_aggregates_and_scopes_notes_to_owner(app):
    secretary = _register("thuky_tc@example.com")
    chair = _register("chutri_tc@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp tra cứu",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )

    create_note(meeting.id, {"noi_dung": "Ghi chú của thư ký"}, secretary.id)
    create_note(meeting.id, {"noi_dung": "Ghi chú của chủ trì"}, chair.id)

    summary = get_meeting_summary(meeting.id, secretary.id)
    assert summary["meeting"]["id"] == meeting.id
    assert len(summary["participants"]) == 2
    assert summary["voting_results"] == []
    assert summary["minutes"] is None
    assert len(summary["my_notes"]) == 1
    assert summary["my_notes"][0]["noi_dung"] == "Ghi chú của thư ký"


def test_summary_requires_participant(app):
    secretary = _register("thuky_tc2@example.com")
    chair = _register("chutri_tc2@example.com")
    outsider = _register("outsider_tc@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp tra cứu 2",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )

    try:
        get_meeting_summary(meeting.id, outsider.id)
        assert False, "Người ngoài không được tra cứu cuộc họp"
    except ValueError:
        pass
