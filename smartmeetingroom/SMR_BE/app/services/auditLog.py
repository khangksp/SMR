"""Nhật ký thao tác (AuditLog) — "Nhật ký xử lý phiên họp" và "Nhật ký hệ thống".

Không rải lệnh ghi nhật ký vào từng service: một cặp hook before/after_request ghi lại MỌI lời gọi API thay đổi dữ
liệu THÀNH CÔNG có trong bảng ACTIONS dưới đây (ai, làm gì, trong cuộc họp nào, lúc nào, từ IP nào). Thêm API mới
cần ghi nhật ký = thêm một dòng vào ACTIONS.

Cố ý KHÔNG ghi: ghi chú / nét vẽ cá nhân (riêng tư), trạng thái đang đọc tài liệu, bật/tắt micro (liên tục), đọc
thông báo, đăng ký thiết bị nhận push, gia hạn phiên đăng nhập, và BỎ PHIẾU (biểu quyết / lấy ý kiến có thể là
phiếu kín — ghi giờ ai bấm bỏ phiếu cũng là lộ một phần).

Tên đối tượng (người dự, tài liệu, mục nghị sự…) đọc TRƯỚC khi API chạy (before_request), vì API xoá thì sau đó
không còn gì để đọc; API tạo mới thì lấy tên từ dữ liệu trả về.
"""

import logging
from datetime import datetime, timedelta, timezone

from flask import g, has_request_context, request
from sqlalchemy import or_

from app.models import db
from app.models.AuditLog import AuditLog
from app.models.Meeting import Meeting
from app.models.User import User

log = logging.getLogger(__name__)

NHOM = {
    "CUOC_HOP": "Cuộc họp",
    "THANH_PHAN": "Thành phần",
    "DIEM_DANH": "Điểm danh",
    "TAI_LIEU": "Tài liệu",
    "NGHI_SU": "Nghị sự",
    "PHAT_BIEU": "Phát biểu",
    "BIEU_QUYET": "Biểu quyết",
    "Y_KIEN": "Ý kiến",
    "BIEN_BAN": "Biên bản",
    "CONG_VIEC": "Công việc",
    "GHI_AM": "Ghi âm",
    "HO_TRO": "Hỗ trợ",
    "LAY_Y_KIEN": "Lấy ý kiến",
    "PHONG_HOP": "Phòng họp",
    "QUAN_TRI": "Quản trị",
    "TAI_KHOAN": "Tài khoản",
    "BAO_MAT": "Bảo mật",
}

_DIEM_DANH = {"CO_MAT": "có mặt", "VANG_MAT": "vắng mặt", "CHUA_DIEM_DANH": "chưa điểm danh"}
_HINH_THUC = {"TRUC_TIEP": "trực tiếp", "TRUC_TUYEN": "trực tuyến"}
_VAI_TRO = {
    "CHU_TRI": "Chủ trì",
    "THU_KY": "Thư ký",
    "DON_VI_THAM_VAN": "Đơn vị tham vấn",
    "THANH_VIEN": "Thành viên",
    "HO_TRO_DIEU_HANH": "Hỗ trợ điều hành",
}
_MOI_HOP = {"DA_CHAP_NHAN": "nhận tham dự", "TU_CHOI": "báo vắng"}
_CONG_VIEC = {"CHUA_LAM": "chưa làm", "DANG_LAM": "đang làm", "HOAN_THANH": "hoàn thành"}


def _json():
    return request.get_json(silent=True) or {}


def _approved(yes, no):
    return lambda: yes if _json().get("approved") else no


def _with(label, key, words):
    """Nhãn kèm giá trị lấy từ thân yêu cầu, vd "Cập nhật điểm danh (có mặt)"."""

    def make():
        value = _json().get(key)
        word = words.get(value) if isinstance(value, str) else None
        return f"{label} ({word})" if word else label

    return make


def _lock_label():
    return "Khoá điểm danh" if _json().get("locked", True) else "Mở khoá điểm danh"


