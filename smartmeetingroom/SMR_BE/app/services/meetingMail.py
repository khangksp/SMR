"""Email + thông báo trong chuông + đẩy xuống điện thoại (push) cho các sự kiện của cuộc họp.

Mỗi hàm ở đây gọi SAU KHI đã commit thay đổi chính (thư gửi nền, lỗi gửi thư không được làm hỏng
thao tác của người dùng). Thông báo trong chuông (Notification) được tạo và commit ngay tại đây; push
gửi tới đúng những người nhận chuông (services/push.py — chưa cấu hình Firebase thì bỏ qua).

| Sự kiện                         | Người nhận                                   |
|---------------------------------|----------------------------------------------|
| Nhắc lịch (1 ngày, 30 phút)     | Ai chưa từ chối                              |
| Cuộc họp bắt đầu                | Ai chưa điểm danh, chưa từ chối              |
| Đổi giờ / địa điểm              | Mọi người (khi thư mời đã gửi)               |
| Huỷ họp                         | Mọi người (khi thư mời đã gửi)               |
| Tài liệu chờ duyệt / cần góp ý / bị trả lại / có góp ý | Đúng người phải xử lý |
| Sắp hết hạn duyệt, đã gia hạn   | Chủ trì + Thư ký                             |
| Thư ký gửi duyệt biên bản       | Chủ trì                                      |
| Chủ trì trả lại biên bản        | Thư ký                                       |
"""

from app.extensions import socketio
from app.helpers.EmailHelper import send_email_async
from app.helpers.EmailTemplate import fmt_vn, meeting_url, poll_url, render_email
from app.helpers.QRTokenHelper import pass_qr_png
from app.helpers.SocketRoomHelper import user_room_name
from app.helpers.logger import setup_logger
from app.models import db
from app.models.MeetingParticipant import MeetingParticipant
from app.models.Notification import Notification
from app.models.enums import (
    HinhThucThamDu,
    LoaiThongBao,
    TrangThaiCuocHop,
    TrangThaiDiemDanh,
    TrangThaiMoiHop,
    VaiTro,
)

logger = setup_logger()

VAI_TRO_LABEL = {
    VaiTro.CHU_TRI: "Chủ trì",
    VaiTro.THU_KY: "Thư ký",
    VaiTro.DON_VI_THAM_VAN: "Đơn vị tham vấn",
    VaiTro.THANH_VIEN: "Thành viên",
    VaiTro.HO_TRO_DIEU_HANH: "Hỗ trợ điều hành",
}


def _participants(meeting_id, roles=None, exclude_declined=False):
    q = MeetingParticipant.query.filter_by(meeting_id=meeting_id)
    out = []
    for p in q.all():
        if roles and not any(r in (p.roles or []) for r in roles):
            continue
        if exclude_declined and p.invite_status == TrangThaiMoiHop.TU_CHOI:
            continue
        out.append(p)
    return out


def _chair_name(meeting):
    for p in meeting.participants:
        if VaiTro.CHU_TRI in (p.roles or []) and p.user:
            return p.user.ho_va_ten
    return None


def _place(meeting):
    if meeting.room:
        return meeting.room.ten_phong
    return meeting.dia_diem


def _meeting_rows(meeting, participant=None, extra=None):
    rows = [
        ("Cuộc họp", meeting.tieu_de),
        ("Bắt đầu", fmt_vn(meeting.thoi_gian_bat_dau)),
        ("Kết thúc", fmt_vn(meeting.thoi_gian_ket_thuc)),
        ("Địa điểm", _place(meeting)),
        ("Chủ trì", _chair_name(meeting)),
    ]
    if participant:
        rows.append(("Vai trò của bạn", ", ".join(VAI_TRO_LABEL.get(r, r) for r in (participant.roles or []))))
        if participant.hinh_thuc_tham_du == HinhThucThamDu.TRUC_TUYEN:
            rows.append(("Hình thức", "Trực tuyến"))
    rows += list(extra or [])
    return rows


