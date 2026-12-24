"""Tích hợp AI Meeting (STT) + Chatbot/BCTM cho 1 cuộc họp — xem helpers/AIMeetingClient.py.

Luồng: mỗi bản ghi âm (app ghi trực tiếp / tải lên) → gửi nền sang STT như 1 lượt nói của người
ghi → transcript lưu vào MeetingRecording. Thư ký bấm "Tạo dự thảo từ AI" → lấy transcript + biên
bản .docx từ STT đổ vào dự thảo biên bản (duyệt như bình thường). Tab nhiệm vụ đọc RACI do BCTM
chốt qua chatbot. SMR không tự trích xuất RACI/giao việc — việc đó thuộc BCTM."""

import io
import os
from datetime import datetime, timezone

from flask import current_app
from werkzeug.datastructures import FileStorage

from app.extensions import socketio
from app.helpers import AIMeetingClient as ai
from app.helpers.AIMeetingClient import AIMeetingError
from app.helpers.FileStorageHelper import display_filename, get_absolute_path, save_file
from app.helpers.SocketRoomHelper import meeting_room_name
from app.helpers.errors import AppError, ErrorCode
from app.helpers.logger import setup_logger
from app.models import db
from app.models.MeetingMinutes import MeetingMinutes
from app.models.MeetingRecording import MeetingRecording
from app.models.enums import TrangThaiBienBan, TrangThaiCuocHop, TrangThaiSTT, VaiTro
from app.services.meeting import get_meeting_by_id
from app.services.meetingParticipant import assert_participant, assert_role
from app.services.minutesEditor import event_info

# Tab "AI Meeting" (trạng thái tích hợp, transcript cả phiên, nhiệm vụ BCTM) chỉ dành cho người điều hành.
AI_TAB_ROLES = [VaiTro.CHU_TRI, VaiTro.THU_KY]

NO_SPEECH_ERROR = "Không nghe ra lời nói trong bản ghi. Hãy mở nghe lại: có tiếng thì gửi lại, không có thì ghi tay phần này."

logger = setup_logger()

_MIME_BY_EXT = {
    "m4a": "audio/mp4", "mp4": "audio/mp4", "mp3": "audio/mpeg", "wav": "audio/wav", "aac": "audio/aac",
    "ogg": "audio/ogg", "webm": "audio/webm", "opus": "audio/opus", "3gp": "audio/3gpp", "amr": "audio/amr",
}


def _emit_recording_updated(recording):
    socketio.emit(
        "recording_updated",
        {"meeting_id": recording.meeting_id, "recording_id": recording.id, "stt_status": recording.stt_status},
        room=meeting_room_name(recording.meeting_id),
    )


def _transcribe_sync(app, recording_id):
    with app.app_context():
        recording = db.session.get(MeetingRecording, recording_id)
        if not recording:
            return
        meeting = get_meeting_by_id(recording.meeting_id)
        recording.stt_status = TrangThaiSTT.DANG_XU_LY
        recording.stt_error = None
        db.session.commit()
        _emit_recording_updated(recording)

        speaker = recording.uploader.ho_va_ten if recording.uploader else "Không rõ"
        chuc_danh = recording.uploader.don_vi.ten_don_vi if recording.uploader and recording.uploader.don_vi else None
        filename = display_filename(recording.file_path)
        ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
        try:
            result = ai.send_utterance(
                meeting.effective_ai_meeting_id,
                get_absolute_path(recording.file_path),
                filename,
                speaker,
                chuc_danh=chuc_danh,
                mime=_MIME_BY_EXT.get(ext, "application/octet-stream"),
                event=event_info(meeting),
            )
            recording.stt_record_id = result.get("record_id")
            if (result["text"] or "").strip():
                recording.transcript = result["text"]
                recording.stt_status = TrangThaiSTT.HOAN_THANH
            else:
                # Báo lỗi thay vì "xong" với chữ trống, để Thư ký biết mà ghi tay phần này.
                recording.stt_status = TrangThaiSTT.LOI
                recording.stt_error = NO_SPEECH_ERROR
        except AIMeetingError as e:
            recording.stt_status = TrangThaiSTT.LOI
            recording.stt_error = str(e)
            logger.warning(f"STT thất bại cho bản ghi {recording_id}: {e}")
        except Exception as e:  # không để background task chết im lặng
            recording.stt_status = TrangThaiSTT.LOI
            recording.stt_error = f"Lỗi không xác định: {e}"
            logger.error(f"STT lỗi bất ngờ cho bản ghi {recording_id}: {e}")
        recording.stt_updated_at = datetime.now(timezone.utc)
        db.session.commit()
        _emit_recording_updated(recording)
        prepare_minutes(meeting)