def _bulk_label():
    data = _json()
    n = len(data.get("participant_ids") or [])
    word = _DIEM_DANH.get(data.get("status"), "")
    return f"Điểm danh hàng loạt {n} người" + (f" ({word})" if word else "")


def _assist_label():
    return "Giao quyền hỗ trợ điều hành" if _json().get("granted") else "Thu quyền hỗ trợ điều hành"


def _user_update_label():
    data = _json()
    if "is_active" in data:
        return "Mở khoá tài khoản" if data["is_active"] else "Khoá tài khoản"
    if "don_vi_id" in data:
        return "Đổi đơn vị của tài khoản"
    return "Cập nhật tài khoản"


def _ban_label():
    return f"Chặn IP {str(_json().get('ip') or '')[:64]}"


def _unban_label():
    return f"Gỡ chặn IP {str((request.view_args or {}).get('ip') or '')[:64]}"


def _settings_label():
    changed = getattr(g, "ops_changed_labels", None) or []
    if not changed:
        return "Lưu cài đặt sao lưu (không đổi gì)"
    more = f" và {len(changed) - 5} mục khác" if len(changed) > 5 else ""
    return "Đổi cài đặt sao lưu: " + "; ".join(changed[:5]) + more


def _named(verb, key="name"):
    """Nhãn kèm tham số trên đường dẫn, vd "Xoá bản sao lưu smr_db_20261207_0200.sql.gz"."""

    def make():
        return f"{verb} {str((request.view_args or {}).get(key) or '')[:120]}".strip()

    return make


def _role_label(verb):
    def make():
        role = (request.view_args or {}).get("role")
        return f"{verb} {_VAI_TRO.get(role, role or 'vai trò')}"

    return make


