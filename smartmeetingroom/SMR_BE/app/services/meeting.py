import logging
from datetime import datetime, timedelta, timezone

from app.helpers.DateTimeHelper import to_iso_utc
from app.helpers.RateLimiter import check_rate
from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.AgendaItem import AgendaItem
from app.models.Meeting import Meeting
from app.models.MeetingParticipant import MeetingParticipant
from app.models.Room import Room
from app.models.SeatingChart.seating_chart import SeatingChart
from app.models.User import User
from app.models.enums import LoaiCuocHop, TrangThaiCuocHop, TrangThaiTaiLieu, VaiTro
from app.services.documentDeadline import default_deadlines, shift_deadlines, validate_deadlines
from app.services.meetingParticipant import assert_participant, assert_role
from app.services.user import assert_can_organize, is_room_admin
from config import Config


def _parse_datetime(value, field_name):
    """Parse chuỗi ISO 8601 từ client về datetime NAIVE theo giờ UTC — đúng quy ước lưu DB (mọi
    DateTime trong DB đều naive nhưng là UTC, xem helpers/DateTimeHelper.to_iso_utc).

    - Chấp nhận hậu tố "Z" (JS `toISOString()` của cả web lẫn mobile đều sinh dạng này) trên mọi
      phiên bản Python: `datetime.fromisoformat` chỉ hiểu "Z" từ 3.11+, ở 3.10 sẽ ném ValueError.
    - Có offset (+07:00, Z...) → quy đổi về UTC rồi bỏ tzinfo; không có offset → coi như đã là UTC.
    """
    if not value:
        return None
    try:
        if isinstance(value, str) and value.endswith(("Z", "z")):
            value = value[:-1] + "+00:00"
        dt = datetime.fromisoformat(value)
    except (TypeError, ValueError):
        raise ValueError(f"{field_name} không đúng định dạng ISO 8601.")
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def _validate_time_range(start, end):
    """Giờ kết thúc (nếu có) phải sau giờ bắt đầu — trước đây lưu được cả cuộc họp 12:00 → 10:49."""
    if start and end and end <= start:
        raise ValueError("Thời gian kết thúc phải sau thời gian bắt đầu.")


# Cuộc họp chưa có giờ kết thúc thì coi như kéo dài chừng này khi xét trùng lịch.
DEFAULT_DURATION = timedelta(hours=2)


def _fmt_span(m):
    from app.helpers.EmailTemplate import fmt_vn  # import muộn: tránh vòng import

    end = m.thoi_gian_ket_thuc or (m.thoi_gian_bat_dau + DEFAULT_DURATION)
    return f"{fmt_vn(m.thoi_gian_bat_dau)} – {fmt_vn(end).split(' ')[0]}"


def find_schedule_conflicts(start, end, room_id=None, chair_user_id=None, exclude_meeting_id=None):
    """Cuộc họp CÒN HIỆU LỰC (chưa huỷ, chưa kết thúc) trùng giờ với [start, end) mà dùng cùng phòng,
    hoặc do cùng người chủ trì. Trả về (trùng phòng, trùng chủ trì) — mỗi cái là Meeting hoặc None.

    Trước đây SMR cho đặt hai cuộc họp cùng phòng cùng giờ mà không báo gì."""
    end = end or (start + DEFAULT_DURATION)
    candidates = Meeting.query.filter(
        Meeting.trang_thai.notin_([TrangThaiCuocHop.DA_HUY, TrangThaiCuocHop.DA_KET_THUC]),
        Meeting.thoi_gian_bat_dau < end,
        Meeting.thoi_gian_bat_dau > start - timedelta(days=2),
    )
    if exclude_meeting_id:
        candidates = candidates.filter(Meeting.id != exclude_meeting_id)

    room_hit = chair_hit = None
    for m in candidates.order_by(Meeting.thoi_gian_bat_dau).all():
        if (m.thoi_gian_ket_thuc or (m.thoi_gian_bat_dau + DEFAULT_DURATION)) <= start:
            continue
        if room_id and m.room_id == room_id and room_hit is None:
            room_hit = m
        if chair_user_id and chair_hit is None:
            chair = MeetingParticipant.query.filter_by(meeting_id=m.id, user_id=chair_user_id).first()
            if chair and VaiTro.CHU_TRI in (chair.roles or []):
                chair_hit = m
    return room_hit, chair_hit


