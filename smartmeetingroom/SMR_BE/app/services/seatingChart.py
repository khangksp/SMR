import copy
import logging
import threading
import time
from collections import defaultdict

from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import selectinload

from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.Meeting import Meeting
from app.models.MeetingParticipant import MeetingParticipant
from app.models.Room import Room
from app.models.SeatingChart.seating_assignment import SeatingAssignment
from app.models.SeatingChart.seating_chart import SeatingChart
from app.models.User import User
from app.models.enums import HinhThucThamDu, TrangThaiCuocHop, TrangThaiDiemDanh, VaiTro
from app.services.meeting import get_meeting_by_id
from app.services.meetingParticipant import (
    assert_participant,
    assert_role,
    get_participant,
    get_participant_roles,
)

logger = logging.getLogger(__name__)

CHAIR_SEAT_LABEL = "Chủ trì"
# Họp xong / đã huỷ: sơ đồ của cuộc họp đó khoá lại, chỉ để xem lại đúng chỗ ngồi hôm đó.
CLOSED_STATES = (TrangThaiCuocHop.DA_KET_THUC, TrangThaiCuocHop.DA_HUY)


def _assert_chart_open(meeting_id):
    meeting = get_meeting_by_id(meeting_id)
    if meeting.trang_thai in CLOSED_STATES:
        raise AppError(
            ErrorCode.INVALID_STATE,
            "Cuộc họp đã kết thúc, sơ đồ chỗ ngồi được giữ nguyên để xem lại và không sửa được nữa.",
        )

# shortcut: khoá trong một tiến trình (máy chủ chạy 1 worker), đổi sang khoá Redis nếu chạy nhiều worker
_seat_locks = defaultdict(threading.Lock)
_seat_synced_from = {}  # cuộc họp → lúc BẮT ĐẦU của lượt xếp ghế thành công gần nhất


def get_or_create_chart_for_user(meeting_id, current_user_id):
    assert_participant(meeting_id, current_user_id)
    return get_or_create_chart(meeting_id)


def get_or_create_chart(meeting_id):
    meeting = get_meeting_by_id(meeting_id)
    chart = (
        SeatingChart.query.filter_by(meeting_id=meeting_id)
        .options(selectinload(SeatingChart.assignments).joinedload(SeatingAssignment.user).joinedload(User.don_vi))
        .first()
    )
    if chart:
        return chart

    # Cuộc họp gắn với 1 phòng đã có sẵn sơ đồ chỗ ngồi (Room.seat_layout) — nạp sẵn vào cuộc họp
    # thay vì để rỗng, Thư ký chỉ cần gán người vào ghế có sẵn thay vì tự thiết kế lại từ đầu.
    initial_layout = {}
    if meeting.room_id:
        room = db.session.get(Room, meeting.room_id)
        if room and room.seat_layout:
            # Bản sao SÂU: người họp kéo ghế (kể cả kéo ghế xanh lên bàn) chỉ đổi sơ đồ của cuộc họp
            # này; sơ đồ mặc định của phòng giữ nguyên cho các cuộc họp sau.
            initial_layout = copy.deepcopy(room.seat_layout)

    try:
        chart = SeatingChart(meeting_id=meeting_id, layout=initial_layout)
        db.session.add(chart)
        db.session.commit()
        return chart
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi tạo sơ đồ chỗ ngồi: {str(e)}")


def set_layout(meeting_id, layout, current_user_id):
    """Sửa sơ đồ CỦA CUỘC HỌP NÀY (kéo ghế, kéo ghế xanh lên sát bàn…): Thư ký hoặc Chủ trì, khi cuộc
    họp chưa kết thúc. Không đụng Room.seat_layout."""
    assert_role(meeting_id, current_user_id, [VaiTro.THU_KY, VaiTro.CHU_TRI])
    _assert_chart_open(meeting_id)
    chart = get_or_create_chart(meeting_id)

    try:
        chart.layout = layout
        db.session.commit()
        return chart
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi cập nhật sơ đồ chỗ ngồi: {str(e)}")