# endpoint → (nhóm, nhãn hoặc hàm tạo nhãn, số phút gộp trùng — cùng người, cùng thao tác, cùng cuộc họp trong
# khoảng này thì chỉ ghi một lần: lưu nháp tự động, tự điểm danh trực tuyến mỗi lần mở trang…)
ACTIONS = {
    # Tài khoản / quản trị
    "auth.google_login_route": ("TAI_KHOAN", "Đăng nhập", None),
    "auth.logout_route": ("TAI_KHOAN", "Đăng xuất", None),
    "auth.update_me": ("TAI_KHOAN", "Cập nhật thông tin cá nhân", None),
    "user.invite_route": ("TAI_KHOAN", "Mời người dùng mới", None),
    "admin.add_admin_route": ("QUAN_TRI", "Cấp quyền quản trị", None),
    "admin.remove_admin_route": ("QUAN_TRI", "Gỡ quyền quản trị", None),
    "admin.set_unit_head_route": ("QUAN_TRI", "Đổi trưởng đơn vị", None),
    "admin.update_user_route": ("QUAN_TRI", _user_update_label, None),
    "admin.create_don_vi_route": ("QUAN_TRI", "Thêm đơn vị", None),
    "admin.update_don_vi_route": ("QUAN_TRI", "Sửa đơn vị", None),
    "admin.delete_don_vi_route": ("QUAN_TRI", "Xoá đơn vị", None),
    "admin.save_invitation_template_route": ("QUAN_TRI", "Sửa mẫu thư mời", None),
    "security.ban_route": ("BAO_MAT", _ban_label, None),
    "security.unban_route": ("BAO_MAT", _unban_label, None),
    "security.push_subscribe_route": ("BAO_MAT", "Bật thông báo đẩy bảo mật trên một trình duyệt", 10),
    "security.push_unsubscribe_route": ("BAO_MAT", "Tắt thông báo đẩy bảo mật trên một trình duyệt", None),
    "security.settings_update_route": ("QUAN_TRI", _settings_label, None),
    "security.settings_reset_route": ("QUAN_TRI", lambda: _settings_label().replace("Đổi", "Đặt lại", 1), None),
    "ops.backup_run_route": ("QUAN_TRI", "Yêu cầu sao lưu CSDL ngay", None),
    "ops.backup_delete_route": ("QUAN_TRI", _named("Xoá bản sao lưu", "backup_id"), None),
    "ops.backup_restore_route": ("QUAN_TRI", _named("Yêu cầu khôi phục CSDL từ bản sao lưu", "backup_id"), None),
    # Phòng họp
    "room.create_route": ("PHONG_HOP", "Thêm phòng họp", None),
    "room.update_route": ("PHONG_HOP", "Sửa phòng họp", None),
    "room.delete_route": ("PHONG_HOP", "Xoá phòng họp", None),
    "room.set_seat_layout_route": ("PHONG_HOP", "Sửa sơ đồ ghế của phòng", 10),
    "room_camera.calib_save_route": ("PHONG_HOP", "Hiệu chỉnh camera phòng", 10),
    # Cuộc họp
    "meeting.create": ("CUOC_HOP", "Tạo cuộc họp", None),
    "meeting.update": ("CUOC_HOP", "Sửa thông tin cuộc họp", None),
    "meeting.cancel": ("CUOC_HOP", "Huỷ cuộc họp", None),
    "meeting.clone": ("CUOC_HOP", "Nhân bản cuộc họp", None),
    "meeting.send_invitations": ("CUOC_HOP", "Gửi thư mời", None),
    "meeting.start": ("CUOC_HOP", "Bắt đầu cuộc họp", None),
    "meeting.end": ("CUOC_HOP", "Kết thúc cuộc họp", None),
    "screen_share.start_route": ("CUOC_HOP", "Bắt đầu chia sẻ màn hình", None),
    "screen_share.stop_route": ("CUOC_HOP", "Dừng chia sẻ màn hình", None),
    # Thành phần
    "meeting_participant.add_route": ("THANH_PHAN", "Thêm người dự", None),
    "meeting_participant.remove_route": ("THANH_PHAN", "Bỏ người dự", None),
    "meeting_participant.assist_role_route": ("THANH_PHAN", _assist_label, None),
    "meeting_participant.transfer_role_route": ("THANH_PHAN", _role_label("Giao vai trò"), None),
    "meeting_participant.remove_role_route": ("THANH_PHAN", _role_label("Gỡ vai trò"), None),
    "meeting_participant.title_route": ("THANH_PHAN", "Đặt chức danh trong cuộc họp", None),
    "meeting_participant.attendance_mode_route": (
        "THANH_PHAN",
        _with("Đổi hình thức tham dự", "hinh_thuc_tham_du", _HINH_THUC),
        None,
    ),
    "meeting_participant.my_attendance_mode_route": (
        "THANH_PHAN",
        _with("Chọn hình thức tham dự", "hinh_thuc_tham_du", _HINH_THUC),
        None,
    ),
    "meeting_participant.respond_route": ("THANH_PHAN", _with("Phản hồi thư mời", "status", _MOI_HOP), None),
    "seating_chart.set_layout_route": ("THANH_PHAN", "Sắp xếp sơ đồ chỗ ngồi", 10),
    "seating_chart.assign_route": ("THANH_PHAN", "Xếp chỗ ngồi", None),
    "seating_chart.remove_route": ("THANH_PHAN", "Bỏ xếp chỗ ngồi", None),
    # Điểm danh
    "attendance.check_in_route": ("DIEM_DANH", "Tự điểm danh", None),
    "attendance.check_in_pass_route": ("DIEM_DANH", "Điểm danh bằng thẻ QR", None),
    "attendance.auto_online_route": ("DIEM_DANH", "Vào họp trực tuyến", 30),
    "attendance.set_attendance_route": ("DIEM_DANH", _with("Cập nhật điểm danh", "status", _DIEM_DANH), None),
    "attendance.bulk_set_attendance_route": ("DIEM_DANH", _bulk_label, None),
    "attendance.lock_route": ("DIEM_DANH", _lock_label, None),
    # Nghị sự
    "agenda_item.add_route": ("NGHI_SU", "Thêm mục nghị sự", None),
    "agenda_item.update_route": ("NGHI_SU", "Sửa mục nghị sự", None),
    "agenda_item.delete_route": ("NGHI_SU", "Xoá mục nghị sự", None),
    # Tài liệu
    "document.upload_route": ("TAI_LIEU", "Tải lên tài liệu", None),
    "document.attach_personal_route": ("TAI_LIEU", "Đưa tài liệu từ kho cá nhân vào cuộc họp", None),
    # Kho tài liệu cá nhân (personal_docs.*) KHÔNG ghi: kho riêng của từng người, quản trị viên cũng không xem
    "document.submit_route": ("TAI_LIEU", "Trình tài liệu", None),
    "document.chair_review_route": ("TAI_LIEU", _approved("Chủ trì duyệt tài liệu", "Chủ trì trả lại tài liệu"), None),
    "document.feedback_route": ("TAI_LIEU", "Góp ý tài liệu", None),
    "document.revise_route": ("TAI_LIEU", "Cập nhật bản mới của tài liệu", None),
    "document.final_approve_route": ("TAI_LIEU", "Duyệt cuối tài liệu", None),
    "document.force_finalize_route": ("TAI_LIEU", "Chốt tài liệu", None),
    "meeting.extend_document_deadlines": ("TAI_LIEU", "Gia hạn nộp / duyệt tài liệu", None),
    # Phát biểu, biểu quyết, ý kiến
    "speaking_request.register_route": ("PHAT_BIEU", "Đăng ký phát biểu", None),
    "speaking_request.cancel_route": ("PHAT_BIEU", "Huỷ đăng ký phát biểu", None),
    "speaking_request.decide_route": ("PHAT_BIEU", _approved("Mời phát biểu", "Từ chối lượt phát biểu"), None),
    "speaking_request.mark_spoken_route": ("PHAT_BIEU", "Kết thúc lượt phát biểu", None),
    "voting_session.create_route": ("BIEU_QUYET", "Mở biểu quyết", None),
    "voting_session.close_route": ("BIEU_QUYET", "Đóng biểu quyết", None),
    "opinion.create_route": ("Y_KIEN", "Gửi ý kiến", None),
    # Ghi âm, biên bản, công việc
    "meeting_recording.upload_route": ("GHI_AM", "Lưu bản ghi âm", None),
    "ai_meeting.transcribe_route": ("GHI_AM", "Gửi ghi âm đi chép lời", None),
    "ai_meeting.minutes_draft_route": ("BIEN_BAN", "Tạo dự thảo biên bản bằng AI", None),
    "meeting_minutes.create_route": ("BIEN_BAN", "Tạo biên bản", None),
    "meeting_minutes.update_route": ("BIEN_BAN", "Sửa biên bản", 10),
    "meeting_minutes.editor_save_route": ("BIEN_BAN", "Soạn biên bản", 15),
    "meeting_minutes.editor_import_route": ("BIEN_BAN", "Nhập nội dung biên bản", None),
    "meeting_minutes.submit_route": ("BIEN_BAN", "Trình biên bản", None),
    "meeting_minutes.chair_review_route": ("BIEN_BAN", _approved("Chủ trì duyệt biên bản", "Chủ trì trả lại biên bản"), None),
    "meeting_minutes.comment_create_route": ("BIEN_BAN", "Góp ý biên bản", None),
    "meeting_minutes.comment_update_route": ("BIEN_BAN", "Sửa góp ý biên bản", None),
    "meeting_minutes.comment_delete_route": ("BIEN_BAN", "Xoá góp ý biên bản", None),
    "meeting_task.update_task_route": ("CONG_VIEC", _with("Cập nhật việc", "trang_thai", _CONG_VIEC), None),
    "meeting_task.update_deadline_route": ("CONG_VIEC", "Đổi hạn công việc", None),
    "meeting_task.add_evidence_route": ("CONG_VIEC", "Thêm minh chứng công việc", None),
    "meeting_task.delete_evidence_route": ("CONG_VIEC", "Xoá minh chứng công việc", None),
    # Hỗ trợ, lấy ý kiến
    "support_request.create_route": ("HO_TRO", "Gửi yêu cầu hỗ trợ", None),
    "support_request.cancel_route": ("HO_TRO", "Huỷ yêu cầu hỗ trợ", None),
    "support_request.resolve_route": ("HO_TRO", "Xử lý xong yêu cầu hỗ trợ", None),
    "opinion_poll.create_route": ("LAY_Y_KIEN", "Tạo phiếu lấy ý kiến", None),
    "opinion_poll.update_route": ("LAY_Y_KIEN", "Sửa phiếu lấy ý kiến", None),
    "opinion_poll.delete_route": ("LAY_Y_KIEN", "Xoá phiếu lấy ý kiến", None),
    "opinion_poll.close_route": ("LAY_Y_KIEN", "Đóng phiếu lấy ý kiến", None),
    "opinion_poll.add_option_route": ("LAY_Y_KIEN", "Thêm lựa chọn vào phiếu", None),
    "opinion_poll.remove_option_route": ("LAY_Y_KIEN", "Gỡ lựa chọn khỏi phiếu", None),
}

