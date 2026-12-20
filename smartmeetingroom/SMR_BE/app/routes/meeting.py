from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required

from app.extensions import socketio
from app.helpers.ApiResponseHelper import apiHelper
from app.helpers.AuthHelper import get_current_user_id
from app.helpers.PaginationHelper import is_paginated_request, paginate, parse_pagination
from app.helpers.FloorBroadcast import broadcast_released
from app.helpers.SocketRoomHelper import meeting_room_name, user_room_name
from app.services.meetingParticipant import list_participants
from app.services.documentDeadline import extend_deadlines, get_deadline_info
from app.services.meeting import (
    _parse_datetime,
    cancel_meeting,
    clone_meeting,
    create_meeting,
    end_meeting,
    get_meeting_for_user,
    meetings_query_for_user,
    send_invitations_without_documents,
    start_meeting,
    update_meeting,
)

meeting_bp = Blueprint("meeting", __name__)


def _notify_status_changed(meeting):
    """Cuộc họp đổi trạng thái (lên lịch/bắt đầu/kết thúc/huỷ): báo cho room cuộc họp (ai đang mở
    trang chi tiết) VÀ room cá nhân từng người tham dự (ai đang ở danh sách/dashboard) để UI đổi
    ngay — trước đây tab "Trong cuộc họp"/"Điểm danh" chỉ hiện sau khi người dùng tự F5."""
    payload = {"meeting_id": meeting.id, "trang_thai": meeting.trang_thai}
    socketio.emit("meeting_status_changed", payload, room=meeting_room_name(meeting.id))
    for participant in list_participants(meeting.id):
        socketio.emit("meeting_status_changed", payload, room=user_room_name(participant.user_id))
    broadcast_released(meeting.id)  # hết họp: tắt mọi mic, dừng chia sẻ màn hình