# Tiêu đề thông báo đẩy theo loại (nội dung push = nội dung trong chuông, đã có tên cuộc họp)
PUSH_TITLE = {
    LoaiThongBao.NHAC_LICH: "Nhắc lịch họp",
    LoaiThongBao.BAT_DAU_HOP: "Cuộc họp đã bắt đầu",
    LoaiThongBao.THAY_DOI_LICH: "Lịch họp thay đổi",
    LoaiThongBao.HUY_HOP: "Cuộc họp bị huỷ",
    LoaiThongBao.TAI_LIEU: "Tài liệu cuộc họp",
    LoaiThongBao.BIEN_BAN_DUYET: "Biên bản cuộc họp",
    LoaiThongBao.LAY_Y_KIEN: "Lấy ý kiến",
}


def _push(user_ids, title, body, data):
    """Đẩy xuống điện thoại (FCM, chạy nền). Chưa cấu hình Firebase thì bỏ qua; lỗi chỉ ghi log."""
    try:
        from app.services.push import push_to_users  # import muộn: push -> models, tránh vòng import

        push_to_users(user_ids, title, body, data)
    except Exception as e:
        logger.error(f"Không gửi được push '{title}': {e}")


def _notify(participants, meeting, loai, noi_dung, subject, build_email, push_title=None):
    """Tạo thông báo trong chuông + gửi email + đẩy xuống điện thoại cho từng người. `build_email(p)`
    trả về (html, text) — hoặc (html, text, images) khi thư có ảnh nhúng — riêng cho người đó (vai trò,
    hình thức khác nhau). Push: tiêu đề `push_title` (mặc định theo loại), nội dung là `noi_dung`."""
    targets = [p for p in participants if p.user]
    if not targets:
        return 0
    try:
        for p in targets:
            db.session.add(Notification(user_id=p.user_id, meeting_id=meeting.id, loai=loai, noi_dung=noi_dung))
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        logger.error(f"Không tạo được thông báo {loai} cho cuộc họp {meeting.id}: {e}")
        return 0

    for p in targets:
        html, text, *images = build_email(p)
        send_email_async(subject, [p.user.email], text, html, images[0] if images else None)
        socketio.emit("notification_created", {"meeting_id": meeting.id, "loai": loai}, room=user_room_name(p.user_id))
    _push(
        [p.user_id for p in targets],
        push_title or PUSH_TITLE.get(loai, subject),
        noi_dung,
        {"type": loai, "meeting_id": meeting.id},
    )
    return len(targets)


# ---------------------------------------------------------------- thư mời

PASS_CID = "the-diem-danh"


def _pass_card(meeting, participant):
    """Thẻ điểm danh riêng của người này (mã QR, helpers/QRTokenHelper.py) → (tham số qr cho
    render_email, ảnh nhúng). Lỗi tạo ảnh thì thư vẫn đi, chỉ thiếu thẻ."""
    try:
        png = pass_qr_png(meeting.id, participant.user_id)
    except Exception as e:
        logger.error(f"Không tạo được thẻ điểm danh cho user {participant.user_id} cuộc họp {meeting.id}: {e}")
        return None, None
    caption = (
        "Đến phòng họp, đưa mã này cho Thư ký (hoặc người hỗ trợ) quét bằng app để điểm danh có mặt — "
        "không cần tự thao tác. Mã là của riêng bạn, vui lòng không chuyển cho người khác."
    )
    return (PASS_CID, caption), [(PASS_CID, png)]


def invitation_email(meeting, participant):
    """Thư mời họp — dùng cho cả thư mời hàng loạt lẫn thư mời gửi riêng người được thêm sau.
    Trả về (html, text, images): kèm thẻ điểm danh QR riêng của người nhận."""
    from app.services.invitation import _vn, fill, get_template, when_text  # import muộn: invitation -> models

    qr, images = _pass_card(meeting, participant)
    # Tiêu đề, câu mời, ghi chú theo mẫu thư mời quản trị viên đặt (khu quản trị → Mẫu thư mời).
    tpl = get_template()
    values = {
        "tieu_de": meeting.tieu_de,
        "thoi_gian": when_text(_vn(meeting.thoi_gian_bat_dau), _vn(meeting.thoi_gian_ket_thuc)),
        "dia_diem": _place(meeting),
        "chu_tri": _chair_name(meeting),
    }
    # Thư mời chỉ đi khi tài liệu đã chốt hết, nên không ghi hạn tài liệu ở đây.
    html, text = render_email(
        tpl["tieu_de_thu"],
        fill(tpl["loi_moi_thu"], values)
        + " Vui lòng mở cuộc họp để xác nhận tham dự trực tiếp, trực tuyến hoặc khai báo vắng mặt.",
        _meeting_rows(meeting, participant),
        # Trước giờ họp link này dừng ở Tổng quan để phản hồi; họp đã bắt đầu thì vào thẳng phòng họp.
        cta=("Mở cuộc họp để phản hồi", meeting_url(meeting.id, "in-meeting")),
        note=tpl["ghi_chu_thu"] or None,
        qr=qr,
    )
    return html, text, images