# Tên đối tượng trong dữ liệu trả về (API tạo mới): lấy khoá đầu tiên có giá trị
# Tải xuống hàng loạt (GET) cũng ghi nhật ký — danh sách nhiều người / toàn bộ nhật ký là dữ liệu cá nhân.
EXPORTS = {
    "attendance.export_route": ("DIEM_DANH", "Xuất danh sách điểm danh", 10),
    "meeting_minutes.editor_export_route": ("BIEN_BAN", "Xuất biên bản", 10),
    "admin.audit_logs_export_route": ("QUAN_TRI", "Xuất nhật ký hệ thống ra Excel", None),
    "ops.backup_download_route": ("QUAN_TRI", _named("Tải bản sao lưu CSDL", "backup_id"), None),
    "ops.server_log_download_route": ("QUAN_TRI", _named("Tải nhật ký máy chủ web"), None),
}
ACTIONS.update(EXPORTS)

# Thao tác nhạy cảm: ngoài ghi nhật ký còn gửi thư cảnh báo cho người trực vận hành (SECURITY_ALERT_EMAILS).
SENSITIVE = {
    "admin.add_admin_route",
    "admin.remove_admin_route",
    "admin.update_user_route",  # chỉ khi khoá / mở khoá tài khoản, xem _is_sensitive
    "security.ban_route",
    "security.unban_route",
    "security.push_subscribe_route",  # có thêm một máy nhận cảnh báo bảo mật: các quản trị viên khác nên biết
    "admin.audit_logs_export_route",
    "security.settings_update_route",
    "security.settings_reset_route",
    "ops.backup_delete_route",
    "ops.backup_restore_route",
    "ops.backup_download_route",
}