def prepare_minutes(meeting):
    """Họp đã kết thúc và mọi bản ghi đã thành chữ: nhờ AI Meeting soạn sẵn ở nền, Thư ký bấm tạo biên bản là có ngay."""
    states = {r.stt_status for r in MeetingRecording.query.filter_by(meeting_id=meeting.id)}
    if (
        meeting.trang_thai == TrangThaiCuocHop.DA_KET_THUC
        and TrangThaiSTT.HOAN_THANH in states
        and not states & {TrangThaiSTT.CHO_XU_LY, TrangThaiSTT.DANG_XU_LY}
    ):
        socketio.start_background_task(_prepare_sync, meeting.effective_ai_meeting_id, event_info(meeting))


def _prepare_sync(ai_meeting_id, event):
    try:
        ai.export_transcript(ai_meeting_id, fmt="docx", event=event)
    except AIMeetingError as e:  # chỉ là làm trước cho nhanh, Thư ký bấm thì vẫn soạn lại từ đầu
        logger.warning(f"Chưa soạn sẵn được biên bản {ai_meeting_id}: {e}")


def queue_transcription(recording):
    """Đưa bản ghi vào hàng gửi STT (chạy nền, không chặn request upload). Gọi SAU KHI đã commit
    recording. Tích hợp tắt → đánh dấu TAT rồi thôi."""
    if not ai.is_enabled():
        recording.stt_status = TrangThaiSTT.TAT
        db.session.commit()
        return recording
    recording.stt_status = TrangThaiSTT.CHO_XU_LY
    recording.stt_error = None
    db.session.commit()
    app = current_app._get_current_object()
    socketio.start_background_task(_transcribe_sync, app, recording.id)
    return recording


def retranscribe(meeting_id, recording_id, current_user_id):
    """Người tải bản ghi hoặc Thư ký/Chủ trì gửi lại 1 bản ghi (sau khi lỗi mạng/STT, hoặc muốn làm mới)."""
    assert_participant(meeting_id, current_user_id)
    recording = MeetingRecording.query.filter_by(id=recording_id, meeting_id=meeting_id).first()
    if not recording:
        raise ValueError("Không tìm thấy bản ghi âm.")
    if recording.uploaded_by != current_user_id:
        assert_role(meeting_id, current_user_id, [VaiTro.THU_KY, VaiTro.CHU_TRI])
    if not ai.is_enabled():
        raise AppError(ErrorCode.INVALID_STATE, "Tích hợp AI Meeting đang tắt.")
    if recording.stt_status in (TrangThaiSTT.CHO_XU_LY, TrangThaiSTT.DANG_XU_LY):
        raise AppError(ErrorCode.INVALID_STATE, "Bản ghi này đang được xử lý.")
    return queue_transcription(recording)


def get_ai_status(meeting_id, current_user_id):
    """Tình trạng tích hợp cho tab AI Meeting: mã sự kiện, số bản ghi theo trạng thái STT, và (nếu
    tới được STT) số lượt nói/người nói STT đang giữ cho cuộc họp này."""
    assert_role(meeting_id, current_user_id, AI_TAB_ROLES)
    meeting = get_meeting_by_id(meeting_id)
    recordings = MeetingRecording.query.filter_by(meeting_id=meeting_id).all()
    counts = {}
    for r in recordings:
        counts[r.stt_status or "CHUA_GUI"] = counts.get(r.stt_status or "CHUA_GUI", 0) + 1
    status = {
        "enabled": ai.is_enabled(),
        "ai_meeting_id": meeting.effective_ai_meeting_id,
        "ai_meeting_id_custom": meeting.ai_meeting_id,
        "recording_counts": counts,
        "stt_meeting": None,
        "stt_error": None,
    }
    if ai.is_enabled():
        try:
            status["stt_meeting"] = ai.get_meeting_summary(meeting.effective_ai_meeting_id)
        except AIMeetingError as e:
            status["stt_error"] = str(e)
    return status


def get_transcript(meeting_id, current_user_id):
    assert_role(meeting_id, current_user_id, AI_TAB_ROLES)
    meeting = get_meeting_by_id(meeting_id)
    return ai.export_transcript(meeting.effective_ai_meeting_id, fmt="txt", event=event_info(meeting))


