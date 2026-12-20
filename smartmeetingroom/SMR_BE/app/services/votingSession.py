from datetime import datetime, timedelta, timezone

from flask import current_app

from app.extensions import scheduler
from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.Voting.vote import Vote
from app.models.Voting.voting_session import VotingSession
from app.models.enums import LoaiCuocHop, TrangThaiPhienBieuQuyet, VaiTro
from app.services.meeting import get_meeting_by_id
from app.services.meetingParticipant import assert_meeting_in_progress, assert_participant, assert_role, get_participant


def create_session(meeting_id, data, current_user_id):
    meeting = get_meeting_by_id(meeting_id)
    assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI])
    assert_meeting_in_progress(meeting_id, "mở phiên biểu quyết")

    if meeting.loai_cuoc_hop != LoaiCuocHop.CO_BIEU_QUYET:
        raise ValueError("Cuộc họp này không hỗ trợ biểu quyết.")

    tieu_de = data.get("tieu_de")
    cac_lua_chon = data.get("cac_lua_chon")
    if not tieu_de or not isinstance(cac_lua_chon, list) or len(cac_lua_chon) < 2:
        raise ValueError("tieu_de và cac_lua_chon (tối thiểu 2 lựa chọn) là bắt buộc.")

    active = VotingSession.query.filter_by(
        meeting_id=meeting_id, trang_thai=TrangThaiPhienBieuQuyet.DANG_DIEN_RA
    ).first()
    if active:
        raise AppError(ErrorCode.VOTING_ALREADY_OPEN, "Đã có phiên biểu quyết đang diễn ra.")

    thoi_luong_giay = data.get("thoi_luong_giay", 60)

    try:
        session_ = VotingSession(
            meeting_id=meeting_id,
            tieu_de=tieu_de,
            cac_lua_chon=cac_lua_chon,
            thoi_luong_giay=thoi_luong_giay,
            created_by=current_user_id,
        )
        db.session.add(session_)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi khởi tạo phiên biểu quyết: {str(e)}")

    # Lịch tự đóng phiên khi hết giờ (mẫu app/scheduler/, nhưng add_job động lúc runtime).
    from app.scheduler.voting_scheduler import schedule_auto_close

    run_at = datetime.now(timezone.utc) + timedelta(seconds=thoi_luong_giay)
    schedule_auto_close(current_app._get_current_object(), scheduler, meeting_id, session_.id, run_at)

    return session_


def list_sessions(meeting_id):
    return (
        VotingSession.query.filter_by(meeting_id=meeting_id)
        .order_by(VotingSession.started_at)
        .all()
    )


def list_sessions_for_user(meeting_id, current_user_id):
    assert_participant(meeting_id, current_user_id)
    return list_sessions(meeting_id)


def get_session(meeting_id, session_id):
    session_ = VotingSession.query.filter_by(id=session_id, meeting_id=meeting_id).first()
    if not session_:
        raise ValueError("Không tìm thấy phiên biểu quyết.")
    return session_


def cast_vote(meeting_id, session_id, current_user_id, lua_chon):
    if not get_participant(meeting_id, current_user_id):
        raise AppError(ErrorCode.NOT_MEETING_PARTICIPANT, "Bạn không thuộc cuộc họp này.")
    assert_meeting_in_progress(meeting_id, "biểu quyết")

    session_ = get_session(meeting_id, session_id)
    if session_.trang_thai != TrangThaiPhienBieuQuyet.DANG_DIEN_RA:
        raise ValueError("Phiên biểu quyết đã kết thúc.")
    if lua_chon not in (session_.cac_lua_chon or []):
        raise ValueError("Lựa chọn không hợp lệ.")

    existing = Vote.query.filter_by(voting_session_id=session_id, user_id=current_user_id).first()

    try:
        if existing:
            existing.lua_chon = lua_chon
        else:
            db.session.add(
                Vote(voting_session_id=session_id, user_id=current_user_id, lua_chon=lua_chon)
            )
        db.session.commit()
        return session_
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi ghi nhận biểu quyết: {str(e)}")


def get_results(meeting_id, session_id):
    session_ = get_session(meeting_id, session_id)
    tally = {option: 0 for option in (session_.cac_lua_chon or [])}
    for vote in session_.votes:
        tally[vote.lua_chon] = tally.get(vote.lua_chon, 0) + 1

    return {
        "session": session_.to_dict(),
        "tally": tally,
        "total_votes": len(session_.votes),
    }


def get_results_for_user(meeting_id, session_id, current_user_id):
    assert_participant(meeting_id, current_user_id)
    return get_results(meeting_id, session_id)


def get_all_results(meeting_id):
    """Kết quả biểu quyết của TOÀN BỘ phiên trong 1 cuộc họp — dùng cho tra cứu/biên bản."""
    return [get_results(meeting_id, s.id) for s in list_sessions(meeting_id)]


def close_session(meeting_id, session_id, current_user_id=None):
    """current_user_id=None khi được gọi tự động từ scheduler lúc hết giờ."""
    session_ = get_session(meeting_id, session_id)
    if current_user_id is not None:
        assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI])

    if session_.trang_thai != TrangThaiPhienBieuQuyet.DANG_DIEN_RA:
        return session_

    try:
        session_.trang_thai = TrangThaiPhienBieuQuyet.DA_KET_THUC
        session_.ended_at = datetime.now(timezone.utc)
        db.session.commit()
        return session_
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi đóng phiên biểu quyết: {str(e)}")