def _logged(endpoint, method):
    if endpoint in EXPORTS:
        return method == "GET"
    return method in ("POST", "PUT", "PATCH", "DELETE") and endpoint in ACTIONS


def _is_sensitive(endpoint):
    if endpoint == "admin.update_user_route":
        return "is_active" in _json()
    return endpoint in SENSITIVE


_NAME_KEYS = ("tieu_de", "ten_cong_viec", "ten_phong", "ten_don_vi", "ho_va_ten", "ten_file", "ten_thiet_bi")


def _before():
    """Ghi nhớ tên đối tượng + cuộc họp của thao tác sắp chạy (trước khi API có thể xoá nó)."""
    if not _logged(request.endpoint, request.method):
        return
    try:
        g.audit_ctx = _resolve(request.endpoint, request.view_args or {})
    except Exception:  # nhật ký không bao giờ được làm hỏng thao tác chính
        log.exception("audit: không đọc được đối tượng của %s", request.endpoint)
        g.audit_ctx = {}


def _resolve(endpoint, va):
    from app.models.AgendaItem import AgendaItem
    from app.models.Document.document import Document
    from app.models.DonVi import DonVi
    from app.models.MeetingParticipant import MeetingParticipant
    from app.models.MeetingTask import MeetingTask
    from app.models.OpinionPoll.opinion_poll import OpinionPoll
    from app.models.Room import Room
    from app.models.SpeakingRequest import SpeakingRequest
    from app.models.Voting.voting_session import VotingSession

    ctx = {"meeting_id": va.get("meeting_id")}
    name = None
    if "participant_id" in va:
        p = db.session.get(MeetingParticipant, va["participant_id"])
        name = p.user.ho_va_ten if p and p.user else None
    elif "document_id" in va:
        d = db.session.get(Document, va["document_id"])
        name = d.tieu_de if d else None
    elif "item_id" in va and endpoint.startswith("agenda_item."):
        a = db.session.get(AgendaItem, va["item_id"])
        name = a.tieu_de if a else None
    elif "request_id" in va and endpoint.startswith("speaking_request."):
        s = db.session.get(SpeakingRequest, va["request_id"])
        name = s.user.ho_va_ten if s and s.user else None
    elif "session_id" in va and endpoint.startswith("voting_session."):
        v = db.session.get(VotingSession, va["session_id"])
        name = v.tieu_de if v else None
    elif "poll_id" in va:
        o = db.session.get(OpinionPoll, va["poll_id"])
        name = o.tieu_de if o else None
    elif "room_id" in va:
        r = db.session.get(Room, va["room_id"])
        name = r.ten_phong if r else None
    elif "don_vi_id" in va:
        d = db.session.get(DonVi, va["don_vi_id"])
        name = d.ten_don_vi if d else None
    elif "user_id" in va and endpoint.startswith("admin."):
        u = db.session.get(User, va["user_id"])
        name = u.ho_va_ten if u else None
    elif "task_id" in va:
        t = db.session.get(MeetingTask, va["task_id"])
        if t:
            name = t.ten_cong_viec
            ctx["meeting_id"] = t.meeting_id
    ctx["name"] = name
    return ctx