# ---------------------------------------------------------------- nhắc lịch, bắt đầu

def _human_minutes(minutes):
    """Thời gian còn lại, làm tròn kiểu người nói: "1 ngày", "3 giờ", "28 phút"."""
    if minutes >= 1380:  # từ 23 giờ trở lên gọi là ngày
        return f"{max(1, round(minutes / 1440))} ngày"
    if minutes >= 60:
        return f"{round(minutes / 60)} giờ"
    return f"{max(1, minutes)} phút"


def send_meeting_reminder(meeting, minutes_before):
    when = _human_minutes(minutes_before)
    participants = _participants(meeting.id, exclude_declined=True)

    def build(p):
        # Nhắc lịch là lúc người ta sắp đi họp — gửi lại thẻ điểm danh cho khỏi phải lục thư mời cũ.
        # Người đã chọn dự trực tuyến thì điểm danh trên web/app, không cần thẻ.
        qr, images = (None, None) if p.hinh_thuc_tham_du == HinhThucThamDu.TRUC_TUYEN else _pass_card(meeting, p)
        html, text = render_email(
            f"Còn {when} nữa là tới giờ họp",
            f'Nhắc bạn cuộc họp "{meeting.tieu_de}" sắp diễn ra.'
            + (" Bạn chưa phản hồi thư mời — vui lòng xác nhận tham dự." if p.invite_status == TrangThaiMoiHop.CHO_PHAN_HOI else ""),
            _meeting_rows(meeting, p),
            cta=("Mở cuộc họp", meeting_url(meeting.id, "in-meeting")),
            qr=qr,
        )
        return html, text, images

    return _notify(
        participants,
        meeting,
        LoaiThongBao.NHAC_LICH,
        f'Còn {when} nữa là tới cuộc họp "{meeting.tieu_de}".',
        f"Nhắc lịch: còn {when} tới cuộc họp {meeting.tieu_de}",
        build,
    )


# ---------------------------------------------------------------- điểm danh

# Cách được điểm danh — để thư nói rõ (người dự hay quên đã quét thẻ chưa, hoặc được điểm danh hộ).
CACH_DIEM_DANH = {
    "QUET_THE": "Thư ký quét thẻ điểm danh của bạn tại phòng họp",
    "DIEM_DANH_HO": "Được điểm danh hộ",
    "TU_DIEM_DANH": "Bạn tự điểm danh",
    "TRUC_TUYEN": "Tự điểm danh khi bạn vào phòng họp trực tuyến",
}


