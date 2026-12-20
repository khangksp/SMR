from app.models import db
from app.models.Document.document import Document
from app.models.Opinion import Opinion
from app.services.meetingParticipant import assert_participant


def list_for_meeting(meeting_id, current_user_id):
    assert_participant(meeting_id, current_user_id)
    return Opinion.query.filter_by(meeting_id=meeting_id).order_by(Opinion.created_at).all()


def create_opinion(meeting_id, data, current_user_id):
    assert_participant(meeting_id, current_user_id)

    noi_dung = (data.get("noi_dung") or "").strip()
    if not noi_dung:
        raise ValueError("noi_dung là bắt buộc.")

    document_id = data.get("document_id")
    if document_id is not None:
        document = Document.query.filter_by(id=document_id, meeting_id=meeting_id).first()
        if not document:
            raise ValueError("Tài liệu đính kèm không thuộc cuộc họp này.")

    try:
        opinion = Opinion(
            meeting_id=meeting_id,
            user_id=current_user_id,
            document_id=document_id,
            noi_dung=noi_dung,
        )
        db.session.add(opinion)
        db.session.commit()
        return opinion
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi gửi ý kiến: {str(e)}")