def _response_data(resp):
    if not resp.is_json:
        return None
    body = resp.get_json(silent=True)
    return body.get("data") if isinstance(body, dict) else None


def _client_ip():
    from app.services.security import client_ip

    return client_ip() or None


def _actor(data):
    """Người thực hiện: identity mà @jwt_required của API đã xác thực (đọc lại, không xác thực lần nữa — lúc này
    token Đăng xuất đã bị thu hồi). Đăng nhập thì chưa có token, lấy từ dữ liệu trả về."""
    from flask_jwt_extended import get_jwt_identity

    try:
        ident = get_jwt_identity()
        if ident is not None:
            return int(ident)
    except Exception:  # API không yêu cầu đăng nhập
        pass
    if isinstance(data, dict) and isinstance(data.get("user"), dict):
        return data["user"].get("id")
    return None


def _after(resp):
    endpoint = request.endpoint
    if not _logged(endpoint, request.method) or resp.status_code >= 400:
        return resp
    try:
        entry = _write(endpoint, resp)
        if entry is not None and _is_sensitive(endpoint):
            _alert(entry)
    except Exception:
        db.session.rollback()
        log.exception("audit: không ghi được nhật ký %s", endpoint)
    finally:
        for key in ("alert_force", "ops_changed_labels"):
            g.pop(key, None)
    return resp


def _alert(entry):
    from app.services.security import send_alert

    try:  # thông báo đẩy tới các quản trị viên khác (services/securityPush.py)
        from app.services import securityPush

        securityPush.notify_sensitive(entry)
    except Exception:
        log.exception("audit: không xếp được thông báo đẩy thao tác nhạy cảm")

    when = (entry.created_at or datetime.now(timezone.utc).replace(tzinfo=None)) + _VN
    send_alert(
        f"Thao tác nhạy cảm: {entry.mo_ta[:80]}",
        [
            f"Thao tác: {entry.mo_ta}",
            f"Người thực hiện: {entry.ten_nguoi or 'không rõ'}",
            f"Lúc: {when:%H:%M %d/%m/%Y} — IP: {entry.ip or 'không rõ'}",
            "Nếu không phải do quản trị viên chủ động làm, hãy kiểm tra ngay tài khoản đó.",
        ],
        counter="alert:sensitive",
        # đổi lịch sao lưu / khôi phục CSDL: gửi bất kể giới hạn mỗi giờ
        force=bool(getattr(g, "alert_force", False)) or request.endpoint == "ops.backup_restore_route",
    )