def _layout_seat_labels(chart):
    """Nhãn các ghế có trong sơ đồ (rỗng nếu cuộc họp chưa thiết kế sơ đồ)."""
    layout = chart.layout if isinstance(chart.layout, dict) else {}
    seats = layout.get("seats") if isinstance(layout.get("seats"), list) else []
    return list(dict.fromkeys(s.get("label") for s in seats if isinstance(s, dict) and s.get("label")))


def assign_seat(meeting_id, data, current_user_id):
    """Gán ghế. 2 trường hợp:
    - Thư ký: gán cho bất kỳ người tham dự nào (user_id trong body).
    - Người tham dự thường: chỉ TỰ đăng ký ghế cho chính mình (user_id bỏ trống hoặc = chính mình)
      — kiểu chọn ghế như đặt vé xem phim trên app; không chọn được ghế người khác đã đặt.
    Nếu sơ đồ đã có ghế thì vi_tri phải là 1 nhãn ghế trong sơ đồ (không cho gõ tự do).
    Thư ký gán vào ghế đang được hệ thống tự xếp thì gán tay được ưu tiên: người đang ngồi đó
    được xếp sang ghế khác."""
    assert_participant(meeting_id, current_user_id)
    _assert_chart_open(meeting_id)
    chart = get_or_create_chart(meeting_id)

    user_id = data.get("user_id") or current_user_id
    vi_tri = (data.get("vi_tri") or "").strip()
    if not vi_tri:
        raise ValueError("vi_tri là bắt buộc.")

    is_secretary = VaiTro.THU_KY in get_participant_roles(meeting_id, current_user_id)
    if user_id != current_user_id and not is_secretary:
        raise ValueError("Bạn chỉ có thể tự chọn chỗ ngồi cho chính mình.")

    # Chỉ gán chỗ ngồi cho người ĐANG tham dự cuộc họp này — tránh gán nhầm 1 người ngoài cuộc họp.
    if not get_participant(meeting_id, user_id):
        raise ValueError("Chỉ có thể gán chỗ ngồi cho người tham dự của cuộc họp này.")

    seat_labels = _layout_seat_labels(chart)
    if seat_labels and vi_tri not in seat_labels:
        raise AppError(ErrorCode.SEAT_NOT_IN_LAYOUT, f"Vị trí {vi_tri} không có trong sơ đồ chỗ ngồi.")

    seat_taken = (
        SeatingAssignment.query.filter_by(seating_chart_id=chart.id, vi_tri=vi_tri)
        .filter(SeatingAssignment.user_id != user_id)
        .first()
    )
    displaced = False
    if seat_taken:
        if not (seat_taken.tu_dong and is_secretary):
            raise AppError(ErrorCode.SEAT_TAKEN, f"Vị trí {vi_tri} đã có người khác ngồi.")
        displaced = True

    try:
        if displaced:
            db.session.delete(seat_taken)
            db.session.flush()
        assignment = SeatingAssignment.query.filter_by(
            seating_chart_id=chart.id, user_id=user_id
        ).first()
        if assignment:
            assignment.vi_tri = vi_tri
            assignment.tu_dong = False
        else:
            assignment = SeatingAssignment(seating_chart_id=chart.id, user_id=user_id, vi_tri=vi_tri, tu_dong=False)
            db.session.add(assignment)
        db.session.commit()
        if displaced:
            _sync_auto_seats_retrying(meeting_id)
        return assignment
    except IntegrityError:
        # Hai người bấm cùng một ghế cùng lúc: cả hai qua được bước kiểm tra ở trên, ràng buộc ở DB chặn người sau.
        db.session.rollback()
        mine = SeatingAssignment.query.filter_by(seating_chart_id=chart.id, user_id=user_id, vi_tri=vi_tri).first()
        if mine:  # chính người đó bấm hai lần
            return mine
        raise AppError(ErrorCode.SEAT_TAKEN, f"Vị trí {vi_tri} vừa có người khác chọn.")
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi gán vị trí: {str(e)}")