def notify_checked_in(meeting, participants, cach, by_user_id=None):
    """Thư báo "đã điểm danh có mặt" cho từng người VỪA chuyển sang Có mặt — họp xong vẫn biết mình đã
    được điểm danh chưa, lúc mấy giờ, đến sớm/đúng giờ/trễ. Chỉ gửi email (không tạo chuông, không push:
    người dự đang ở trong cuộc họp, thêm chuông chỉ gây ồn). Lỗi gửi thư không làm hỏng việc điểm danh."""
    from app.models.enums import TrangThaiDenHop  # import muộn cho gọn phần đầu file

    who = _name(by_user_id) if by_user_id else None
    cach_text = CACH_DIEM_DANH.get(cach, "Điểm danh")
    if cach == "DIEM_DANH_HO" and who:
        cach_text = f"{who} điểm danh hộ"
    sent = 0
    for p in participants:
        if not p.user or not p.user.email:
            continue
        try:
            status, minutes = p.arrival()
            den = {
                TrangThaiDenHop.SOM: f"Đến sớm {minutes} phút" if minutes else "Đúng giờ",
                TrangThaiDenHop.DUNG_GIO: "Đúng giờ",
                TrangThaiDenHop.TRE: f"Đến trễ {minutes} phút",
            }.get(status)
            hinh_thuc = "Trực tuyến" if p.hinh_thuc_tham_du == HinhThucThamDu.TRUC_TUYEN else "Tại phòng họp"
            html, text = render_email(
                "Bạn đã được điểm danh",
                f'Bạn đã được ghi nhận CÓ MẶT trong cuộc họp "{meeting.tieu_de}". Thư này để bạn lưu lại, '
                "không cần làm gì thêm.",
                [
                    ("Cuộc họp", meeting.tieu_de),
                    ("Giờ điểm danh", fmt_vn(p.checked_in_at.replace(tzinfo=None)) if p.checked_in_at else None),
                    ("Giờ đến so với giờ họp", den),
                    ("Hình thức", hinh_thuc),
                    ("Cách điểm danh", cach_text),
                    ("Địa điểm", _place(meeting)),
                    ("Chủ trì", _chair_name(meeting)),
                ],
                cta=("Xem cuộc họp", meeting_url(meeting.id)),
                note="Nếu bạn không dự cuộc họp này mà vẫn nhận được thư, hãy báo lại cho Thư ký cuộc họp.",
            )
            send_email_async(f"Đã điểm danh: {meeting.tieu_de}", [p.user.email], text, html)
            sent += 1
        except Exception as e:
            logger.error(f"Không gửi được thư điểm danh cho user {p.user_id}, cuộc họp {meeting.id}: {e}")
    return sent


def notify_meeting_started(meeting):
    participants = [
        p
        for p in _participants(meeting.id, exclude_declined=True)
        if p.attendance_status == TrangThaiDiemDanh.CHUA_DIEM_DANH
    ]
    return _notify(
        participants,
        meeting,
        LoaiThongBao.BAT_DAU_HOP,
        f'Cuộc họp "{meeting.tieu_de}" đã bắt đầu — vào điểm danh.',
        f"Cuộc họp đã bắt đầu: {meeting.tieu_de}",
        lambda p: render_email(
            "Cuộc họp đã bắt đầu",
            f'Cuộc họp "{meeting.tieu_de}" vừa bắt đầu. '
            + (
                "Bấm nút bên dưới để vào họp, hệ thống tự điểm danh trực tuyến cho bạn."
                if p.hinh_thuc_tham_du == HinhThucThamDu.TRUC_TUYEN
                else "Dự tại phòng: đưa thẻ điểm danh cho Thư ký quét. Dự từ xa: bấm nút bên dưới để vào họp."
            ),
            _meeting_rows(meeting, p),
            cta=("Vào cuộc họp", meeting_url(meeting.id, "in-meeting")),
        ),
    )


# ---------------------------------------------------------------- đổi lịch, huỷ

def _invitations_sent(status):
    return status in (TrangThaiCuocHop.DA_LEN_LICH, TrangThaiCuocHop.DANG_DIEN_RA)


def notify_meeting_changed(meeting, changes):
    """`changes`: [(tên mục, giá trị cũ, giá trị mới)] — chỉ gửi khi thư mời đã đi (đã lên lịch /
    đang diễn ra); lúc còn chuẩn bị tài liệu thì người dự chưa biết gì về cuộc họp."""
    if not changes or not _invitations_sent(meeting.trang_thai):
        return 0
    summary = "; ".join(f"{k}: {old or '—'} → {new or '—'}" for k, old, new in changes)
    return _notify(
        _participants(meeting.id),
        meeting,
        LoaiThongBao.THAY_DOI_LICH,
        f'Cuộc họp "{meeting.tieu_de}" thay đổi — {summary}.',
        f"Thay đổi lịch họp: {meeting.tieu_de}",
        lambda p: render_email(
            "Lịch họp đã thay đổi",
            f'Cuộc họp "{meeting.tieu_de}" vừa được cập nhật. Thông tin mới:',
            [(f"{k} (cũ)", old or "—") for k, old, _ in changes] + _meeting_rows(meeting, p),
            cta=("Xem cuộc họp", meeting_url(meeting.id)),
            tone="warn",
        ),
    )