def room_availability(start_raw, end_raw=None, exclude_meeting_id=None):
    """Phòng nào đang bận trong khung [start, end) — để form tạo/sửa họp hiện "Đang bận" ngay khi xổ danh sách
    phòng, thay vì chờ bấm Tạo mới báo trùng.
    Trả về {room_id: cuộc họp chiếm phòng (gọn)} — phòng không có trong dict là trống. Cùng luật trùng giờ với
    find_schedule_conflicts (họp chưa huỷ/kết thúc, không ghi giờ kết thúc thì tính 2 giờ)."""
    start = _parse_datetime(start_raw, "start")
    if start is None:
        raise ValueError("Thiếu thời điểm bắt đầu (start).")
    end = _parse_datetime(end_raw, "end") or (start + DEFAULT_DURATION)
    if end <= start:
        raise ValueError("Giờ kết thúc phải sau giờ bắt đầu.")
    q = Meeting.query.filter(
        Meeting.room_id.isnot(None),
        Meeting.trang_thai.notin_([TrangThaiCuocHop.DA_HUY, TrangThaiCuocHop.DA_KET_THUC]),
        Meeting.thoi_gian_bat_dau < end,
        Meeting.thoi_gian_bat_dau > start - timedelta(days=2),
    )
    if exclude_meeting_id:
        q = q.filter(Meeting.id != exclude_meeting_id)
    busy = {}
    for m in q.order_by(Meeting.thoi_gian_bat_dau).all():
        if (m.thoi_gian_ket_thuc or (m.thoi_gian_bat_dau + DEFAULT_DURATION)) <= start or m.room_id in busy:
            continue
        busy[m.room_id] = {
            "meeting_id": m.id,
            "tieu_de": m.tieu_de,
            "trang_thai": m.trang_thai,
            "thoi_gian_bat_dau": to_iso_utc(m.thoi_gian_bat_dau),
            "thoi_gian_ket_thuc": to_iso_utc(m.thoi_gian_ket_thuc or (m.thoi_gian_bat_dau + DEFAULT_DURATION)),
        }
    return busy


def assert_no_schedule_conflict(start, end, room_id=None, chair_user_id=None, exclude_meeting_id=None):
    from config import Config

    room_hit, chair_hit = find_schedule_conflicts(
        start,
        end,
        room_id=room_id,
        chair_user_id=chair_user_id if Config.CHECK_CHAIR_SCHEDULE_CONFLICT else None,
        exclude_meeting_id=exclude_meeting_id,
    )
    if room_hit:
        ten_phong = room_hit.room.ten_phong if room_hit.room else "Phòng này"
        raise AppError(
            ErrorCode.ROOM_BUSY,
            f'{ten_phong} đã có cuộc họp "{room_hit.tieu_de}" lúc {_fmt_span(room_hit)}. Chọn phòng hoặc giờ khác.',
        )
    if chair_hit:
        raise AppError(
            ErrorCode.CHAIR_BUSY,
            f'Người chủ trì đang chủ trì cuộc họp "{chair_hit.tieu_de}" lúc {_fmt_span(chair_hit)}. '
            "Chọn giờ khác hoặc người chủ trì khác.",
        )


def _chair_user_id(meeting_id):
    for p in MeetingParticipant.query.filter_by(meeting_id=meeting_id).all():
        if VaiTro.CHU_TRI in (p.roles or []):
            return p.user_id
    return None


