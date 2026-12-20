"""Xuất danh sách điểm danh ra Excel — Thư ký nộp kèm biên bản hoặc lưu hồ sơ cuộc họp.

Một sheet: đầu trang là thông tin cuộc họp + tổng hợp sĩ số, bên dưới là bảng từng người. Giờ in ra
theo giờ Việt Nam (DB lưu UTC).
"""

import io
import re
import unicodedata
from datetime import timedelta

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from app.models.MeetingParticipant import MeetingParticipant
from app.models.enums import HinhThucThamDu, TrangThaiDenHop, TrangThaiDiemDanh, TrangThaiMoiHop, VaiTro
from app.services.meeting import get_meeting_by_id
from app.services.meetingParticipant import assert_role

ROLE_LABEL = {
    VaiTro.CHU_TRI: "Chủ trì",
    VaiTro.THU_KY: "Thư ký",
    VaiTro.DON_VI_THAM_VAN: "Đơn vị tham vấn",
    VaiTro.THANH_VIEN: "Thành viên",
    VaiTro.HO_TRO_DIEU_HANH: "Hỗ trợ điều hành",
}
ATTENDANCE_LABEL = {
    TrangThaiDiemDanh.CHUA_DIEM_DANH: "Chưa điểm danh",
    TrangThaiDiemDanh.CO_MAT: "Có mặt",
    TrangThaiDiemDanh.VANG_MAT: "Vắng mặt",
}
INVITE_LABEL = {
    TrangThaiMoiHop.CHO_PHAN_HOI: "Chờ phản hồi",
    TrangThaiMoiHop.DA_CHAP_NHAN: "Nhận lời",
    TrangThaiMoiHop.TU_CHOI: "Từ chối",
}
MODE_LABEL = {HinhThucThamDu.TRUC_TIEP: "Tại phòng", HinhThucThamDu.TRUC_TUYEN: "Trực tuyến"}
STATUS_FILL = {
    TrangThaiDiemDanh.CO_MAT: "E3F4E8",
    TrangThaiDiemDanh.VANG_MAT: "FDE7E7",
}
# Chủ trì trước, rồi Thư ký… — bảng đọc giống thứ tự trên trang Điểm danh.
ROLE_ORDER = [VaiTro.CHU_TRI, VaiTro.THU_KY, VaiTro.DON_VI_THAM_VAN, VaiTro.THANH_VIEN]

BDU_RED = "A31D24"
THIN = Side(style="thin", color="C9CDD3")


def _vn(dt, fmt="%H:%M %d/%m/%Y"):
    return (dt + timedelta(hours=7)).strftime(fmt) if dt else ""


def _ascii_slug(text, limit=40):
    """Tên file không dấu: "[TEST] Họp đột xuất" → "TEST-Hop-dot-xuat" (đ không tách dấu được nên đổi tay)."""
    text = unicodedata.normalize("NFD", (text or "").replace("đ", "d").replace("Đ", "D"))
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return re.sub(r"[^0-9A-Za-z]+", "-", text).strip("-")[:limit].strip("-")


def _rank(p):
    roles = p.roles or []
    return next((i for i, r in enumerate(ROLE_ORDER) if r in roles), len(ROLE_ORDER))


def _arrival_label(participant):
    status, minutes = participant.arrival()
    if status == TrangThaiDenHop.SOM:
        return f"Sớm {minutes} phút"
    if status == TrangThaiDenHop.TRE:
        return f"Trễ {minutes} phút"
    return "Đúng giờ" if status == TrangThaiDenHop.DUNG_GIO else ""