def notify_meeting_cancelled(meeting, previous_status):
    if not _invitations_sent(previous_status):
        return 0
    return _notify(
        _participants(meeting.id),
        meeting,
        LoaiThongBao.HUY_HOP,
        f'Cuộc họp "{meeting.tieu_de}" đã bị huỷ.',
        f"Huỷ cuộc họp: {meeting.tieu_de}",
        lambda p: render_email(
            "Cuộc họp đã bị huỷ",
            f'Cuộc họp "{meeting.tieu_de}" đã bị huỷ. Bạn không cần tham dự.',
            _meeting_rows(meeting, p),
            tone="danger",
        ),
    )


# ---------------------------------------------------------------- tài liệu

_DOC_EVENTS = {
    # trạng thái mới → (ai nhận, tiêu đề, câu mở đầu, chữ trên nút)
    "CHO_CHU_TRI_DUYET": ([VaiTro.CHU_TRI], "Có tài liệu chờ bạn duyệt", "Thư ký vừa gửi tài liệu \"{doc}\" để Chủ trì duyệt.", "Duyệt tài liệu"),
    "DANG_THAM_VAN": ([VaiTro.DON_VI_THAM_VAN], "Mời góp ý tài liệu", "Chủ trì đã duyệt sơ bộ tài liệu \"{doc}\" và mời đơn vị tham vấn góp ý.", "Gửi góp ý"),
    "DA_NHAN_GOP_Y": ([VaiTro.THU_KY], "Tài liệu đã có góp ý", "Tài liệu \"{doc}\" vừa nhận góp ý từ đơn vị tham vấn — Thư ký cần hoàn thiện.", "Hoàn thiện tài liệu"),
    "CHO_DUYET_CUOI": ([VaiTro.CHU_TRI], "Tài liệu chờ duyệt lần cuối", "Thư ký đã hoàn thiện tài liệu \"{doc}\" theo góp ý, chờ Chủ trì duyệt lần cuối.", "Duyệt lần cuối"),
    "DANG_SOAN": ([VaiTro.THU_KY], "Tài liệu bị trả về soạn lại", "Chủ trì đã trả tài liệu \"{doc}\" về soạn lại.", "Xem nhận xét"),
}


def notify_document_status(meeting, document):
    """Báo đúng người phải xử lý bước tiếp theo của tài liệu."""
    event = _DOC_EVENTS.get(document.trang_thai)
    if not event:
        return 0
    roles, title, intro, cta = event
    intro = intro.format(doc=document.tieu_de)
    extra = [("Tài liệu", document.tieu_de)]
    if document.trang_thai == "DANG_SOAN" and document.chair_comment:
        extra.append(("Lý do trả về", document.chair_comment))
    last = document.review_logs[-1] if document.review_logs else None
    if last and last.noi_dung and document.trang_thai in ("CHO_CHU_TRI_DUYET", "CHO_DUYET_CUOI", "DANG_THAM_VAN"):
        who = last.user.ho_va_ten if last.user else "Người gửi"
        extra.append((f"Lời nhắn của {who}", last.noi_dung))
    if meeting.han_duyet_tai_lieu:
        extra.append(("Hạn chốt tài liệu", fmt_vn(meeting.han_duyet_tai_lieu)))
    return _notify(
        _participants(meeting.id, roles=roles),
        meeting,
        LoaiThongBao.TAI_LIEU,
        f'{title}: "{document.tieu_de}" — cuộc họp "{meeting.tieu_de}".',
        f"{title}: {document.tieu_de}",
        lambda p: render_email(title, intro, _meeting_rows(meeting, p, extra), cta=(cta, meeting_url(meeting.id, "documents"))),
    )