def _ensure_role(meeting_id, user_id, role):
    """Gán `role` cho user trong cuộc họp — nếu user đã có mặt (giữ vai trò khác), CỘNG THÊM
    vai trò mới vào cùng 1 dòng thay vì bỏ qua. Cho phép 1 người vừa là THU_KY vừa là CHU_TRI
    khi họ tự tổ chức cuộc họp và tự chọn mình làm chủ trì."""
    if not user_id:
        return
    if role != VaiTro.THANH_VIEN:
        user = db.session.get(User, user_id)
        if user and user.is_guest:
            raise AppError(
                ErrorCode.GUEST_NOT_ALLOWED, "Tài khoản khách chỉ có thể tham dự cuộc họp với vai trò Thành viên."
            )
    participant = MeetingParticipant.query.filter_by(meeting_id=meeting_id, user_id=user_id).first()
    if participant:
        if role not in participant.roles:
            participant.roles = [*participant.roles, role]
        return
    db.session.add(MeetingParticipant(meeting_id=meeting_id, user_id=user_id, roles=[role]))


def enforce_creation_limits(current_user_id, data, start, end):
    """Chặn lạm dụng việc lập cuộc họp: ai được lập, tần suất, số cuộc họp còn hiệu lực, độ dài/độ xa của lịch,
    số người mời. Gọi cho cả lập mới lẫn nhân bản."""
    assert_can_organize(current_user_id)
    check_rate(f"meeting-create:{current_user_id}", Config.MEETING_CREATE_LIMIT_PER_HOUR, 3600)

    active = Meeting.query.filter(
        Meeting.created_by == current_user_id,
        Meeting.trang_thai.notin_([TrangThaiCuocHop.DA_HUY, TrangThaiCuocHop.DA_KET_THUC]),
    ).count()
    if active >= Config.MAX_ACTIVE_MEETINGS_PER_USER:
        raise ValueError(
            f"Bạn đang có {active} cuộc họp chưa kết thúc (tối đa {Config.MAX_ACTIVE_MEETINGS_PER_USER}). "
            "Hãy huỷ hoặc kết thúc bớt trước khi lập thêm."
        )
    if len(str(data.get("tieu_de") or "")) > 200:
        raise ValueError("Tiêu đề tối đa 200 ký tự.")
    if len(str(data.get("dia_diem") or "")) > 255:
        raise ValueError("Địa điểm tối đa 255 ký tự.")
    if start and start > datetime.utcnow() + timedelta(days=Config.MAX_BOOK_AHEAD_DAYS):
        raise ValueError(f"Chỉ đặt lịch trước tối đa {Config.MAX_BOOK_AHEAD_DAYS} ngày.")
    if start and end and end - start > timedelta(hours=Config.MAX_MEETING_HOURS):
        raise ValueError(f"Một cuộc họp dài tối đa {Config.MAX_MEETING_HOURS} giờ.")
    invited = {
        int(u)
        for key in ("thu_ky_user_ids", "thanh_vien_user_ids", "don_vi_tham_van_user_ids")
        for u in (data.get(key) or [])
        if u
    }
    if data.get("chu_tri_user_id"):
        invited.add(int(data["chu_tri_user_id"]))
    if len(invited) > Config.MAX_PARTICIPANTS_PER_MEETING:
        raise ValueError(f"Một cuộc họp mời tối đa {Config.MAX_PARTICIPANTS_PER_MEETING} người.")


