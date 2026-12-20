"""Mẫu thư mời (quản trị viên sửa trên khu quản trị) + xuất GIẤY MỜI họp ra Word/PDF.

Mẫu lưu ở bảng system_setting, khoá "mau_thu_moi" (JSON). Dùng cho hai chỗ:
- File giấy mời theo thể thức văn bản hành chính (phần đầu cơ quan + quốc hiệu, "GIẤY MỜI", Kính gửi, nội dung,
  thời gian, địa điểm, chủ trì, thành phần, chương trình, ký, nơi nhận) — dựng bằng chính các hàm của biên bản
  (services/minutesExport.py) cho hai loại văn bản cùng một kiểu.
- Thư điện tử mời họp (services/meetingMail.py::invitation_email): tiêu đề thư, câu mời, ghi chú.
"""

import io
from datetime import datetime, timedelta, timezone

from docx import Document
from docx.oxml.ns import qn
from docx.shared import Cm, Pt

from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.SystemSetting import SystemSetting

SETTING_KEY = "mau_thu_moi"

# khoá → (mặc định, độ dài tối đa, để trống được không — trống thì dùng giá trị tự suy ra thay vì mặc định)
FIELDS = {
    "co_quan": ("TRƯỜNG ĐẠI HỌC BÌNH DƯƠNG", 200, False),
    "don_vi": ("VIỆN TRÍ TUỆ NHÂN TẠO VÀ CHUYỂN ĐỔI SỐ", 200, True),
    "ky_hieu": ("GM-AIDTI", 40, True),
    "dia_danh": ("Thành phố Hồ Chí Minh", 100, False),
    "loi_moi": ("Trân trọng kính mời Quý Thầy/Cô tham dự cuộc họp, cụ thể như sau:", 500, False),
    "ket_thu": (
        "Đề nghị Quý Thầy/Cô sắp xếp thời gian tham dự đúng giờ. Trường hợp không tham dự được, vui lòng khai báo "
        "vắng mặt trên hệ thống Smart Meeting Room trước giờ họp./.",
        800,
        True,
    ),
    # Trống = lấy theo Chủ trì cuộc họp (chức danh trong cuộc họp nếu có, tên Chủ trì)
    "chuc_vu_ky": ("", 100, True),
    "nguoi_ky": ("", 100, True),
    "noi_nhan": ("- Như thành phần mời;\n- Lưu: VT.", 500, False),
    "tieu_de_thu": ("Thư mời họp", 100, False),
    "loi_moi_thu": ('Bạn được mời tham dự cuộc họp "{tieu_de}".', 300, False),
    "ghi_chu_thu": (
        'Ở xa (đi công tác, cơ sở khác) vẫn tham dự được: chọn "Dự trực tuyến"; khi họp bắt đầu chỉ cần bấm nút '
        "trong thư này để vào họp, hệ thống tự điểm danh.",
        500,
        True,
    ),
}
# Chỗ điền trong câu mời của thư điện tử
PLACEHOLDERS = ("tieu_de", "thoi_gian", "dia_diem", "chu_tri")


def defaults():
    return {k: v[0] for k, v in FIELDS.items()}


def get_template():
    """Mẫu đang dùng: phần đã lưu đè lên mặc định (khoá trống mà không được để trống → mặc định)."""
    row = db.session.get(SystemSetting, SETTING_KEY)
    saved = row.gia_tri if row and isinstance(row.gia_tri, dict) else {}
    out = {}
    for key, (default, _, may_be_empty) in FIELDS.items():
        value = saved.get(key)
        if isinstance(value, str) and (value.strip() or may_be_empty):
            out[key] = value
        else:
            out[key] = default
    return out


def template_payload():
    row = db.session.get(SystemSetting, SETTING_KEY)
    return {
        "value": get_template(),
        "defaults": defaults(),
        "placeholders": list(PLACEHOLDERS),
        "updated_at": row.to_dict()["updated_at"] if row else None,
    }


def clean_template(data):
    if not isinstance(data, dict):
        raise ValueError("Dữ liệu mẫu thư mời không hợp lệ.")
    out = {}
    for key, (_, limit, _) in FIELDS.items():
        if key not in data:
            continue
        value = data[key]
        if value is None:
            value = ""
        if not isinstance(value, str):
            raise ValueError(f"Trường {key} phải là chữ.")
        value = value.replace("\r\n", "\n").strip()
        if len(value) > limit:
            raise ValueError(f"Trường {key} tối đa {limit} ký tự.")
        out[key] = value
    return out