def create_ai_minutes_draft(meeting_id, current_user_id):
    """Thư ký: lấy transcript + biên bản .docx do AI Meeting sinh, đổ vào DỰ THẢO biên bản (tạo mới
    nếu chưa có). Chỉ khi biên bản chưa gửi duyệt. Người vẫn sửa lại trước khi gửi Chủ trì."""
    assert_role(meeting_id, current_user_id, [VaiTro.THU_KY])
    meeting = get_meeting_by_id(meeting_id)
    minutes = MeetingMinutes.query.filter_by(meeting_id=meeting_id).first()
    if minutes and minutes.trang_thai != TrangThaiBienBan.DU_THAO:
        raise AppError(ErrorCode.INVALID_STATE, "Biên bản đã gửi duyệt/công bố, không thể ghi đè bằng bản AI.")

    ai_id = meeting.effective_ai_meeting_id
    event = event_info(meeting)
    transcript = ai.export_transcript(ai_id, fmt="txt", event=event)
    docx_bytes = None
    docx_error = None
    try:
        docx_bytes = ai.export_transcript(ai_id, fmt="docx", event=event)
    except AIMeetingError as e:  # transcript có rồi thì vẫn đổ vào dự thảo, chỉ thiếu file .docx
        docx_error = str(e)
        logger.warning(f"Không lấy được biên bản .docx từ AI Meeting cho cuộc họp {meeting_id}: {e}")

    try:
        if not minutes:
            minutes = MeetingMinutes(meeting_id=meeting_id, created_by=current_user_id)
            db.session.add(minutes)
        minutes.noi_dung_chinh = transcript
        if docx_bytes:
            storage = FileStorage(
                stream=io.BytesIO(docx_bytes),
                filename=f"Bien_ban_AI_{ai_id}.docx",
                content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
            minutes.file_path = save_file(meeting_id, storage, subfolder="minutes")
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi lưu dự thảo biên bản AI: {e}")
    return minutes, docx_error


def _person(role_obj):
    if not isinstance(role_obj, dict):
        return None
    name = (role_obj.get("ho_va_ten") or "").strip()
    if not name:
        return None
    return {"ho_va_ten": name, "chuc_vu": role_obj.get("chuc_vu") or "", "ma_tai_khoan": role_obj.get("ma_tai_khoan") or ""}


def get_bctm_tasks(meeting_id, current_user_id):
    """Nhiệm vụ do BCTM chốt (RACI) + các đoạn biên bản đã được gán người, đọc từ chatbot."""
    assert_role(meeting_id, current_user_id, AI_TAB_ROLES)
    meeting = get_meeting_by_id(meeting_id)
    data = ai.get_bctm_minutes(meeting.effective_ai_meeting_id)

    tasks = []
    for t in data.get("raci_data") or []:
        if not isinstance(t, dict):
            continue
        tasks.append(
            {
                "id": t.get("id"),
                "cong_viec": t.get("cong_viec") or "",
                "trich_dan": t.get("trich_dan") or "",
                "thoi_han": t.get("thoi_han"),
                "da_giao": bool(t.get("da_giao")),
                "R": _person(t.get("R")),
                "A": _person(t.get("A")),
                "C": _person(t.get("C")),
                "I": _person(t.get("I")),
            }
        )
    assigned_blocks = [
        {
            "id": b.get("id"),
            "section": b.get("section"),
            "text": b.get("text"),
            "cong_viec": b.get("cong_viec"),
            "thoi_han": b.get("thoi_han"),
            "assignees": b.get("assignees") or [],
            "da_xac_nhan": bool(b.get("da_xac_nhan")),
            "trong_ket_luan": bool(b.get("trong_ket_luan")),
        }
        for b in data.get("blocks") or []
        if isinstance(b, dict) and (b.get("assignees") or b.get("trong_ket_luan"))
    ]
    return {
        "ai_meeting_id": meeting.effective_ai_meeting_id,
        "bctm_minutes_id": data.get("id"),
        "file_name": data.get("file_name"),
        "presiding_member": data.get("presiding_member"),
        "meeting_date": data.get("meeting_date"),
        "source": data.get("source"),
        "da_chot_raci": bool(data.get("da_chot_raci")),
        "raci_result_id": data.get("raci_result_id"),
        "participant_count": data.get("participant_count"),
        "block_count": data.get("block_count"),
        "tasks": tasks,
        "assigned_blocks": assigned_blocks,
        "bctm_updated_at": data.get("updated_at") or data.get("created_at"),
    }