@meeting_bp.route("", methods=["POST"])
@jwt_required()
def create():
    try:
        meeting = create_meeting(request.get_json(silent=True) or {}, get_current_user_id())
        return jsonify(apiHelper.success(data=meeting.to_dict(), status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_bp.route("/<int:meeting_id>/send-invitations", methods=["POST"])
@jwt_required()
def send_invitations(meeting_id):
    """Gửi thư mời cho cuộc họp KHÔNG có tài liệu (Thư ký / Chủ trì) → Đã lên lịch."""
    try:
        meeting = send_invitations_without_documents(meeting_id, get_current_user_id())
        _notify_status_changed(meeting)
        return jsonify(apiHelper.success(data=meeting.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_bp.route("/<int:meeting_id>/clone", methods=["POST"])
@jwt_required()
def clone(meeting_id):
    """Nhân bản cuộc họp. Body: thoi_gian_bat_dau (bắt buộc), thoi_gian_ket_thuc, tieu_de, room_id."""
    try:
        meeting = clone_meeting(meeting_id, request.get_json(silent=True) or {}, get_current_user_id())
        return jsonify(apiHelper.success(data=meeting.to_dict(), status_code=201)), 201
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


def _with_my_part(meetings, user_id):
    """Danh sách cuộc họp kèm phần của chính người xem (`toi`: vai trò, phản hồi thư mời, hình thức,
    điểm danh) — app dựng trang chủ kiểu lịch họp, đánh dấu cuộc họp chờ mình phản hồi. 1 truy vấn."""
    from app.models.MeetingParticipant import MeetingParticipant

    ids = [m.id for m in meetings]
    mine = (
        {p.meeting_id: p for p in MeetingParticipant.query.filter(
            MeetingParticipant.user_id == user_id, MeetingParticipant.meeting_id.in_(ids)
        )}
        if ids
        else {}
    )
    out = []
    for m in meetings:
        d, p = m.to_dict(), mine.get(m.id)
        d["toi"] = (
            {
                "vai_tro": p.roles or [],
                "phan_hoi": p.invite_status,
                "hinh_thuc": p.hinh_thuc_tham_du,
                "diem_danh": p.attendance_status,
            }
            if p
            else None
        )
        out.append(d)
    return out


@meeting_bp.route("", methods=["GET"])
@jwt_required()
def list_meetings():
    """Lọc tuỳ chọn: ?status=A,B&from=<ISO>&to=<ISO>. ?page=&page_size= → envelope phân trang
    (xem PaginationHelper); không có → mảng đầy đủ như trước (web cần cả danh sách cho lịch tuần)."""
    try:
        query = meetings_query_for_user(
            get_current_user_id(),
            status=request.args.get("status"),
            from_dt=_parse_datetime(request.args.get("from"), "from"),
            to_dt=_parse_datetime(request.args.get("to"), "to"),
        )
        if is_paginated_request(request.args):
            page, page_size = parse_pagination(request.args)
            return jsonify(apiHelper.success(data=paginate(query, page, page_size), status_code=200)), 200
        meetings = query.all()
        return jsonify(apiHelper.success(data=_with_my_part(meetings, get_current_user_id()), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_bp.route("/<int:meeting_id>", methods=["GET"])
@jwt_required()
def get_one(meeting_id):
    try:
        meeting = get_meeting_for_user(meeting_id, get_current_user_id())
        return jsonify(apiHelper.success(data=meeting.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 404)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_bp.route("/<int:meeting_id>", methods=["PUT"])
@jwt_required()
def update(meeting_id):
    try:
        meeting = update_meeting(meeting_id, request.get_json(silent=True) or {}, get_current_user_id())
        return jsonify(apiHelper.success(data=meeting.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_bp.route("/<int:meeting_id>/start", methods=["POST"])
@jwt_required()
def start(meeting_id):
    try:
        meeting = start_meeting(meeting_id, get_current_user_id())
        _notify_status_changed(meeting)
        from app.services.meetingMail import notify_meeting_started  # email + chuông + push cho ai chưa điểm danh

        notify_meeting_started(meeting)
        return jsonify(apiHelper.success(data=meeting.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_bp.route("/<int:meeting_id>/end", methods=["POST"])
@jwt_required()
def end(meeting_id):
    try:
        meeting = end_meeting(meeting_id, get_current_user_id())
        _notify_status_changed(meeting)
        return jsonify(apiHelper.success(data=meeting.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_bp.route("/<int:meeting_id>", methods=["DELETE"])
@jwt_required()
def cancel(meeting_id):
    try:
        meeting = cancel_meeting(meeting_id, get_current_user_id())
        _notify_status_changed(meeting)
        return jsonify(apiHelper.success(data=meeting.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_bp.route("/<int:meeting_id>/document-deadlines", methods=["GET"])
@jwt_required()
def get_document_deadlines(meeting_id):
    """Hạn nộp / hạn duyệt tài liệu hiện tại + lịch sử gia hạn (mới nhất trước)."""
    try:
        meeting, history = get_deadline_info(meeting_id, get_current_user_id())
        data = {
            "han_nop_tai_lieu": meeting.to_dict()["han_nop_tai_lieu"],
            "han_duyet_tai_lieu": meeting.to_dict()["han_duyet_tai_lieu"],
            "lich_su": [h.to_dict() for h in history],
        }
        return jsonify(apiHelper.success(data=data, status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)


@meeting_bp.route("/<int:meeting_id>/document-deadlines", methods=["POST"])
@jwt_required()
def extend_document_deadlines(meeting_id):
    """Chủ trì gia hạn: {han_nop_tai_lieu, han_duyet_tai_lieu, ly_do}."""
    try:
        meeting = extend_deadlines(meeting_id, request.get_json(silent=True) or {}, get_current_user_id())
        # Trạng thái không đổi nhưng hạn đổi — dùng lại sự kiện này để mọi màn hình tải lại cuộc họp.
        _notify_status_changed(meeting)
        return jsonify(apiHelper.success(data=meeting.to_dict(), status_code=200)), 200
    except ValueError as ve:
        return apiHelper.error_response(ve, 400)
    except Exception as e:
        return apiHelper.error_response(e, 500)