def _remembered_seats(room_id, user_ids):
    """Ghế tự xếp GẦN NHẤT của từng người trong phòng này, qua mọi cuộc họp."""
    if not room_id or not user_ids:
        return {}
    rows = (
        SeatingAssignment.query.join(SeatingChart, SeatingAssignment.seating_chart_id == SeatingChart.id)
        .join(Meeting, SeatingChart.meeting_id == Meeting.id)
        .filter(Meeting.room_id == room_id, SeatingAssignment.user_id.in_(user_ids), SeatingAssignment.tu_dong.is_(True))
        .order_by(SeatingAssignment.id)
        .all()
    )
    return {a.user_id: a.vi_tri for a in rows}


def _pick_seat(participant, free, remembered, held_for_others):
    """Chủ trì về ghế Chủ trì → ghế lần trước → ghế trống chưa ai quen ngồi → ghế trống bất kỳ.
    Người khác không được xếp vào ghế Chủ trì, kể cả khi phòng đã hết ghế."""
    if VaiTro.CHU_TRI in (participant.roles or []) and CHAIR_SEAT_LABEL in free:
        return CHAIR_SEAT_LABEL
    seats = [s for s in free if s != CHAIR_SEAT_LABEL]
    usual = remembered.get(participant.user_id)
    if usual in seats:
        return usual
    for seat in seats:
        if seat not in held_for_others:
            return seat
    return seats[0] if seats else None


def _take_seat_from_online(chart, online_ids, seated):
    """Nhường ghế tự xếp của một người dự trực tuyến cho người tại phòng; trả về nhãn ghế, None nếu không có."""
    for a in chart.assignments:
        if a.tu_dong and a.user_id in online_ids and a.vi_tri != CHAIR_SEAT_LABEL:
            seat = a.vi_tri
            seated.pop(a.user_id, None)
            db.session.delete(a)
            db.session.flush()
            return seat
    return None


def sync_auto_seats(meeting_id):
    """Đưa ghế tự xếp về đúng theo điểm danh; trả về True nếu sơ đồ có thay đổi.

    - Có mặt mà chưa có ghế → xếp một ghế trống, để ai dự cũng có avatar trong phòng 3D.
    - Hết ghế mà người tại phòng chưa có chỗ → lấy ghế tự xếp của người dự trực tuyến, vì người tại phòng
      cần chỗ ngồi thật. Người dự trực tuyến khi đó tạm không có ghế.
    - Không còn có mặt → trả lại ghế tự xếp. Ghế gán tay hoặc tự chọn thì giữ nguyên.
    Cuộc họp đã kết thúc thì không đụng tới: ghế cũ là chỗ để nhớ cho lần họp sau."""
    meeting = db.session.get(Meeting, meeting_id)
    if not meeting or meeting.trang_thai not in (TrangThaiCuocHop.DA_LEN_LICH, TrangThaiCuocHop.DANG_DIEN_RA):
        return False
    chart = get_or_create_chart(meeting_id)
    labels = _layout_seat_labels(chart)
    if not labels:
        return False

    participants = (
        MeetingParticipant.query.filter_by(meeting_id=meeting_id)
        .order_by(MeetingParticipant.checked_in_at, MeetingParticipant.id)
        .all()
    )
    present = [p for p in participants if p.attendance_status == TrangThaiDiemDanh.CO_MAT]
    present_ids = {p.user_id for p in present}
    online_ids = {p.user_id for p in present if p.hinh_thuc_tham_du == HinhThucThamDu.TRUC_TUYEN}

    seated = {}
    changed = False
    for a in list(chart.assignments):
        if a.tu_dong and a.user_id not in present_ids:
            db.session.delete(a)
            changed = True
        else:
            seated[a.user_id] = a.vi_tri
    if changed:
        db.session.flush()

    # Người tại phòng được xếp trước; sắp xếp giữ nguyên thứ tự đến trong từng nhóm.
    waiting = sorted((p for p in present if p.user_id not in seated), key=lambda p: p.user_id in online_ids)
    if waiting:
        taken = set(seated.values())
        free = [s for s in labels if s not in taken]
        remembered = _remembered_seats(meeting.room_id, [p.user_id for p in participants])
        for p in waiting:
            # Ghế quen của người CHƯA đến thì để dành, chỉ dùng khi không còn ghế nào khác.
            held = {seat for uid, seat in remembered.items() if uid != p.user_id and uid not in seated}
            seat = _pick_seat(p, free, remembered, held)
            if not seat and p.user_id not in online_ids:
                seat = _take_seat_from_online(chart, online_ids, seated)
            if not seat:
                continue
            db.session.add(SeatingAssignment(seating_chart_id=chart.id, user_id=p.user_id, vi_tri=seat, tu_dong=True))
            if seat in free:
                free.remove(seat)
            seated[p.user_id] = seat
            changed = True

    if changed:
        db.session.commit()
    return changed