def export_attendance_xlsx(meeting_id, current_user_id):
    meeting = get_meeting_by_id(meeting_id)
    assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI, VaiTro.THU_KY, VaiTro.HO_TRO_DIEU_HANH])

    participants = MeetingParticipant.query.filter_by(meeting_id=meeting_id).all()
    participants.sort(key=lambda p: (_rank(p), (p.user.ho_va_ten if p.user else "") or ""))

    wb = Workbook()
    ws = wb.active
    ws.title = "Điểm danh"

    headers = [
        "STT", "Họ và tên", "Chức danh", "Email", "Đơn vị", "Vai trò", "Phản hồi thư mời", "Hình thức",
        "Điểm danh", "Giờ điểm danh", "Đến họp", "Lý do vắng",
    ]
    widths = [6, 28, 24, 32, 24, 20, 16, 13, 16, 18, 14, 34]
    last_col = get_column_letter(len(headers))

    ws.merge_cells(f"A1:{last_col}1")
    ws["A1"] = "DANH SÁCH ĐIỂM DANH CUỘC HỌP"
    ws["A1"].font = Font(bold=True, size=14, color=BDU_RED)
    ws["A1"].alignment = Alignment(horizontal="center")

    place = meeting.room.ten_phong if meeting.room else (meeting.dia_diem or "")
    counts = {s: 0 for s in ATTENDANCE_LABEL}
    for p in participants:
        counts[p.attendance_status] = counts.get(p.attendance_status, 0) + 1
    present = [p for p in participants if p.attendance_status == TrangThaiDiemDanh.CO_MAT]
    online = sum(1 for p in present if p.hinh_thuc_tham_du == HinhThucThamDu.TRUC_TUYEN)
    info = [
        ("Cuộc họp", meeting.tieu_de),
        ("Thời gian", f"{_vn(meeting.thoi_gian_bat_dau)}" + (f" – {_vn(meeting.thoi_gian_ket_thuc, '%H:%M')}" if meeting.thoi_gian_ket_thuc else "")),
        ("Địa điểm", place),
        (
            "Sĩ số",
            f"{len(participants)} người · Có mặt {counts[TrangThaiDiemDanh.CO_MAT]} "
            f"({len(present) - online} tại phòng, {online} trực tuyến) · Vắng {counts[TrangThaiDiemDanh.VANG_MAT]} · "
            f"Chưa điểm danh {counts[TrangThaiDiemDanh.CHUA_DIEM_DANH]}",
        ),
        ("Điểm danh", "Đã khoá" if meeting.khoa_diem_danh else "Đang mở"),
    ]
    for i, (k, v) in enumerate(info, start=2):
        ws.cell(row=i, column=1, value=k).font = Font(bold=True)
        ws.merge_cells(start_row=i, start_column=2, end_row=i, end_column=len(headers))
        ws.cell(row=i, column=2, value=v)

    head_row = len(info) + 3
    for c, (h, w) in enumerate(zip(headers, widths), start=1):
        cell = ws.cell(row=head_row, column=c, value=h)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor=BDU_RED)
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = Border(top=THIN, bottom=THIN, left=THIN, right=THIN)
        ws.column_dimensions[get_column_letter(c)].width = w

    for n, p in enumerate(participants, start=1):
        u = p.user
        row = [
            n,
            u.ho_va_ten if u else "",
            p.chuc_danh or "",
            u.email if u else "",
            u.don_vi.ten_don_vi if u and u.don_vi else "",
            ", ".join(ROLE_LABEL.get(r, r) for r in (p.roles or [])),
            INVITE_LABEL.get(p.invite_status, p.invite_status or ""),
            MODE_LABEL.get(p.hinh_thuc_tham_du, "") if p.attendance_status == TrangThaiDiemDanh.CO_MAT else "",
            ATTENDANCE_LABEL.get(p.attendance_status, p.attendance_status or ""),
            _vn(p.checked_in_at) if p.attendance_status != TrangThaiDiemDanh.CHUA_DIEM_DANH else "",
            _arrival_label(p),
            p.ly_do_vang_mat or "",
        ]
        r = head_row + n
        for c, v in enumerate(row, start=1):
            cell = ws.cell(row=r, column=c, value=v)
            cell.border = Border(top=THIN, bottom=THIN, left=THIN, right=THIN)
            cell.alignment = Alignment(vertical="top", wrap_text=c in (2, 4, 5, 11), horizontal="center" if c == 1 else None)
        fill = STATUS_FILL.get(p.attendance_status)
        if fill:
            ws.cell(row=r, column=8).fill = PatternFill("solid", fgColor=fill)

    ws.freeze_panes = ws.cell(row=head_row + 1, column=1)
    ws.print_options.horizontalCentered = True
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1

    stream = io.BytesIO()
    wb.save(stream)
    stream.seek(0)
    slug = _ascii_slug(meeting.tieu_de) or "cuoc-hop"
    return stream, f"diem-danh-{meeting_id}-{slug}.xlsx"