def save_template(current_user_id, data):
    from app.services.admin import assert_admin

    assert_admin(current_user_id)
    cleaned = clean_template(data)
    row = db.session.get(SystemSetting, SETTING_KEY)
    if row is None:
        row = SystemSetting(khoa=SETTING_KEY, gia_tri={})
        db.session.add(row)
    row.gia_tri = {**(row.gia_tri or {}), **cleaned}
    row.updated_by = current_user_id
    db.session.commit()
    return template_payload()


def fill(text, values):
    """Điền {tieu_de}… vào câu mời. Chỉ thay đúng các chỗ điền đã biết — dấu ngoặc nhọn khác giữ nguyên."""
    for key in PLACEHOLDERS:
        text = text.replace("{" + key + "}", values.get(key) or "")
    return text


# ---------------------------------------------------------------- dữ liệu cuộc họp cho giấy mời

_THU = ["Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ nhật"]


def _vn(dt):
    return dt + timedelta(hours=7) if dt else None


def when_text(start, end=None):
    """ "08 giờ 00 – 10 giờ 30, Thứ Năm, ngày 03/12/2026" (giờ Việt Nam)."""
    if not start:
        return ""
    head = f"{start.hour:02} giờ {start.minute:02}"
    if end and end.date() == start.date():
        head += f" – {end.hour:02} giờ {end.minute:02}"
    return f"{head}, {_THU[start.weekday()]}, ngày {start.day:02}/{start.month:02}/{start.year}"


def _person(p):
    u = p.user
    return {
        "ho_va_ten": u.ho_va_ten if u else "",
        "chuc_danh": p.chuc_danh or "",
        "don_vi": u.don_vi.ten_don_vi if u and u.don_vi else "",
    }


def meeting_context(meeting, recipient=None):
    """Dữ liệu một cuộc họp thật cho giấy mời. `recipient` (MeetingParticipant) = giấy mời riêng một người."""
    from app.models.AgendaItem import AgendaItem
    from app.models.MeetingParticipant import MeetingParticipant
    from app.models.enums import VaiTro
    from app.helpers.EmailTemplate import meeting_url

    people = MeetingParticipant.query.filter_by(meeting_id=meeting.id).all()
    chair = next((p for p in people if VaiTro.CHU_TRI in (p.roles or [])), None)
    order = {VaiTro.CHU_TRI: 0, VaiTro.THU_KY: 1}
    people.sort(key=lambda p: (min([order.get(r, 2) for r in p.roles or []] or [2]), (p.user.ho_va_ten if p.user else "")))
    agenda = AgendaItem.query.filter_by(meeting_id=meeting.id).order_by(AgendaItem.thu_tu).all()
    place = meeting.room.ten_phong if getattr(meeting, "room", None) else (meeting.dia_diem or "")
    if meeting.room and meeting.room.vi_tri:
        place = f"{place} ({meeting.room.vi_tri})"
    return {
        "tieu_de": meeting.tieu_de,
        "start": _vn(meeting.thoi_gian_bat_dau),
        "end": _vn(meeting.thoi_gian_ket_thuc),
        "dia_diem": place,
        "chu_tri": _person(chair) if chair else None,
        "thanh_phan": [_person(p) for p in people],
        "chuong_trinh": [a.tieu_de for a in agenda],
        "link": meeting_url(meeting.id, "in-meeting"),
        "nguoi_nhan": _person(recipient) if recipient else None,
        "ngay_lap": _vn(datetime.now(timezone.utc).replace(tzinfo=None)),
    }


def sample_context():
    """Cuộc họp mẫu để quản trị viên xem thử mẫu thư mời (không đọc dữ liệu thật)."""
    now = _vn(datetime.now(timezone.utc).replace(tzinfo=None))
    start = (now + timedelta(days=3)).replace(hour=8, minute=0, second=0, microsecond=0)
    chair = {"ho_va_ten": "Nguyễn Văn A", "chuc_danh": "Viện trưởng", "don_vi": "Viện AIDTI"}
    return {
        "tieu_de": "Họp triển khai kế hoạch chuyển đổi số năm học (mẫu)",
        "start": start,
        "end": start + timedelta(hours=2),
        "dia_diem": "Phòng họp ISRC (Tầng 3, Khu A)",
        "chu_tri": chair,
        "thanh_phan": [
            chair,
            {"ho_va_ten": "Trần Thị B", "chuc_danh": "Thư ký cuộc họp", "don_vi": "Viện AIDTI"},
            {"ho_va_ten": "Lê Văn C", "chuc_danh": "Trưởng phòng", "don_vi": "Phòng Đào tạo"},
        ],
        "chuong_trinh": ["Báo cáo tình hình thực hiện", "Thảo luận, góp ý", "Kết luận của Chủ trì"],
        "link": "https://…/meetings/…",
        "nguoi_nhan": None,
        "ngay_lap": now,
    }