def create_meeting(data, current_user_id):
    tieu_de = data.get("tieu_de")
    thoi_gian_bat_dau = data.get("thoi_gian_bat_dau")
    chu_tri_user_id = data.get("chu_tri_user_id")

    if not tieu_de:
        raise ValueError("tieu_de là bắt buộc.")
    if not thoi_gian_bat_dau:
        raise ValueError("thoi_gian_bat_dau là bắt buộc.")
    if not chu_tri_user_id:
        raise ValueError("chu_tri_user_id là bắt buộc.")
    # Mỗi cuộc họp đúng một Thư ký (services/meetingParticipant.py::SINGLE_ROLES) — bỏ trống = người tạo
    if len({uid for uid in (data.get("thu_ky_user_ids") or []) if uid}) > 1:
        raise ValueError("Mỗi cuộc họp chỉ có một Thư ký.")

    loai_cuoc_hop = data.get("loai_cuoc_hop", LoaiCuocHop.KHONG_BIEU_QUYET)
    if loai_cuoc_hop not in LoaiCuocHop.ALL:
        raise ValueError("loai_cuoc_hop không hợp lệ.")

    start = _parse_datetime(thoi_gian_bat_dau, "thoi_gian_bat_dau")
    end = _parse_datetime(data.get("thoi_gian_ket_thuc"), "thoi_gian_ket_thuc")
    _validate_time_range(start, end)
    enforce_creation_limits(current_user_id, data, start, end)
    # Họp không có tài liệu (trao đổi, giao ban...): không đặt hạn tài liệu, lập xong gửi thư mời luôn.
    khong_co_tai_lieu = bool(data.get("khong_co_tai_lieu"))
    if khong_co_tai_lieu:
        han_nop = han_duyet = None
    else:
        # Hạn tài liệu: Thư ký tự đặt lúc lập, không thì lấy mặc định theo cấu hình (documentDeadline.py)
        han_nop = _parse_datetime(data.get("han_nop_tai_lieu"), "han_nop_tai_lieu")
        han_duyet = _parse_datetime(data.get("han_duyet_tai_lieu"), "han_duyet_tai_lieu")
        if han_nop is None and han_duyet is None:
            han_nop, han_duyet = default_deadlines(start)
        validate_deadlines(han_nop, han_duyet, start)
    assert_no_schedule_conflict(start, end, room_id=data.get("room_id"), chair_user_id=chu_tri_user_id)

    try:
        meeting = Meeting(
            tieu_de=tieu_de,
            thoi_gian_bat_dau=start,
            han_nop_tai_lieu=han_nop,
            han_duyet_tai_lieu=han_duyet,
            thoi_gian_ket_thuc=end,
            dia_diem=data.get("dia_diem"),
            room_id=data.get("room_id"),
            loai_cuoc_hop=loai_cuoc_hop,
            trang_thai=TrangThaiCuocHop.DANG_CHUAN_BI_TAI_LIEU,
            created_by=current_user_id,
        )
        db.session.add(meeting)
        db.session.flush()  # cần meeting.id trước khi tạo participant

        _ensure_role(meeting.id, chu_tri_user_id, VaiTro.CHU_TRI)

        # Thư ký: mặc định là người tạo, nhưng có thể bổ nhiệm người khác ngay lúc lập cuộc họp.
        # Khi giao cho người khác, người tạo vẫn phải nằm trong danh sách tham dự — meetings_query
        # _for_user() lọc theo participant, không theo created_by, nên bỏ hẳn ra là họ mất luôn
        # cuộc họp vừa lập khỏi màn hình của mình.
        thu_ky_user_ids = [uid for uid in (data.get("thu_ky_user_ids") or []) if uid]
        if thu_ky_user_ids:
            for user_id in thu_ky_user_ids:
                _ensure_role(meeting.id, user_id, VaiTro.THU_KY)
            if current_user_id not in thu_ky_user_ids and current_user_id != chu_tri_user_id:
                _ensure_role(meeting.id, current_user_id, VaiTro.THANH_VIEN)
        else:
            _ensure_role(meeting.id, current_user_id, VaiTro.THU_KY)

        for user_id in data.get("thanh_vien_user_ids") or []:
            _ensure_role(meeting.id, user_id, VaiTro.THANH_VIEN)

        for user_id in data.get("don_vi_tham_van_user_ids") or []:
            _ensure_role(meeting.id, user_id, VaiTro.DON_VI_THAM_VAN)

        db.session.commit()
    except ValueError:
        db.session.rollback()
        raise
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi tạo cuộc họp: {str(e)}")

    if khong_co_tai_lieu:
        from app.services.notification import send_meeting_invitations  # import muộn: notification → meeting

        send_meeting_invitations(meeting.id)  # → Đã lên lịch
    return meeting