def _write(endpoint, resp):
    nhom, label, dedupe = ACTIONS[endpoint]
    ctx = getattr(g, "audit_ctx", None) or {}
    data = _response_data(resp)
    user_id = _actor(data)
    meeting_id = ctx.get("meeting_id")
    name = ctx.get("name")
    if isinstance(data, dict):
        if endpoint == "meeting.create":
            meeting_id = data.get("id")
        elif endpoint == "meeting.clone":
            # ghi vào cuộc họp MỚI (bản sao), kèm nguồn
            source = ctx.get("meeting_id")
            meeting_id = data.get("id") or source
            name = f"từ cuộc họp #{source}"
        elif endpoint == "meeting_participant.add_route":
            name = (data.get("user") or {}).get("ho_va_ten")
        elif not name and endpoint != "auth.google_login_route":
            name = next((data[k] for k in _NAME_KEYS if isinstance(data.get(k), str) and data[k]), None)
    text = label() if callable(label) else label
    # Thao tác trên chính cuộc họp: tên cuộc họp đã có ở cột "Cuộc họp", không lặp lại
    if name and not (endpoint.startswith("meeting.") and endpoint != "meeting.clone"):
        text = f"{text}: {name}"
    if dedupe and user_id:
        since = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=dedupe)
        q = AuditLog.query.filter(AuditLog.user_id == user_id, AuditLog.hanh_dong == endpoint, AuditLog.created_at >= since)
        q = q.filter(AuditLog.meeting_id == meeting_id) if meeting_id is not None else q.filter(AuditLog.meeting_id.is_(None))
        if q.first():
            return None
    user = db.session.get(User, user_id) if user_id else None
    entry = AuditLog(
        user_id=user.id if user else None,
        ten_nguoi=user.ho_va_ten if user else None,
        meeting_id=meeting_id,
        nhom=nhom,
        hanh_dong=endpoint,
        mo_ta=text[:600],
        phuong_thuc=request.method,
        duong_dan=request.path[:255],
        ip=_client_ip(),
    )
    db.session.add(entry)
    db.session.commit()
    return entry


# Dòng do HỆ THỐNG tự ghi (không phải thao tác của người dùng qua API) — hiện trong Nhật ký hệ thống, nhóm Bảo mật
AUTO_BAN = "security.auto_ban"


def write_system(nhom, hanh_dong, mo_ta, ip=None):
    """Ghi một dòng nhật ký do hệ thống tự làm (vd tự chặn IP). Ghi bằng kết nối CSDL riêng, không đụng phiên của
    yêu cầu đang chạy: yêu cầu đó có thể vừa lỗi giữa chừng, commit chung thì dữ liệu dở dang bị lưu theo."""
    values = {
        "nhom": nhom,
        "hanh_dong": hanh_dong[:80],
        "mo_ta": (mo_ta or "")[:600],
        "ip": (ip or "")[:64] or None,
        "created_at": datetime.now(timezone.utc).replace(tzinfo=None),
    }
    if has_request_context():
        values["phuong_thuc"] = request.method
        values["duong_dan"] = request.path[:255]
    try:
        with db.engine.begin() as conn:
            conn.execute(AuditLog.__table__.insert().values(**values))
        return True
    except Exception:
        log.exception("audit: không ghi được nhật ký hệ thống %s", hanh_dong)
        return False


def setup_audit(app):
    app.before_request(_before)
    app.after_request(_after)


# ---------------- Đọc nhật ký ----------------

_VN = timedelta(hours=7)


def _parse_day(value, end=False):
    """'YYYY-MM-DD' theo giờ Việt Nam → mốc UTC (naive, như cột created_at). end=True: hết ngày đó."""
    if not value:
        return None
    try:
        day = datetime.strptime(value, "%Y-%m-%d")
    except ValueError:
        raise ValueError("Ngày phải có dạng YYYY-MM-DD.")
    if end:
        day += timedelta(days=1)
    return day - _VN


