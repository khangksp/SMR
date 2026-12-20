from app.models import db
from app.models.MicState import MicState
from app.models.enums import VaiTro
from app.services.meetingParticipant import assert_meeting_in_progress, assert_participant, assert_role
from app.services.speakingFloor import MODERATOR_ROLES, assert_floor, floor_user_ids, has_floor


def list_mic_states(meeting_id):
    return MicState.query.filter_by(meeting_id=meeting_id).all()


def list_mic_states_for_user(meeting_id, current_user_id):
    """Trạng thái mic của mọi người (dict). Người không có quyền nói LUÔN hiện là đang tắt, kể cả khi dòng trong
    CSDL còn sót trạng thái bật — máy người nghe dựa vào danh sách này để quyết định có phát tiếng hay không."""
    assert_participant(meeting_id, current_user_id)
    allowed = floor_user_ids(meeting_id)
    out = []
    for state in list_mic_states(meeting_id):
        d = state.to_dict()
        d["is_muted"] = bool(d["is_muted"]) or state.user_id not in allowed
        out.append(d)
    return out


def get_or_create_mic_state(meeting_id, user_id):
    state = MicState.query.filter_by(meeting_id=meeting_id, user_id=user_id).first()
    if state:
        return state

    try:
        state = MicState(meeting_id=meeting_id, user_id=user_id, is_muted=True)
        db.session.add(state)
        db.session.commit()
        return state
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi khởi tạo trạng thái mic: {str(e)}")


def set_mic_state(meeting_id, target_user_id, is_muted, current_user_id):
    """Bật/tắt mic. Bật: chỉ khi người đó đang được phép nói (services/speakingFloor.py), và chỉ chính họ hoặc
    Chủ trì bật. Tắt: chính họ, Chủ trì hoặc Thư ký."""
    is_muted = bool(is_muted)
    if target_user_id != current_user_id:
        assert_role(meeting_id, current_user_id, MODERATOR_ROLES if is_muted else [VaiTro.CHU_TRI])
    assert_meeting_in_progress(meeting_id, "đổi trạng thái mic")
    if not is_muted:
        assert_floor(meeting_id, target_user_id, "bật mic")

    state = get_or_create_mic_state(meeting_id, target_user_id)

    try:
        state.is_muted = is_muted
        state.updated_by = current_user_id
        db.session.commit()
        # Vừa bật đúng lúc lượt kết thúc (hai yêu cầu chạy xen nhau): đọc lại sau khi ghi, hết quyền thì tắt ngay.
        if not is_muted and not has_floor(meeting_id, target_user_id):
            state.is_muted = True
            db.session.commit()
        return state
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi cập nhật trạng thái mic: {str(e)}")