def clone_meeting(meeting_id, data, current_user_id):
    """Nhân bản cuộc họp — họp định kỳ (giao ban tuần, họp chuyên môn
    tháng) khỏi phải nhập lại người tham dự và chương trình. Chép: tiêu đề, phòng/địa điểm, loại cuộc
    họp, người tham dự kèm vai trò, chương trình họp. KHÔNG chép: tài liệu, biểu quyết, ghi âm, biên
    bản, điểm danh, phản hồi thư mời — cuộc họp mới bắt đầu lại từ "Đang chuẩn bị tài liệu".

    `thoi_gian_bat_dau` bắt buộc (giờ của cuộc họp mới); không gửi giờ kết thúc thì giữ thời lượng cũ."""
    source = get_meeting_by_id(meeting_id)
    assert_role(meeting_id, current_user_id, [VaiTro.THU_KY, VaiTro.CHU_TRI])

    start = _parse_datetime(data.get("thoi_gian_bat_dau"), "thoi_gian_bat_dau")
    if start is None:
        raise ValueError("thoi_gian_bat_dau là bắt buộc.")
    if "thoi_gian_ket_thuc" in data:
        end = _parse_datetime(data.get("thoi_gian_ket_thuc"), "thoi_gian_ket_thuc")
    elif source.thoi_gian_ket_thuc:
        end = start + (source.thoi_gian_ket_thuc - source.thoi_gian_bat_dau)
    else:
        end = None
    _validate_time_range(start, end)
    enforce_creation_limits(current_user_id, {"tieu_de": data.get("tieu_de")}, start, end)
    room_id = data["room_id"] if "room_id" in data else source.room_id
    assert_no_schedule_conflict(start, end, room_id=room_id, chair_user_id=_chair_user_id(meeting_id))
    han_nop, han_duyet = default_deadlines(start)

    try:
        meeting = Meeting(
            tieu_de=(data.get("tieu_de") or "").strip() or source.tieu_de,
            thoi_gian_bat_dau=start,
            thoi_gian_ket_thuc=end,
            han_nop_tai_lieu=han_nop,
            han_duyet_tai_lieu=han_duyet,
            dia_diem=source.dia_diem,
            room_id=room_id,
            loai_cuoc_hop=source.loai_cuoc_hop,
            trang_thai=TrangThaiCuocHop.DANG_CHUAN_BI_TAI_LIEU,
            created_by=current_user_id,
        )
        db.session.add(meeting)
        db.session.flush()

        for p in MeetingParticipant.query.filter_by(meeting_id=meeting_id).all():
            # Hỗ trợ điều hành là quyền TẠM do Chủ trì gán trong một buổi — không mang sang buổi sau.
            roles = [r for r in (p.roles or []) if r != VaiTro.HO_TRO_DIEU_HANH] or [VaiTro.THANH_VIEN]
            db.session.add(MeetingParticipant(meeting_id=meeting.id, user_id=p.user_id, roles=roles))

        for item in sorted(source.agenda_items, key=lambda a: a.thu_tu):
            db.session.add(
                AgendaItem(
                    meeting_id=meeting.id,
                    thu_tu=item.thu_tu,
                    tieu_de=item.tieu_de,
                    mo_ta=item.mo_ta,
                    thoi_luong_phut=item.thoi_luong_phut,
                    nguoi_trinh_bay_user_id=item.nguoi_trinh_bay_user_id,
                )
            )

        if room_id:
            _sync_seating_chart_with_room(meeting.id, room_id)
        db.session.commit()
        return meeting
    except ValueError:
        db.session.rollback()
        raise
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi nhân bản cuộc họp: {str(e)}")


def get_meeting_by_id(meeting_id):
    meeting = db.session.get(Meeting, meeting_id)
    if not meeting:
        raise AppError(ErrorCode.MEETING_NOT_FOUND, "Không tìm thấy cuộc họp.")
    return meeting


def get_meeting_for_user(meeting_id, current_user_id):
    """Dùng cho GET /meetings/<id> — chỉ participant của cuộc họp mới xem được (không phải bất
    kỳ ai đã đăng nhập). Các service khác vẫn dùng get_meeting_by_id() trần vì đã tự kiểm tra
    quyền qua assert_role() ngay sau đó."""
    meeting = get_meeting_by_id(meeting_id)
    assert_participant(meeting_id, current_user_id)
    return meeting