def _sync_auto_seats_retrying(meeting_id, attempts=3):
    """Nhiều người điểm danh cùng lúc thì xếp ghế lần lượt từng lượt; ai đang chờ mà một lượt bắt đầu sau khi họ
    tới đã xếp xong (tức đã gồm cả họ) thì khỏi làm lại. Vẫn thử lại khi đụng người đang tự chọn ghế: DB chặn người
    sau thì xếp lại ghế khác. Chỉ gọi khi mọi thay đổi trước đó đã commit."""
    db.session.rollback()  # trả kết nối trước khi chờ (không giữ hết pool), và đọc dữ liệu mới nhất khi tới lượt
    arrived = time.monotonic()
    with _seat_locks[meeting_id]:
        if _seat_synced_from.get(meeting_id, 0) > arrived:
            return False
        started = time.monotonic()
        for left in range(attempts - 1, -1, -1):
            try:
                changed = sync_auto_seats(meeting_id)
                _seat_synced_from[meeting_id] = started
                return changed
            except (IntegrityError, OperationalError):  # OperationalError: MySQL báo khoá chéo (deadlock)
                db.session.rollback()
                if not left:
                    raise


def sync_auto_seats_and_notify(meeting_id):
    """Gọi sau mỗi lần điểm danh đổi. Lỗi xếp ghế không được làm hỏng việc điểm danh."""
    from app.extensions import socketio  # import muộn: giữ service dùng được khi không có socket
    from app.helpers.SocketRoomHelper import meeting_room_name

    try:
        if _sync_auto_seats_retrying(meeting_id):
            socketio.emit("seating_chart_updated", {"meeting_id": meeting_id}, room=meeting_room_name(meeting_id))
    except Exception as e:
        db.session.rollback()
        logger.error(f"Không tự xếp ghế được cho cuộc họp {meeting_id}: {e}")


def seat_of(meeting_id, user_id):
    chart = SeatingChart.query.filter_by(meeting_id=meeting_id).first()
    if not chart:
        return None
    assignment = SeatingAssignment.query.filter_by(seating_chart_id=chart.id, user_id=user_id).first()
    return assignment.vi_tri if assignment else None


def remove_assignment(meeting_id, assignment_id, current_user_id):
    """Thư ký bỏ gán bất kỳ ai; người tham dự thường chỉ bỏ được ghế của chính mình."""
    assert_participant(meeting_id, current_user_id)
    _assert_chart_open(meeting_id)
    chart = get_or_create_chart(meeting_id)

    assignment = SeatingAssignment.query.filter_by(
        id=assignment_id, seating_chart_id=chart.id
    ).first()
    if not assignment:
        raise ValueError("Không tìm thấy vị trí đã gán.")
    if assignment.user_id != current_user_id and VaiTro.THU_KY not in get_participant_roles(
        meeting_id, current_user_id
    ):
        raise ValueError("Bạn chỉ có thể bỏ chỗ ngồi của chính mình.")

    try:
        db.session.delete(assignment)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi xoá vị trí: {str(e)}")
