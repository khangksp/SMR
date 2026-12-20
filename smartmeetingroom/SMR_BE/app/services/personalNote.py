from app.models import db
from app.models.Document.document import Document
from app.models.PersonalNote import PersonalNote
from app.services.meetingParticipant import get_participant
from app.helpers.errors import AppError, ErrorCode


def list_my_notes(meeting_id, current_user_id, document_id=None):
    if not get_participant(meeting_id, current_user_id):
        raise AppError(ErrorCode.NOT_MEETING_PARTICIPANT, "Bạn không thuộc cuộc họp này.")
    query = PersonalNote.query.filter_by(meeting_id=meeting_id, user_id=current_user_id)
    if document_id is not None:
        query = query.filter_by(document_id=document_id)
    return query.order_by(PersonalNote.created_at).all()


def _parse_pin_position(document_id, data):
    """Ghim ghi chú lên tài liệu (giống note trên Word) theo 3 mức, mức nào cũng cần document_id:
    - chỉ page_number: ghi chú theo trang, không toạ độ (mobile nhập số trang tay, không kéo-ghim
      trên PDF được như web) — viewer web chỉ cuộn tới trang, không vẽ marker;
    - page_number + pos_x/pos_y: ghim 1 điểm (pos_x/pos_y là góc trên-trái, tỉ lệ 0..1);
    - thêm width/height: tô vàng 1 vùng chữ nhật rồi ghi chú.
    pos_x/pos_y phải đi cùng nhau và cần page_number; width/height cũng đi cùng nhau và cần pos.
    Trả về (page_number, pos_x, pos_y, width, height), đều None nếu là ghi chú chung không neo vị trí."""
    page_number = data.get("page_number")
    pos_x = data.get("pos_x")
    pos_y = data.get("pos_y")
    width = data.get("width")
    height = data.get("height")

    if page_number is None and pos_x is None and pos_y is None:
        return None, None, None, None, None

    if page_number is None:
        raise ValueError("pos_x, pos_y phải đi kèm page_number.")
    if (pos_x is None) != (pos_y is None):
        raise ValueError("pos_x, pos_y phải được cung cấp cùng nhau.")
    if not document_id:
        raise ValueError("Ghi chú ghim vị trí phải gắn với document_id.")

    try:
        page_number = int(page_number)
        pos_x = None if pos_x is None else float(pos_x)
        pos_y = None if pos_y is None else float(pos_y)
        width = None if width is None else float(width)
        height = None if height is None else float(height)
    except (TypeError, ValueError):
        raise ValueError("page_number, pos_x, pos_y, width, height không hợp lệ.")

    if page_number < 1:
        raise ValueError("page_number phải >= 1.")
    if pos_x is None:
        if width is not None or height is not None:
            raise ValueError("width, height phải đi kèm pos_x, pos_y.")
        return page_number, None, None, None, None
    if not (0 <= pos_x <= 1) or not (0 <= pos_y <= 1):
        raise ValueError("pos_x, pos_y phải trong khoảng 0..1.")
    if (width is None) != (height is None):
        raise ValueError("width, height phải được cung cấp cùng nhau.")
    if width is not None and (not (0 < width <= 1) or not (0 < height <= 1)):
        raise ValueError("width, height phải trong khoảng (0, 1].")

    return page_number, pos_x, pos_y, width, height


def create_note(meeting_id, data, current_user_id):
    if not get_participant(meeting_id, current_user_id):
        raise ValueError("Bạn không thuộc cuộc họp này.")

    noi_dung = data.get("noi_dung")
    if not noi_dung:
        raise ValueError("noi_dung là bắt buộc.")

    document_id = data.get("document_id")
    if document_id not in (None, ""):
        # Ghi chú chỉ được gắn vào tài liệu CỦA CHÍNH cuộc họp này (trước đây nhận id tài liệu bất kỳ).
        try:
            document_id = int(document_id)
        except (TypeError, ValueError):
            raise ValueError("document_id không hợp lệ.")
        doc = db.session.get(Document, document_id)
        if not doc or doc.meeting_id != meeting_id:
            raise ValueError("Tài liệu không thuộc cuộc họp này.")
    else:
        document_id = None
    page_number, pos_x, pos_y, width, height = _parse_pin_position(document_id, data)

    try:
        note = PersonalNote(
            meeting_id=meeting_id,
            document_id=document_id,
            user_id=current_user_id,
            noi_dung=noi_dung,
            page_number=page_number,
            pos_x=pos_x,
            pos_y=pos_y,
            width=width,
            height=height,
        )
        db.session.add(note)
        db.session.commit()
        return note
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi tạo ghi chú: {str(e)}")


def _get_owned_note(note_id, current_user_id):
    """Chỉ người tạo ghi chú mới được xem/sửa/xoá — không có ngoại lệ cho Chủ trì/Thư ký."""
    note = PersonalNote.query.filter_by(id=note_id, user_id=current_user_id).first()
    if not note:
        raise AppError(ErrorCode.NOT_FOUND, "Không tìm thấy ghi chú hoặc bạn không có quyền truy cập.")
    return note


def update_note(note_id, data, current_user_id):
    note = _get_owned_note(note_id, current_user_id)

    try:
        if "noi_dung" in data:
            note.noi_dung = data["noi_dung"]
        db.session.commit()
        return note
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi cập nhật ghi chú: {str(e)}")


def delete_note(note_id, current_user_id):
    note = _get_owned_note(note_id, current_user_id)

    try:
        db.session.delete(note)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi xoá ghi chú: {str(e)}")