def notify_review_deadline_near(meeting, pending_count):
    when = fmt_vn(meeting.han_duyet_tai_lieu)
    return _notify(
        _participants(meeting.id, roles=[VaiTro.CHU_TRI, VaiTro.THU_KY]),
        meeting,
        LoaiThongBao.TAI_LIEU,
        f'Sắp hết hạn duyệt tài liệu ({when}) — còn {pending_count} tài liệu chưa chốt.',
        f"Sắp hết hạn duyệt tài liệu: {meeting.tieu_de}",
        lambda p: render_email(
            "Sắp hết hạn duyệt tài liệu",
            f"Còn {pending_count} tài liệu chưa chốt. Quá hạn duyệt mà chưa chốt hết thì cuộc họp "
            "không bắt đầu được — Chủ trì sẽ phải gia hạn.",
            _meeting_rows(meeting, p, [("Hạn duyệt", when)]),
            cta=("Mở tài liệu", meeting_url(meeting.id, "documents")),
            tone="warn",
        ),
    )


def notify_deadlines_extended(meeting, log):
    if log.han_nop_moi is None and log.han_duyet_moi is None:
        what = [("Thời hạn", "Không giới hạn (đã bỏ hạn)")]
    else:
        what = [("Hạn nộp mới", fmt_vn(log.han_nop_moi)), ("Hạn duyệt mới", fmt_vn(log.han_duyet_moi))]
    what.append(("Lý do", log.ly_do))
    return _notify(
        _participants(meeting.id, roles=[VaiTro.THU_KY, VaiTro.DON_VI_THAM_VAN]),
        meeting,
        LoaiThongBao.TAI_LIEU,
        f'Chủ trì đã gia hạn tài liệu cuộc họp "{meeting.tieu_de}".',
        f"Gia hạn tài liệu: {meeting.tieu_de}",
        lambda p: render_email(
            "Chủ trì đã gia hạn tài liệu",
            f'Thời hạn tài liệu của cuộc họp "{meeting.tieu_de}" đã thay đổi.',
            _meeting_rows(meeting, p, what),
            cta=("Mở tài liệu", meeting_url(meeting.id, "documents")),
        ),
    )


# ---------------------------------------------------------------- duyệt biên bản

def _name(user_id):
    from app.models.User import User

    u = db.session.get(User, user_id) if user_id else None
    return u.ho_va_ten if u else None


def notify_minutes_submitted(meeting, secretary_id):
    """Thư ký gửi biên bản → Chủ trì nhận chuông + email để duyệt ngay, Thư ký không phải chờ nhắc tay."""
    who = _name(secretary_id) or "Thư ký"
    return _notify(
        _participants(meeting.id, roles=[VaiTro.CHU_TRI]),
        meeting,
        LoaiThongBao.BIEN_BAN_DUYET,
        f'{who} đã gửi biên bản cuộc họp "{meeting.tieu_de}", chờ bạn duyệt.',
        f"Biên bản chờ bạn duyệt: {meeting.tieu_de}",
        lambda p: render_email(
            "Biên bản chờ bạn duyệt",
            f'Thư ký {who} đã soạn xong biên bản cuộc họp "{meeting.tieu_de}" và gửi bạn duyệt. '
            "Duyệt xong, biên bản được công bố tới mọi người và các việc giao trong biên bản được gửi tới người nhận.",
            _meeting_rows(meeting, p, [("Người gửi", who)]),
            cta=("Xem và duyệt biên bản", meeting_url(meeting.id, "minutes")),
        ),
        push_title="Biên bản chờ bạn duyệt",
    )


def notify_minutes_returned(meeting, chair_id, open_notes=0):
    """Chủ trì trả lại biên bản → Thư ký biết để sửa và gửi lại (kèm số ghi chú Chủ trì để lại)."""
    who = _name(chair_id) or "Chủ trì"
    notes = f" kèm {open_notes} ghi chú cần sửa" if open_notes else ""
    return _notify(
        _participants(meeting.id, roles=[VaiTro.THU_KY]),
        meeting,
        LoaiThongBao.BIEN_BAN_DUYET,
        f'{who} đã trả lại biên bản cuộc họp "{meeting.tieu_de}"{notes}.' if notes
        else f'{who} đã trả lại biên bản cuộc họp "{meeting.tieu_de}" để chỉnh sửa.',
        f"Biên bản được trả lại để chỉnh sửa: {meeting.tieu_de}",
        lambda p: render_email(
            "Biên bản được trả lại",
            f'Chủ trì {who} chưa duyệt biên bản cuộc họp "{meeting.tieu_de}" và trả lại để chỉnh sửa{notes}. '
            + ("Các ghi chú nằm ngay cạnh đoạn cần sửa trên trang Soạn biên bản. " if notes else "")
            + "Sửa xong, bạn gửi duyệt lại.",
            _meeting_rows(meeting, p),
            cta=("Mở biên bản", meeting_url(meeting.id, "minutes")),
            tone="warn",
        ),
        push_title="Biên bản được trả lại để chỉnh sửa",
    )