def meetings_query_for_user(user_id, status=None, from_dt=None, to_dt=None):
    """Query cuộc họp user tham dự, mới nhất trước. Bộ lọc tuỳ chọn:
    - status: 1 trạng thái hoặc nhiều trạng thái cách nhau dấu phẩy (vd "DA_LEN_LICH,DANG_DIEN_RA")
    - from_dt/to_dt: khoảng thời gian bắt đầu (naive UTC — xem _parse_datetime)"""
    query = (
        Meeting.query.join(MeetingParticipant, Meeting.id == MeetingParticipant.meeting_id)
        .filter(MeetingParticipant.user_id == user_id)
    )
    if status:
        statuses = [s.strip() for s in status.split(",") if s.strip()]
        unknown = [s for s in statuses if s not in TrangThaiCuocHop.ALL]
        if unknown:
            raise ValueError(f"status không hợp lệ: {', '.join(unknown)}")
        query = query.filter(Meeting.trang_thai.in_(statuses))
    if from_dt:
        query = query.filter(Meeting.thoi_gian_bat_dau >= from_dt)
    if to_dt:
        query = query.filter(Meeting.thoi_gian_bat_dau <= to_dt)
    return query.order_by(Meeting.thoi_gian_bat_dau.desc(), Meeting.id.desc())


def list_meetings_for_user(user_id):
    return meetings_query_for_user(user_id).all()


def _sync_seating_chart_with_room(meeting_id, room_id):
    """Khi đổi phòng cho cuộc họp, nạp lại seat_layout mặc định của phòng mới vào sơ đồ chỗ ngồi
    đã tồn tại của cuộc họp — CHỈ khi sơ đồ đó chưa có ghế nào (Thư ký chưa tự thiết kế riêng),
    tránh ghi đè công sức đã làm. Nếu cuộc họp chưa có SeatingChart thì không cần làm gì: lần đầu
    truy cập tab sơ đồ, get_or_create_chart() (services/seatingChart.py) sẽ tự nạp từ phòng."""
    chart = SeatingChart.query.filter_by(meeting_id=meeting_id).first()
    if not chart or (chart.layout and chart.layout.get("seats")):
        return
    room = db.session.get(Room, room_id)
    if room and room.seat_layout:
        chart.layout = room.seat_layout


