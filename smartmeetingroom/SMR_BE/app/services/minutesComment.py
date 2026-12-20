"""Ghi chú trên biên bản (như comment của Word), dùng khi Chủ trì duyệt biên bản.

- Chủ trì và Thư ký ghi chú, trả lời ghi chú khi biên bản chưa công bố (dự thảo hoặc chờ duyệt).
- Ghi chú gắn vào một đoạn (`block_id`) và có thể trích đoạn chữ đang bôi đen.
- Thư ký sửa xong thì đánh dấu "Đã xử lý"; người viết ghi chú xoá được ghi chú của mình.
- Biên bản đã công bố: ghi chú chỉ còn để xem, không thêm/sửa được.
"""

from datetime import datetime, timezone

from app.extensions import socketio
from app.helpers.SocketRoomHelper import meeting_room_name
from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.MeetingMinutes import MeetingMinutes
from app.models.MinutesComment import MinutesComment
from app.models.enums import TrangThaiBienBan, VaiTro
from app.services.meeting import get_meeting_by_id
from app.services.meetingParticipant import assert_role

ROLES = [VaiTro.CHU_TRI, VaiTro.THU_KY]
MAX_TEXT = 4000
MAX_QUOTE = 500


def list_comments(meeting_id):
    rows = (
        MinutesComment.query.filter_by(meeting_id=meeting_id, parent_id=None).order_by(MinutesComment.id).all()
    )
    return [c.to_dict() for c in rows]


def open_count(meeting_id):
    return MinutesComment.query.filter_by(meeting_id=meeting_id, parent_id=None, da_xu_ly=False).count()


def _writable(meeting_id, user_id):
    get_meeting_by_id(meeting_id)
    roles = assert_role(meeting_id, user_id, ROLES)
    minutes = MeetingMinutes.query.filter_by(meeting_id=meeting_id).first()
    if not minutes or not minutes.blocks:
        raise AppError(ErrorCode.INVALID_STATE, "Biên bản chưa được soạn.")
    if minutes.trang_thai == TrangThaiBienBan.DA_DUYET:
        raise AppError(ErrorCode.INVALID_STATE, "Biên bản đã công bố, không ghi chú thêm được.")
    return minutes, roles


def _text(value, limit, field):
    if not isinstance(value, str) or not value.strip():
        raise AppError(ErrorCode.VALIDATION_ERROR, f"'{field}' không được để trống.")
    return value.strip()[:limit]


def _changed(meeting_id):
    socketio.emit("minutes_comments_updated", {"meeting_id": meeting_id}, room=meeting_room_name(meeting_id))


def create_comment(meeting_id, user_id, data):
    minutes, _ = _writable(meeting_id, user_id)
    data = data or {}
    noi_dung = _text(data.get("noi_dung"), MAX_TEXT, "noi_dung")
    parent = None
    if data.get("parent_id") is not None:
        parent = db.session.get(MinutesComment, data.get("parent_id"))
        if not parent or parent.meeting_id != meeting_id or parent.parent_id is not None:
            raise AppError(ErrorCode.NOT_FOUND, "Không tìm thấy ghi chú để trả lời.")
        block_id = parent.block_id
    else:
        block_id = str(data.get("block_id") or "")
        if not any(b.get("id") == block_id for b in minutes.blocks):
            raise AppError(ErrorCode.VALIDATION_ERROR, "Đoạn được ghi chú không có trong biên bản.")
    quote = data.get("trich_dan")
    quote = quote.strip()[:MAX_QUOTE] if isinstance(quote, str) and quote.strip() and not parent else None
    try:
        c = MinutesComment(
            meeting_id=meeting_id,
            block_id=block_id,
            trich_dan=quote,
            noi_dung=noi_dung,
            user_id=user_id,
            parent_id=parent.id if parent else None,
            da_xu_ly=False,
        )
        db.session.add(c)
        if parent and parent.da_xu_ly:
            parent.da_xu_ly = False  # trả lời ghi chú đã xử lý thì mở lại
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi lưu ghi chú: {e}")
    _changed(meeting_id)
    return (parent or c).to_dict()


def update_comment(meeting_id, comment_id, user_id, data):
    _writable(meeting_id, user_id)
    c = db.session.get(MinutesComment, comment_id)
    if not c or c.meeting_id != meeting_id:
        raise AppError(ErrorCode.NOT_FOUND, "Không tìm thấy ghi chú.")
    data = data or {}
    try:
        if "da_xu_ly" in data and c.parent_id is None:
            c.da_xu_ly = bool(data["da_xu_ly"])
            c.xu_ly_boi = user_id if c.da_xu_ly else None
        if "noi_dung" in data:
            if c.user_id != user_id:
                raise AppError(ErrorCode.FORBIDDEN, "Chỉ người viết mới sửa được ghi chú.")
            c.noi_dung = _text(data["noi_dung"], MAX_TEXT, "noi_dung")
        c.updated_at = datetime.now(timezone.utc)
        db.session.commit()
    except AppError:
        db.session.rollback()
        raise
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi cập nhật ghi chú: {e}")
    _changed(meeting_id)
    root = c if c.parent_id is None else db.session.get(MinutesComment, c.parent_id)
    return root.to_dict()


def delete_comment(meeting_id, comment_id, user_id):
    _writable(meeting_id, user_id)
    c = db.session.get(MinutesComment, comment_id)
    if not c or c.meeting_id != meeting_id:
        raise AppError(ErrorCode.NOT_FOUND, "Không tìm thấy ghi chú.")
    if c.user_id != user_id:
        raise AppError(ErrorCode.FORBIDDEN, "Chỉ người viết mới xoá được ghi chú.")
    try:
        db.session.delete(c)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi xoá ghi chú: {e}")
    _changed(meeting_id)