# ---------------------------------------------------------------- lấy ý kiến ngoài cuộc họp

def notify_poll_created(poll):
    """Người được hỏi (cá nhân + trưởng các đơn vị được hỏi) và người theo dõi nhận email + chuông.
    Đơn vị chưa có trưởng thì không ai nhận thay — trang kết quả đã cảnh báo người tạo."""
    from app.models.User import User
    from app.models.enums import VaiTroLayYKien

    voters, followers = {}, set()
    for t in poll.targets:
        if t.vai_tro == VaiTroLayYKien.NGUOI_CHO_Y_KIEN:
            if t.user_id:
                voters.setdefault(t.user_id, [])
            elif t.don_vi and t.don_vi.truong_don_vi_user_id:
                voters.setdefault(t.don_vi.truong_don_vi_user_id, []).append(t.don_vi.ten_don_vi)
        elif t.user_id:
            followers.add(t.user_id)
    followers -= set(voters)

    rows = [
        ("Nội dung", poll.tieu_de),
        ("Người tạo", poll.creator.ho_va_ten if poll.creator else None),
        ("Hạn chót", fmt_vn(poll.han_chot) or "Không giới hạn"),
        ("Hình thức", "Biểu quyết mật" if poll.bi_mat else None),
    ]
    sent = 0
    pushes = {True: [], False: []}  # người được hỏi / người theo dõi
    for user_id, units in list(voters.items()) + [(u, None) for u in followers]:
        user = db.session.get(User, user_id)
        if not user:
            continue
        is_voter = units is not None
        pushes[is_voter].append(user_id)
        db.session.add(
            Notification(
                user_id=user_id,
                meeting_id=None,
                loai=LoaiThongBao.LAY_Y_KIEN,
                noi_dung=(f'Xin ý kiến: "{poll.tieu_de}".' if is_voter else f'Bạn được theo dõi nội dung "{poll.tieu_de}".'),
                du_lieu={"type": LoaiThongBao.LAY_Y_KIEN, "poll_id": poll.id},  # bấm trong chuông → mở đúng phiếu
            )
        )
        html, text = render_email(
            "Xin ý kiến của bạn" if is_voter else "Bạn được theo dõi một nội dung lấy ý kiến",
            (f'{poll.creator.ho_va_ten if poll.creator else "Một người"} xin ý kiến về "{poll.tieu_de}".'
             + (f" Bạn trả lời thay cho: {', '.join(units)}." if units else ""))
            if is_voter
            else f'Bạn được thêm làm người theo dõi nội dung "{poll.tieu_de}" — xem được nội dung và kết quả.',
            rows,
            cta=("Cho ý kiến" if is_voter else "Xem nội dung", poll_url(poll.id)),
        )
        send_email_async(
            f"Xin ý kiến: {poll.tieu_de}" if is_voter else f"Theo dõi lấy ý kiến: {poll.tieu_de}",
            [user.email],
            text,
            html,
        )
        socketio.emit("notification_created", {"loai": LoaiThongBao.LAY_Y_KIEN, "poll_id": poll.id}, room=user_room_name(user_id))
        sent += 1
    try:
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        logger.error(f"Không tạo được thông báo lấy ý kiến #{poll.id}: {e}")
    data = {"type": LoaiThongBao.LAY_Y_KIEN, "poll_id": poll.id}
    who = poll.creator.ho_va_ten if poll.creator else "Một người"
    _push(pushes[True], "Xin ý kiến của bạn", f'{who} xin ý kiến về "{poll.tieu_de}".', data)
    _push(pushes[False], PUSH_TITLE[LoaiThongBao.LAY_Y_KIEN], f'Bạn được theo dõi nội dung "{poll.tieu_de}".', data)
    return sent
