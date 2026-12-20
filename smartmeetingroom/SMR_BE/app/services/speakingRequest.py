from datetime import datetime, timezone

from app.models import db
from app.models.SpeakingRequest import SpeakingRequest
from app.models.enums import TrangThaiPhatBieu, VaiTro
from app.services.meetingParticipant import assert_meeting_in_progress, assert_participant, assert_role


def list_queue(meeting_id):
    return (
        SpeakingRequest.query.filter_by(meeting_id=meeting_id)
        .order_by(SpeakingRequest.requested_at)
        .all()
    )


def list_queue_for_user(meeting_id, current_user_id):
    assert_participant(meeting_id, current_user_id)
    return list_queue(meeting_id)


def _decided_key(r):
    # luot_duyet (số thứ tự duyệt) là chính; yêu cầu duyệt từ trước khi có cột này thì theo giờ duyệt
    t = r.decided_at or r.requested_at
    if t is not None and t.tzinfo is not None:
        t = t.replace(tzinfo=None)
    return (r.luot_duyet is None, r.luot_duyet or 0, t is None, t, r.id)


def current_turn(meeting_id):
    """Yêu cầu phát biểu đang TỚI LƯỢT (duyệt trước nói trước), None nếu không ai có lượt."""
    approved = SpeakingRequest.query.filter_by(
        meeting_id=meeting_id, trang_thai=TrangThaiPhatBieu.DA_CHAP_NHAN
    ).all()
    return min(approved, key=_decided_key) if approved else None


def queue_dicts(meeting_id):
    """Hàng phát biểu kèm LƯỢT của những người đã được duyệt.

    Duyệt được nhiều người cùng lúc, nhưng nói thì lần lượt THEO THỨ TỰ DUYỆT: người duyệt trước
    (`luot` = 1, `dang_phat_bieu` = True) giữ micro; người duyệt sau (`luot` 2, 3...) chờ tới lượt, kèm
    `cho_nguoi` = tên người đang nói để giao diện ghi rõ "đợi X nói xong". Chủ trì bấm "Đã phát biểu" cho
    người đang nói thì người kế tiếp tự lên lượt 1. (Trước đây ai được duyệt cũng coi như đang nói → người
    duyệt sau giành micro của người trước.)
    """
    items = list_queue(meeting_id)
    approved = sorted((r for r in items if r.trang_thai == TrangThaiPhatBieu.DA_CHAP_NHAN), key=_decided_key)
    order = {r.id: i + 1 for i, r in enumerate(approved)}
    current = approved[0] if approved else None
    current_name = current.user.ho_va_ten if current and current.user else None
    out = []
    for r in items:
        d = r.to_dict()
        luot = order.get(r.id)
        d["luot"] = luot
        d["dang_phat_bieu"] = luot == 1
        d["cho_nguoi"] = current_name if luot and luot > 1 else None
        out.append(d)
    return out


def register(meeting_id, current_user_id):
    assert_participant(meeting_id, current_user_id)
    assert_meeting_in_progress(meeting_id, "đăng ký phát biểu")

    existing = (
        SpeakingRequest.query.filter_by(meeting_id=meeting_id, user_id=current_user_id)
        .filter(
            SpeakingRequest.trang_thai.in_(
                [TrangThaiPhatBieu.DANG_CHO, TrangThaiPhatBieu.DA_CHAP_NHAN]
            )
        )
        .first()
    )
    if existing:
        raise ValueError("Bạn đã có yêu cầu phát biểu đang chờ hoặc đã được chấp nhận.")

    waiting_count = SpeakingRequest.query.filter_by(
        meeting_id=meeting_id, trang_thai=TrangThaiPhatBieu.DANG_CHO
    ).count()

    try:
        request_ = SpeakingRequest(
            meeting_id=meeting_id,
            user_id=current_user_id,
            trang_thai=TrangThaiPhatBieu.DANG_CHO,
            thu_tu=waiting_count + 1,
        )
        db.session.add(request_)
        db.session.commit()
        return request_
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi đăng ký phát biểu: {str(e)}")


def cancel(meeting_id, request_id, current_user_id):
    request_ = SpeakingRequest.query.filter_by(id=request_id, meeting_id=meeting_id).first()
    if not request_:
        raise ValueError("Không tìm thấy yêu cầu phát biểu.")
    if request_.user_id != current_user_id:
        raise ValueError("Bạn chỉ có thể huỷ yêu cầu của chính mình.")
    if request_.trang_thai not in (TrangThaiPhatBieu.DANG_CHO, TrangThaiPhatBieu.DA_CHAP_NHAN):
        raise ValueError("Yêu cầu này đã xong, không cần huỷ.")
    turn = current_turn(meeting_id)
    if turn and turn.id == request_.id:
        raise ValueError("Đang tới lượt bạn phát biểu — bấm Nói xong để kết thúc lượt.")

    try:
        request_.trang_thai = TrangThaiPhatBieu.DA_HUY
        db.session.commit()
        return request_
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi huỷ yêu cầu: {str(e)}")


def decide(meeting_id, request_id, current_user_id, approved):
    """Chủ trì hoặc Thư ký đồng ý / từ chối cho phát biểu."""
    assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI, VaiTro.THU_KY])
    assert_meeting_in_progress(meeting_id, "duyệt phát biểu")
    request_ = SpeakingRequest.query.filter_by(id=request_id, meeting_id=meeting_id).first()
    if not request_:
        raise ValueError("Không tìm thấy yêu cầu phát biểu.")
    if request_.trang_thai != TrangThaiPhatBieu.DANG_CHO:
        raise ValueError("Yêu cầu không còn ở trạng thái chờ.")

    try:
        request_.trang_thai = (
            TrangThaiPhatBieu.DA_CHAP_NHAN if approved else TrangThaiPhatBieu.TU_CHOI
        )
        request_.decided_by = current_user_id
        request_.decided_at = datetime.now(timezone.utc)
        if approved:
            last = (
                db.session.query(db.func.max(SpeakingRequest.luot_duyet))
                .filter(SpeakingRequest.meeting_id == meeting_id)
                .scalar()
            )
            request_.luot_duyet = (last or 0) + 1
        db.session.commit()
        return request_
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi xử lý yêu cầu phát biểu: {str(e)}")


def mark_spoken(meeting_id, request_id, current_user_id):
    """Kết thúc lượt: Chủ trì / Thư ký bấm "Đã xong", hoặc chính người nói bấm "Nói xong" → người kế tiếp lên lượt."""
    request_ = SpeakingRequest.query.filter_by(id=request_id, meeting_id=meeting_id).first()
    if not request_:
        raise ValueError("Không tìm thấy yêu cầu phát biểu.")
    if request_.user_id != current_user_id:
        assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI, VaiTro.THU_KY])
    if request_.trang_thai != TrangThaiPhatBieu.DA_CHAP_NHAN:
        raise ValueError("Yêu cầu chưa được chấp nhận.")

    try:
        request_.trang_thai = TrangThaiPhatBieu.DA_PHAT_BIEU
        db.session.commit()
        return request_
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi cập nhật trạng thái phát biểu: {str(e)}")