# ---------------------------------------------------------------- dựng file Word

def _who(person):
    if not person:
        return ""
    extra = ", ".join(x for x in (person.get("chuc_danh"), person.get("don_vi")) if x)
    return person["ho_va_ten"] + (f" – {extra}" if extra else "")


def build_invitation_docx(tpl, ctx):
    from app.services import minutesExport as mx

    L = mx.LAYOUT
    doc = Document()
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(L["page_w"]), Cm(L["page_h"])
    sec.top_margin, sec.bottom_margin = Cm(L["margin_top"]), Cm(L["margin_bottom"])
    sec.left_margin, sec.right_margin = Cm(L["margin_left"]), Cm(L["margin_right"])
    normal = doc.styles["Normal"]
    normal.font.name = L["font"]
    normal.font.size = Pt(L["size"])
    normal.element.get_or_add_rPr().get_or_add_rFonts().set(qn("w:eastAsia"), L["font"])
    normal.paragraph_format.space_after = Pt(0)
    body = doc.element.body
    for p in body.findall(qn("w:p")):
        body.remove(p)

    day = ctx["ngay_lap"]
    so = f"Số:        /{tpl['ky_hieu']}" if tpl.get("ky_hieu") else "Số:"
    mx._header(
        doc,
        {
            "co_quan": tpl["co_quan"],
            "don_vi": tpl.get("don_vi") or "",
            "so_hieu": so,
            "dia_danh_ngay": f"{tpl['dia_danh']}, ngày {day.day:02} tháng {day.month:02} năm {day.year}",
            "tieu_de": "GIẤY MỜI",
            "phu_de": f"V/v {ctx['tieu_de']}",
        },
    )
    size = L["size"]

    def para(text, bold_lead=None, first=1.0, before=0, align="justify", left=0.0):
        """Một đoạn nội dung; `bold_lead` = phần in đậm ở đầu đoạn ("1. Thời gian: ")."""
        p = doc.add_paragraph()
        mx._fmt(p, size, align, left=left, first=first, before=before)
        if bold_lead:
            lead = p.add_run(bold_lead)
            lead.bold = True
            mx._set_font(lead, L["font"], size)
        if text:
            run = p.add_run(text)
            mx._set_font(run, L["font"], size)
        return p

    recipient = ctx.get("nguoi_nhan")
    kinh_gui = f"Ông/Bà {_who(recipient)}." if recipient else "Thành phần tham dự cuộc họp (danh sách bên dưới)."
    para(kinh_gui, "Kính gửi: ", first=0, before=6, align="center" if not recipient else "left")
    para(tpl["loi_moi"], before=6)
    n = 0

    def item(label, value):
        nonlocal n
        if not value:
            return
        n += 1
        para(value, f"{n}. {label}: ")

    item("Nội dung", ctx["tieu_de"])
    item("Thời gian", when_text(ctx["start"], ctx["end"]))
    item("Địa điểm", ctx["dia_diem"] or "…")
    item("Chủ trì", _who(ctx.get("chu_tri")))
    if ctx["thanh_phan"]:
        n += 1
        para("", f"{n}. Thành phần: ")
        for person in ctx["thanh_phan"]:
            para(f"- {_who(person)}", first=0.0, left=1.0)
    if ctx["chuong_trinh"]:
        n += 1
        para("", f"{n}. Chương trình: ")
        for i, title in enumerate(ctx["chuong_trinh"], 1):
            para(f"{i}) {title}", first=0.0, left=1.0)
    item("Hình thức", "Họp trực tiếp tại địa điểm trên; có thể dự trực tuyến qua hệ thống Smart Meeting Room")
    if ctx.get("link"):
        para(ctx["link"], "Đường dẫn vào cuộc họp: ", align="left")  # đường dẫn dài, căn đều sẽ giãn chữ
    if tpl.get("ket_thu"):
        para(tpl["ket_thu"], before=6)

    # Ký (phải) + Nơi nhận (trái), cùng một hàng như văn bản hành chính
    chair = ctx.get("chu_tri") or {}
    chuc_vu = (tpl.get("chuc_vu_ky") or chair.get("chuc_danh") or "CHỦ TRÌ CUỘC HỌP").upper()
    nguoi_ky = tpl.get("nguoi_ky") or chair.get("ho_va_ten") or ""
    t = doc.add_table(rows=1, cols=2)
    mx._no_borders(t)
    mx._fixed_table(t, [mx.TEXT_W / 2, mx.TEXT_W / 2])
    left, right = t.cell(0, 0), t.cell(0, 1)
    mx._clear_cell(left)
    mx._clear_cell(right)
    mx._para(left, None, "Nơi nhận:", L["small_size"] + 1, "left", {"b": True, "i": True}, before=L["sign_before"])
    for line in (tpl.get("noi_nhan") or "").split("\n"):
        mx._para(left, None, line, L["small_size"], "left")
    mx._para(right, None, chuc_vu, size, "center", {"b": True}, before=L["sign_before"])
    mx._para(right, None, nguoi_ky, size, "center", {"b": True}, before=L["sign_gap"])
    mx._fmt(doc.add_paragraph(), 2, line_pt=2)  # Word cần một đoạn sau bảng cuối
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def _render(tpl, ctx, fmt, name):
    if fmt not in ("docx", "pdf"):
        raise AppError(ErrorCode.VALIDATION_ERROR, "Chỉ xuất được Word (docx) hoặc PDF.")
    docx_bytes = build_invitation_docx(tpl, ctx)
    if fmt == "docx":
        return docx_bytes, f"{name}.docx", DOCX_MIME
    from app.services.minutesExport import docx_to_pdf

    return docx_to_pdf(docx_bytes), f"{name}.pdf", "application/pdf"


