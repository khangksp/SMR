from app.models.AgendaItem import AgendaItem
from app.models.Document.document import Document
from app.models.MeetingMinutes import MeetingMinutes
from app.models.MeetingParticipant import MeetingParticipant
from app.services.meeting import get_meeting_by_id
from app.services.meetingParticipant import get_participant
from app.services.personalNote import list_my_notes
from app.services.votingSession import get_all_results


def get_meeting_summary(meeting_id, current_user_id):
    """Tra cứu tổng hợp cuộc họp (mục 6.1): chương trình họp, tài liệu, danh sách tham dự, kết
    quả biểu quyết, ghi chú cá nhân (chỉ của chính người xem) và biên bản nếu đã có."""
    if not get_participant(meeting_id, current_user_id):
        raise ValueError("Bạn không thuộc cuộc họp này.")

    meeting = get_meeting_by_id(meeting_id)
    agenda_items = (
        AgendaItem.query.filter_by(meeting_id=meeting_id).order_by(AgendaItem.thu_tu).all()
    )
    documents = Document.query.filter_by(meeting_id=meeting_id).all()
    participants = MeetingParticipant.query.filter_by(meeting_id=meeting_id).all()
    voting_results = get_all_results(meeting_id)
    my_notes = list_my_notes(meeting_id, current_user_id)
    minutes = MeetingMinutes.query.filter_by(meeting_id=meeting_id).first()

    return {
        "meeting": meeting.to_dict(),
        "agenda_items": [a.to_dict() for a in agenda_items],
        "documents": [d.to_dict() for d in documents],
        "participants": [p.to_dict() for p in participants],
        "voting_results": voting_results,
        "my_notes": [n.to_dict() for n in my_notes],
        "minutes": minutes.to_dict() if minutes else None,
    }