def update_meeting(meeting_id, data, current_user_id):
    meeting = get_meeting_by_id(meeting_id)
    assert_role(meeting_id, current_user_id, [VaiTro.THU_KY])

    if meeting.trang_thai in (TrangThaiCuocHop.DA_HUY, TrangThaiCuocHop.DA_KET_THUC):
        raise ValueError("Cuộc họp đã huỷ hoặc đã kết thúc, không thể chỉnh sửa.")

    from app.helpers.EmailTemplate import fmt_vn  # import muộn: tránh vòng import
    from app.scheduler.reminder_scheduler import reset_meeting_reminders

    def _place():
        return meeting.room.ten_phong if meeting.room else meeting.dia_diem

    before = {
        "Giờ bắt đầu": fmt_vn(meeting.thoi_gian_bat_dau),
        "Giờ kết thúc": fmt_vn(meeting.thoi_gian_ket_thuc),
        "Địa điểm": _place(),
    }

    try:
        if "tieu_de" in data:
            meeting.tieu_de = data["tieu_de"]
        if "thoi_gian_bat_dau" in data:
            new_start = _parse_datetime(data["thoi_gian_bat_dau"], "thoi_gian_bat_dau")
            if new_start is None:
                raise ValueError("thoi_gian_bat_dau là bắt buộc.")
            old_start = meeting.thoi_gian_bat_dau
            # Dời giờ họp ⇒ hạn tài liệu dời theo (giữ nguyên số giờ trước giờ họp). Đổi hạn thì phải
            # qua Chủ trì gia hạn (POST /meetings/<id>/document-deadlines), không sửa ở đây.
            shift_deadlines(meeting, old_start, new_start)
            # Không gửi giờ kết thúc mới thì giữ nguyên thời lượng cuộc họp.
            if "thoi_gian_ket_thuc" not in data and meeting.thoi_gian_ket_thuc and old_start:
                meeting.thoi_gian_ket_thuc += new_start - old_start
            meeting.thoi_gian_bat_dau = new_start
        if "thoi_gian_ket_thuc" in data:
            meeting.thoi_gian_ket_thuc = _parse_datetime(data["thoi_gian_ket_thuc"], "thoi_gian_ket_thuc")
        _validate_time_range(meeting.thoi_gian_bat_dau, meeting.thoi_gian_ket_thuc)
        schedule_changed = "thoi_gian_bat_dau" in data or "thoi_gian_ket_thuc" in data
        if schedule_changed or ("room_id" in data and data["room_id"] != meeting.room_id):
            assert_no_schedule_conflict(
                meeting.thoi_gian_bat_dau,
                meeting.thoi_gian_ket_thuc,
                room_id=data["room_id"] if "room_id" in data else meeting.room_id,
                chair_user_id=_chair_user_id(meeting_id) if schedule_changed else None,
                exclude_meeting_id=meeting_id,
            )
        if fmt_vn(meeting.thoi_gian_bat_dau) != before["Giờ bắt đầu"]:
            reset_meeting_reminders(meeting)
        if "dia_diem" in data:
            meeting.dia_diem = data["dia_diem"]
        if "ai_meeting_id" in data:
            value = (data["ai_meeting_id"] or "").strip()
            if len(value) > 100:
                raise ValueError("ai_meeting_id tối đa 100 ký tự.")
            meeting.ai_meeting_id = value or None
        if "room_id" in data:
            new_room_id = data["room_id"]
            room_changed = new_room_id != meeting.room_id
            meeting.room_id = new_room_id
            if room_changed and new_room_id:
                _sync_seating_chart_with_room(meeting_id, new_room_id)

        db.session.commit()
    except ValueError:
        db.session.rollback()
        raise
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi cập nhật cuộc họp: {str(e)}")

    db.session.refresh(meeting)
    after = {
        "Giờ bắt đầu": fmt_vn(meeting.thoi_gian_bat_dau),
        "Giờ kết thúc": fmt_vn(meeting.thoi_gian_ket_thuc),
        "Địa điểm": _place(),
    }
    changes = [(k, before[k], after[k]) for k in before if before[k] != after[k]]
    if changes:
        from app.services.meetingMail import notify_meeting_changed

        notify_meeting_changed(meeting, changes)
    return meeting


def start_meeting(meeting_id, current_user_id):
    """Chủ trì hoặc Thư ký bắt đầu cuộc họp — DA_LEN_LICH -> DANG_DIEN_RA. Đây là bước còn thiếu
    trước đây: không có cách nào khác để cuộc họp vào trạng thái DANG_DIEN_RA cả, khiến các tab chỉ
    hiện lúc họp (Điểm danh/Trong cuộc họp/Biểu quyết/Ghi âm — xem MeetingDetailPage.tsx) không bao
    giờ hiện ra được."""
    meeting = get_meeting_by_id(meeting_id)
    assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI, VaiTro.THU_KY])

    if meeting.trang_thai == TrangThaiCuocHop.DANG_CHUAN_BI_TAI_LIEU:
        raise AppError(
            ErrorCode.INVALID_STATE,
            "Tài liệu cuộc họp chưa được duyệt xong nên chưa thể bắt đầu. Chủ trì cần chốt toàn bộ "
            "tài liệu (gia hạn nếu đã quá hạn duyệt).",
        )
    if meeting.trang_thai != TrangThaiCuocHop.DA_LEN_LICH:
        raise ValueError(f"Cuộc họp đang ở trạng thái {meeting.trang_thai}, không thể bắt đầu.")
    # Lưới an toàn: thư mời chỉ gửi khi mọi tài liệu đã chốt, nhưng vẫn kiểm tra lại lúc bắt đầu.
    if any(d.trang_thai != TrangThaiTaiLieu.DA_CHOT for d in meeting.documents):
        raise AppError(ErrorCode.INVALID_STATE, "Còn tài liệu chưa được chốt, chưa thể bắt đầu cuộc họp.")

    try:
        meeting.trang_thai = TrangThaiCuocHop.DANG_DIEN_RA
        meeting.bat_dau_thuc_te = datetime.now(timezone.utc).replace(tzinfo=None)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi bắt đầu cuộc họp: {str(e)}")

    # Chốt bản sao sơ đồ chỗ ngồi của phòng cho cuộc họp này ngay lúc bắt đầu (nếu chưa có), để sau
    # này có đổi sơ đồ mặc định của phòng thì mở lại cuộc họp vẫn thấy đúng chỗ ngồi hôm đó.
    try:
        from app.services.seatingChart import get_or_create_chart  # import muộn: tránh vòng import

        get_or_create_chart(meeting_id)
    except Exception as e:
        db.session.rollback()
        logging.getLogger(__name__).error(f"Không tạo được sơ đồ chỗ ngồi cho cuộc họp {meeting_id}: {e}")
    return meeting