def export_invitation(meeting_id, current_user_id, fmt="docx", participant_id=None):
    """Giấy mời của một cuộc họp. Chủ trì / Thư ký / Hỗ trợ điều hành / quản trị viên: bản chung hoặc bản riêng
    bất kỳ ai; người dự khác: chỉ bản riêng của chính mình."""
    from app.models.Meeting import Meeting
    from app.models.MeetingParticipant import MeetingParticipant
    from app.models.enums import VaiTro
    from app.services.meetingParticipant import get_participant, get_participant_roles
    from app.services.user import is_room_admin

    meeting = db.session.get(Meeting, meeting_id)
    if not meeting:
        raise AppError(ErrorCode.MEETING_NOT_FOUND, "Không tìm thấy cuộc họp.")
    roles = get_participant_roles(meeting_id, current_user_id)
    manager = is_room_admin(current_user_id) or any(
        r in (VaiTro.CHU_TRI, VaiTro.THU_KY, VaiTro.HO_TRO_DIEU_HANH) for r in roles
    )
    recipient = None
    if participant_id is not None:
        recipient = MeetingParticipant.query.filter_by(id=participant_id, meeting_id=meeting_id).first()
        if not recipient:
            raise AppError(ErrorCode.NOT_FOUND, "Không tìm thấy người tham dự.")
    if not manager:
        mine = get_participant(meeting_id, current_user_id)
        if not mine:
            raise AppError(ErrorCode.NOT_MEETING_PARTICIPANT, "Bạn không thuộc cuộc họp này.")
        if recipient is not None and recipient.id != mine.id:
            raise AppError(ErrorCode.ROLE_NOT_ALLOWED, "Bạn chỉ tải được giấy mời của chính mình.")
        recipient = mine
    name = f"giay-moi-hop-{meeting_id}" + (f"-{recipient.id}" if recipient else "")
    return _render(get_template(), meeting_context(meeting, recipient), fmt, name)


def preview_invitation(current_user_id, data, fmt="pdf"):
    """Quản trị viên xem thử mẫu (chưa cần lưu) trên một cuộc họp mẫu."""
    from app.services.admin import assert_admin

    assert_admin(current_user_id)
    tpl = {**get_template(), **{k: v for k, v in clean_template(data or {}).items() if v or FIELDS[k][2]}}
    return _render(tpl, sample_context(), fmt, "giay-moi-mau")