def _serialize_page(items):
    ids = {i.meeting_id for i in items if i.meeting_id}
    titles = {m.id: m.tieu_de for m in Meeting.query.filter(Meeting.id.in_(ids)).all()} if ids else {}
    return [i.to_dict(with_meeting_title=titles.get(i.meeting_id)) if i.meeting_id else i.to_dict() for i in items]


def query_logs(args, meeting_id=None):
    q = AuditLog.query
    if meeting_id is not None:
        q = q.filter(AuditLog.meeting_id == meeting_id)
    elif args.get("meeting_id"):
        try:
            q = q.filter(AuditLog.meeting_id == int(args["meeting_id"]))
        except ValueError:
            raise ValueError("meeting_id phải là số.")
    if args.get("nhom"):
        q = q.filter(AuditLog.nhom.in_(args["nhom"].split(",")))
    if args.get("user_id"):
        try:
            q = q.filter(AuditLog.user_id == int(args["user_id"]))
        except ValueError:
            raise ValueError("user_id phải là số.")
    if args.get("q"):
        like = f"%{args['q'].strip()}%"
        q = q.filter(or_(AuditLog.mo_ta.ilike(like), AuditLog.ten_nguoi.ilike(like)))
    start, end = _parse_day(args.get("tu_ngay")), _parse_day(args.get("den_ngay"), end=True)
    if start:
        q = q.filter(AuditLog.created_at >= start)
    if end:
        q = q.filter(AuditLog.created_at < end)
    return q.order_by(AuditLog.created_at.desc(), AuditLog.id.desc())


EXPORT_MAX_ROWS = 50000


def export_logs_xlsx(args):
    """Nhật ký hệ thống ra Excel theo đúng bộ lọc đang xem (nhóm / người / cuộc họp / ngày / từ khoá), mới nhất
    trước, tối đa EXPORT_MAX_ROWS dòng. Trả về (bytes, tên tệp)."""
    import io

    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    rows = query_logs(args).limit(EXPORT_MAX_ROWS + 1).all()
    truncated = len(rows) > EXPORT_MAX_ROWS
    rows = rows[:EXPORT_MAX_ROWS]
    ids = {r.meeting_id for r in rows if r.meeting_id}
    titles = {m.id: m.tieu_de for m in Meeting.query.filter(Meeting.id.in_(ids)).all()} if ids else {}

    wb = Workbook()
    ws = wb.active
    ws.title = "Nhật ký hệ thống"
    head = ["Thời gian", "Người thực hiện", "Nhóm", "Thao tác", "Cuộc họp", "IP", "Phương thức", "Đường dẫn"]
    ws.append(head)
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="1F4E79")
        c.alignment = Alignment(vertical="center")
    for r in rows:
        ws.append(
            [
                (r.created_at + _VN).replace(microsecond=0) if r.created_at else None,
                r.ten_nguoi or "",
                NHOM.get(r.nhom, r.nhom or ""),
                r.mo_ta or "",
                (f"#{r.meeting_id} {titles.get(r.meeting_id, '')}".strip() if r.meeting_id else ""),
                r.ip or "",
                r.phuong_thuc or "",
                r.duong_dan or "",
            ]
        )
    for row in ws.iter_rows(min_row=2, max_col=1):
        row[0].number_format = "dd/mm/yyyy hh:mm:ss"
    for i, w in enumerate([20, 26, 14, 60, 40, 18, 12, 44], start=1):
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions
    if truncated:
        ws.append([])
        ws.append([f"Chỉ xuất {EXPORT_MAX_ROWS} dòng mới nhất — hãy lọc theo khoảng ngày để xuất phần còn lại."])
    buf = io.BytesIO()
    wb.save(buf)
    stamp = (datetime.now(timezone.utc) + _VN).strftime("%Y%m%d_%H%M")
    return buf.getvalue(), f"NhatKyHeThong_{stamp}.xlsx"
