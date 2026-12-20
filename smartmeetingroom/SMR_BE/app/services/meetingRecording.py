from sqlalchemy.exc import IntegrityError

from app.helpers.FileStorageHelper import remove_file, save_file
from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.MeetingRecording import MeetingRecording
from app.models.SpeakingRequest import SpeakingRequest
from app.services.meeting import get_meeting_by_id
from app.services.meetingParticipant import assert_participant


def list_recordings(meeting_id):
    return MeetingRecording.query.filter_by(meeting_id=meeting_id).all()


def list_recordings_for_user(meeting_id, current_user_id):
    assert_participant(meeting_id, current_user_id)
    return list_recordings(meeting_id)


def get_recording_for_user(meeting_id, recording_id, current_user_id):
    assert_participant(meeting_id, current_user_id)
    recording = MeetingRecording.query.filter_by(id=recording_id, meeting_id=meeting_id).first()
    if not recording:
        raise ValueError("Không tìm thấy bản ghi âm.")
    return recording


def _validate_speaking_request(meeting_id, raw_id, current_user_id):
    """Kiểm tra lượt phát biểu có thật, thuộc đúng cuộc họp và đúng là CỦA NGƯỜI ĐANG TẢI.

    Không cho gắn bừa vào lượt của người khác — nếu không, một người có thể nhét đoạn ghi âm bất kỳ
    vào lượt phát biểu của người khác rồi biên bản AI ghi nhầm tên người nói.
    """
    if raw_id in (None, ""):
        return None
    try:
        request_id = int(raw_id)
    except (TypeError, ValueError):
        raise ValueError("speaking_request_id phải là số nguyên.")

    request_ = SpeakingRequest.query.filter_by(id=request_id, meeting_id=meeting_id).first()
    if not request_:
        raise ValueError("Không tìm thấy lượt phát biểu.")
    if request_.user_id != current_user_id:
        raise AppError(
            ErrorCode.ROLE_NOT_ALLOWED, "Chỉ được gắn bản ghi vào lượt phát biểu của chính mình."
        )
    return request_id


def list_recordings_of_request(meeting_id, request_id, current_user_id):
    """Các đoạn ghi âm của MỘT lượt phát biểu — dùng để xem lại từng lượt trong lịch sử."""
    assert_participant(meeting_id, current_user_id)
    return (
        MeetingRecording.query.filter_by(meeting_id=meeting_id, speaking_request_id=request_id)
        .order_by(MeetingRecording.created_at.asc())
        .all()
    )


def upload_recording(meeting_id, data, file_storage, current_user_id):
    """Mọi người tham dự đều được tải bản ghi của CHÍNH MÌNH (bản ghi được gửi sang AI Meeting như 1
    lượt nói của người tải — xem services/aiMeeting.py). Trước đây chỉ Thư ký/Chủ trì được tải, khiến
    toàn bộ nội dung bị gán tên thư ký khi chuyển thành văn bản.

    `speaking_request_id` (tuỳ chọn): gắn đoạn ghi âm vào ĐÚNG LƯỢT PHÁT BIỂU. App tự ghi khi Chủ
    trì cho phát biểu rồi gửi kèm id lượt đó, nhờ vậy biên bản biết câu nào thuộc lượt nào.
    """
    get_meeting_by_id(meeting_id)
    assert_participant(meeting_id, current_user_id)

    speaking_request_id = _validate_speaking_request(meeting_id, data.get("speaking_request_id"), current_user_id)

    # Mỗi lượt phát biểu chỉ giữ MỘT bản ghi. Một người mở cùng lúc app + web (hay web trên 2 máy)
    # thì máy nào cũng tự ghi lượt đó rồi tải lên — giữ bản tới trước, bỏ bản sau (không lưu file,
    # không gửi AI lần nữa), nếu không biên bản AI chép lời người đó 2 lần.
    if speaking_request_id:
        existing = MeetingRecording.query.filter_by(
            meeting_id=meeting_id, speaking_request_id=speaking_request_id
        ).first()
        if existing:
            existing.reused_existing = True  # thuộc tính tạm, route đọc để khỏi gửi STT lần 2
            return existing

    file_path = save_file(meeting_id, file_storage, subfolder="recordings")

    raw_thoi_luong = data.get("thoi_luong_giay")
    try:
        thoi_luong_giay = int(raw_thoi_luong) if raw_thoi_luong not in (None, "") else None
    except (TypeError, ValueError):
        raise ValueError("thoi_luong_giay phải là số nguyên.")

    try:
        recording = MeetingRecording(
            meeting_id=meeting_id,
            file_path=file_path,
            thoi_luong_giay=thoi_luong_giay,
            uploaded_by=current_user_id,
            speaking_request_id=speaking_request_id,
        )
        db.session.add(recording)
        db.session.commit()
        return recording
    except IntegrityError:
        # Hai máy tải cùng lượt cùng lúc: cả hai qua được bước kiểm tra ở trên, ràng buộc duy nhất ở
        # DB chặn bản sau — trả lại bản đã lưu.
        db.session.rollback()
        existing = (
            MeetingRecording.query.filter_by(meeting_id=meeting_id, speaking_request_id=speaking_request_id).first()
            if speaking_request_id
            else None
        )
        if not existing:
            raise
        remove_file(file_path)  # file của bản thừa vừa lưu
        existing.reused_existing = True
        return existing
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi lưu file ghi âm: {str(e)}")