def end_meeting(meeting_id, current_user_id):
    """Chủ trì hoặc Thư ký kết thúc cuộc họp — DANG_DIEN_RA -> DA_KET_THUC. Độc lập với việc duyệt
    biên bản (services/meetingMinutes.py chair_review cũng chuyển sang DA_KET_THUC khi duyệt biên
    bản) — cuộc họp có thể kết thúc trước, biên bản hoàn thiện/duyệt sau đó."""
    meeting = get_meeting_by_id(meeting_id)
    assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI, VaiTro.THU_KY])

    if meeting.trang_thai != TrangThaiCuocHop.DANG_DIEN_RA:
        raise ValueError(f"Cuộc họp đang ở trạng thái {meeting.trang_thai}, không thể kết thúc.")

    try:
        meeting.trang_thai = TrangThaiCuocHop.DA_KET_THUC
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi kết thúc cuộc họp: {str(e)}")

    from app.services.aiMeeting import prepare_minutes  # import muộn: aiMeeting → meeting

    prepare_minutes(meeting)
    return meeting


def cancel_meeting(meeting_id, current_user_id):
    meeting = get_meeting_by_id(meeting_id)
    # Quản trị huỷ được cuộc họp của bất kỳ ai: gỡ ngay cuộc họp rác/giữ chỗ phòng bất thường.
    if not is_room_admin(current_user_id):
        assert_role(meeting_id, current_user_id, [VaiTro.THU_KY, VaiTro.CHU_TRI])

    if meeting.trang_thai in (TrangThaiCuocHop.DA_HUY, TrangThaiCuocHop.DA_KET_THUC):
        raise ValueError("Cuộc họp đã huỷ hoặc đã kết thúc rồi.")

    previous_status = meeting.trang_thai
    try:
        meeting.trang_thai = TrangThaiCuocHop.DA_HUY
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi huỷ cuộc họp: {str(e)}")

    from app.services.meetingMail import notify_meeting_cancelled  # import muộn: tránh vòng import

    notify_meeting_cancelled(meeting, previous_status)
    return meeting


def send_invitations_without_documents(meeting_id, current_user_id):
    """Cuộc họp KHÔNG có tài liệu (họp trao đổi, giao ban...): bình thường thư mời tự gửi khi mọi tài liệu đã
    chốt, nhưng không có tài liệu thì không bao giờ có lúc "chốt xong" → kẹt ở Đang chuẩn bị tài liệu, không bắt
    đầu được. Cho Thư ký / Chủ trì gửi thư mời ngay (→ Đã lên lịch). Đã có tài liệu thì vẫn phải chốt như cũ."""
    meeting = get_meeting_by_id(meeting_id)
    assert_role(meeting_id, current_user_id, [VaiTro.THU_KY, VaiTro.CHU_TRI])
    if meeting.trang_thai != TrangThaiCuocHop.DANG_CHUAN_BI_TAI_LIEU:
        raise AppError(ErrorCode.INVALID_STATE, "Cuộc họp không còn ở bước chuẩn bị tài liệu (thư mời đã được gửi).")
    if meeting.documents:
        raise AppError(
            ErrorCode.INVALID_STATE,
            "Cuộc họp đã có tài liệu: thư mời sẽ tự gửi khi mọi tài liệu được chốt.",
        )
    from app.services.notification import send_meeting_invitations  # import muộn: notification → meeting

    send_meeting_invitations(meeting_id)
    return get_meeting_by_id(meeting_id)
