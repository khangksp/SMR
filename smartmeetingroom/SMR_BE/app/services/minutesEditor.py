"""Trang Soạn biên bản: Thư ký sửa biên bản thô do AI soạn và gán người vào từng đoạn ngay trên web,
thay cho việc tải file Word về sửa (cách làm lấy theo Hệ thống báo cáo thông minh, xem
helpers/MinutesSegmenter.py).

Biên bản lưu thành danh sách đoạn ở `MeetingMinutes.blocks`. Phần đầu (thời gian, địa điểm, chủ trì,
thư ký, thành phần tham dự) KHÔNG lấy từ bản AI mà dựng từ dữ liệu thật của cuộc họp lúc nạp, vì AI
không biết các thông tin này và hay điền sai. Phần chốt để sinh RACI, giao việc làm ở bước sau.
"""

import re
import unicodedata
from datetime import date, timedelta

from app.helpers import AIMeetingClient as ai
from app.helpers.AIMeetingClient import AIMeetingError
from app.helpers.MinutesSegmenter import (
    LOAI_BANG,
    LOAI_HOP_LE,
    LOAI_KY_THUAT,
    LOAI_NOI_DUNG,
    LOAI_TIEU_DE,
    ROMAN_RE,
    docx_to_text,
    new_block,
    segment,
)
from app.helpers.RichText import sanitize as sanitize_rich
from app.helpers.TaskText import find_deadline, suggest_task_name
from app.helpers.errors import AppError, ErrorCode
from app.helpers.logger import setup_logger
from app.models import db
from app.models.MeetingMinutes import MeetingMinutes
from app.models.MeetingParticipant import MeetingParticipant
from app.models.enums import TrangThaiBienBan, TrangThaiDiemDanh, VaiTro
from app.services.meeting import get_meeting_by_id
from app.services.meetingParticipant import assert_role

logger = setup_logger()

VIEW_ROLES = [VaiTro.CHU_TRI, VaiTro.THU_KY]
RACI_ROLES = ("R", "A", "C", "I")
MAX_BLOCKS = 500
MAX_TEXT = 8000
MAX_HTML = 40000
ALIGNS = ("left", "center", "right", "justify")
LISTS = ("dash", "dot", "plus")  # gạch đầu dòng: "-", "•", "+"
INDENT_RANGE = (-5.0, 15.0)  # thụt lề kéo trên thước, đơn vị cm
MAX_TABLE = (300, 30)  # số hàng, số cột tối đa của định dạng bảng
_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{3,8}$")


def _clean_cells(raw, i, check):
    """Ma trận theo ô bảng (định dạng hoặc căn lề); toàn ô trống thì không lưu."""
    if raw is None:
        return None
    rows, cols = MAX_TABLE
    if not isinstance(raw, list) or len(raw) > rows or any(not isinstance(r, list) or len(r) > cols for r in raw):
        raise AppError(ErrorCode.VALIDATION_ERROR, f"Đoạn thứ {i}: định dạng bảng không hợp lệ.")
    out = [[check(c) for c in r] for r in raw]
    return out if any(any(c is not None for c in r) for r in out) else None


def _cell_html(value):
    if not isinstance(value, str) or not value.strip():
        return None
    if len(value) > MAX_HTML:
        raise AppError(ErrorCode.VALIDATION_ERROR, "Ô bảng dài quá giới hạn.")
    return sanitize_rich(value)[0]
MAX_TASK_NAME = 300

SEC_TIME = "I. Thời gian, địa điểm"
SEC_PEOPLE = "II. Thành phần tham dự"
SEC_CONTENT = "III. Nội dung cuộc họp"
SEC_CONCLUSION = "IV. Kết luận cuộc họp"
_HEADER_SECTION_RE = re.compile(r"thời\s*gian|địa\s*điểm|thành\s*phần", re.IGNORECASE)


def _vn(dt):
    return dt + timedelta(hours=7) if dt else None  # DB lưu UTC (naive), biên bản ghi giờ Việt Nam


def _gio_ngay(dt):
    """Kiểu ghi giờ của biên bản: "15 giờ 53, ngày 11 tháng 11 năm 2026"."""
    return f"{dt.hour:02} giờ {dt.minute:02}, ngày {dt.day:02} tháng {dt.month:02} năm {dt.year}" if dt else ""


# Phần đầu, phần cuối của biên bản theo mẫu Viện. Thư ký sửa được từng trường trên trang soạn.
META_FIELDS = {
    "co_quan": 200,  # cơ quan chủ quản
    "don_vi": 200,  # đơn vị tổ chức họp
    "so_hieu": 100,
    "dia_danh_ngay": 200,
    "tieu_de": 200,
    "phu_de": 300,
    "ket_thuc": 300,
    "chuc_danh_trai": 60,
    "ky_trai": 200,
    "chuc_danh_phai": 60,
    "ky_phai": 200,
    "noi_nhan": 1000,
}
DEFAULT_CO_QUAN = "TRƯỜNG ĐẠI HỌC BÌNH DƯƠNG"
DEFAULT_DON_VI = "VIỆN TRÍ TUỆ NHÂN TẠO VÀ CHUYỂN ĐỔI SỐ"


def _default_meta(meeting, info):
    start = _vn(meeting.bat_dau_thuc_te or meeting.thoi_gian_bat_dau)
    end = _vn(meeting.thoi_gian_ket_thuc)
    if end and start and end.date() == start.date():
        ket_thuc = f"Cuộc họp kết thúc lúc {end.hour:02} giờ {end.minute:02} cùng ngày."
    elif end:
        ket_thuc = f"Cuộc họp kết thúc lúc {_gio_ngay(end)}."
    else:
        ket_thuc = "Cuộc họp kết thúc lúc …… giờ …… cùng ngày."
    return {
        "co_quan": DEFAULT_CO_QUAN,
        "don_vi": DEFAULT_DON_VI,
        "so_hieu": "Số:        /BB-AIDTI",
        "dia_danh_ngay": (
            f"Thành phố Hồ Chí Minh, ngày {start.day:02} tháng {start.month:02} năm {start.year}" if start else ""
        ),
        "tieu_de": "BIÊN BẢN HỌP",
        "phu_de": meeting.tieu_de,
        "ket_thuc": ket_thuc,
        "chuc_danh_trai": "THƯ KÝ",
        "ky_trai": ", ".join(info["thu_ky"]),
        "chuc_danh_phai": "CHỦ TỌA",
        "ky_phai": ", ".join(info["chu_tri"]),
        "noi_nhan": "- BGH (báo cáo).\n- Lưu: VT AIDTI.",
    }


def _clean_meta(raw):
    if raw is None:
        return None
    if not isinstance(raw, dict):
        raise AppError(ErrorCode.VALIDATION_ERROR, "'meta' phải là một đối tượng.")
    out = {}
    for key, limit in META_FIELDS.items():
        if key in raw:
            value = raw[key]
            if value is not None and not isinstance(value, str):
                raise AppError(ErrorCode.VALIDATION_ERROR, f"'{key}' phải là chữ.")
            out[key] = (value or "").strip()[:limit]
    align = raw.get("align")
    if align is not None:
        if not isinstance(align, dict):
            raise AppError(ErrorCode.VALIDATION_ERROR, "'meta.align' phải là một đối tượng.")
        out["align"] = {k: v for k, v in align.items() if k in META_FIELDS and v in ALIGNS}
    # Ý kiến thành viên đã đưa vào biên bản ít nhất một lần (bỏ ra rồi thì không tự đưa lại nữa)
    seen = raw.get("y_kien_da_dua")
    if seen is not None:
        if not isinstance(seen, list) or len(seen) > 2000:
            raise AppError(ErrorCode.VALIDATION_ERROR, "'meta.y_kien_da_dua' phải là danh sách mã ý kiến.")
        out["y_kien_da_dua"] = sorted({int(x) for x in seen if isinstance(x, int) and not isinstance(x, bool)})
    # Định dạng (đậm, màu...) của từng trường: lọc như các đoạn, chữ thuần lấy lại từ HTML cho khớp.
    rich = raw.get("html")
    if rich is not None:
        if not isinstance(rich, dict):
            raise AppError(ErrorCode.VALIDATION_ERROR, "'meta.html' phải là một đối tượng.")
        out["html"] = {}
        for key, limit in META_FIELDS.items():
            value = rich.get(key)
            if not isinstance(value, str) or not value.strip():
                continue
            if len(value) > MAX_HTML:
                raise AppError(ErrorCode.VALIDATION_ERROR, f"'{key}' dài quá giới hạn.")
            clean, text = sanitize_rich(value)
            if clean and len(text) <= limit:
                out["html"][key] = clean
                out[key] = text
    return out


def _people(meeting_id):
    """Người dự họp, dùng làm danh sách để kéo vào từng đoạn."""
    out = []
    for p in MeetingParticipant.query.filter_by(meeting_id=meeting_id).all():
        user = p.user
        if not user:
            continue
        out.append(
            {
                "user_id": p.user_id,
                "ho_va_ten": user.ho_va_ten,
                "don_vi": user.don_vi.ten_don_vi if user.don_vi else "",
                "chuc_danh": p.chuc_danh or "",
                "roles": list(p.roles or []),
                "attendance_status": p.attendance_status,
                "hinh_thuc_tham_du": p.hinh_thuc_tham_du,
                "ly_do_vang_mat": p.ly_do_vang_mat,
            }
        )
    order = {VaiTro.CHU_TRI: 0, VaiTro.THU_KY: 1}
    out.sort(key=lambda x: (min([order.get(r, 2) for r in x["roles"]] or [2]), x["ho_va_ten"].lower()))
    return out


def event_info(meeting):
    """Người dự, nơi họp, giờ họp theo khuôn "sự kiện" của AI Meeting, để biên bản có đủ người và đúng tên."""
    start, end = _vn(meeting.bat_dau_thuc_te or meeting.thoi_gian_bat_dau), _vn(meeting.thoi_gian_ket_thuc)
    people = _people(meeting.id)
    return {
        "chu_tri": ", ".join(p["ho_va_ten"] for p in people if VaiTro.CHU_TRI in p["roles"]),
        "thu_ky": ", ".join(p["ho_va_ten"] for p in people if VaiTro.THU_KY in p["roles"]),
        "danh_sach_tham_gia": [
            {
                "ho_va_ten": p["ho_va_ten"],
                "chuc_danh": p["chuc_danh"] or p["don_vi"],
                "co_mat": p["attendance_status"] == TrangThaiDiemDanh.CO_MAT,
            }
            for p in people
        ],
        "dia_diem": meeting.dia_diem or "",
        "ngay_dien_ra": start.isoformat() if start else "",
        "thoi_gian": f"{start:%H:%M}-{end:%H:%M}" if start and end else "",
    }


def _meeting_info(meeting, people):
    def names(role):
        return [p["ho_va_ten"] for p in people if role in p["roles"]]

    start = _vn(meeting.bat_dau_thuc_te or meeting.thoi_gian_bat_dau)
    end = _vn(meeting.thoi_gian_ket_thuc)
    return {
        "tieu_de": meeting.tieu_de,
        "trang_thai": meeting.trang_thai,
        "bat_dau": start.strftime("%H:%M ngày %d/%m/%Y") if start else None,
        "ket_thuc_du_kien": end.strftime("%H:%M ngày %d/%m/%Y") if end else None,
        "dia_diem": meeting.dia_diem or "",
        "chu_tri": names(VaiTro.CHU_TRI),
        "thu_ky": names(VaiTro.THU_KY),
        "co_mat": sum(1 for p in people if p["attendance_status"] == TrangThaiDiemDanh.CO_MAT),
        "tong_so": len(people),
    }


# ---------------------------------------------------------------- dựng biên bản
def _header_blocks(meeting, people, info):
    """Mục I, II của biên bản theo mẫu, lấy từ dữ liệu thật của cuộc họp. Quốc hiệu, tiêu đề, chữ ký
    nằm ở editor_meta, không nằm trong các đoạn."""
    rows = []

    def add(loai, text, section=None):
        rows.append((loai, text, section))

    start = _vn(meeting.bat_dau_thuc_te or meeting.thoi_gian_bat_dau)
    add(LOAI_TIEU_DE, SEC_TIME + ":", SEC_TIME)
    add(LOAI_NOI_DUNG, f"Thời gian: {_gio_ngay(start)}.", SEC_TIME)
    add(LOAI_NOI_DUNG, f"Địa điểm: {info['dia_diem'] or '……'}.", SEC_TIME)
    add(LOAI_TIEU_DE, SEC_PEOPLE + ":", SEC_PEOPLE)
    def titled(role):
        # Kèm chức danh trong cuộc họp nếu có: "Nguyễn Văn A (Phó Hiệu trưởng)"
        return ", ".join(
            p["ho_va_ten"] + (f" ({p['chuc_danh']})" if p.get("chuc_danh") else "") for p in people if role in p["roles"]
        )

    add(LOAI_NOI_DUNG, f"Chủ tọa: {titled(VaiTro.CHU_TRI) or '……'}.", SEC_PEOPLE)
    add(LOAI_NOI_DUNG, f"Thư ký: {titled(VaiTro.THU_KY) or '……'}.", SEC_PEOPLE)

    present = [p for p in people if p["attendance_status"] == TrangThaiDiemDanh.CO_MAT]
    add(LOAI_NOI_DUNG, "Các thành viên:", SEC_PEOPLE)
    lines = ["| Stt | Họ và tên | Chức vụ/ Đơn vị | Ghi chú |", "|---|---|---|---|"]
    for i, p in enumerate(present, 1):
        note = "Dự trực tuyến" if p["hinh_thuc_tham_du"] == "TRUC_TUYEN" else ""
        position = ", ".join(x for x in (p.get("chuc_danh"), p["don_vi"]) if x)
        lines.append(f"| {i} | {p['ho_va_ten']} | {position} | {note} |")
    if not present:
        lines.append("| 1 |  |  |  |")
    add(LOAI_BANG, "\n".join(lines), SEC_PEOPLE)
    absent = [p for p in people if p["attendance_status"] != TrangThaiDiemDanh.CO_MAT]
    if absent:
        names = [p["ho_va_ten"] + (f" ({p['ly_do_vang_mat']})" if p["ly_do_vang_mat"] else "") for p in absent]
        add(LOAI_NOI_DUNG, "Các nhân sự vắng có lý do: " + "; ".join(names) + ".", SEC_PEOPLE)
    return rows


def _fold(text):
    text = unicodedata.normalize("NFD", (text or "").lower().replace("đ", "d"))
    return re.sub(r"\s+", " ", "".join(c for c in text if unicodedata.category(c) != "Mn")).strip()


def _suggest_assignees(block, people):
    """Gợi ý: người có họ tên xuất hiện trong đoạn thuộc mục Kết luận → người thực hiện (R).
    Chỉ là gợi ý để Thư ký sửa, không dùng để tự giao việc."""
    if block["loai"] != LOAI_NOI_DUNG or not block["trong_ket_luan"]:
        return
    text = f" {_fold(block['text'])} "
    for p in people:
        name = _fold(p["ho_va_ten"])
        if len(name.split()) >= 2 and f" {name} " in re.sub(r"[^\w ]", " ", text):
            block["assignees"].append(
                {"user_id": p["user_id"], "ho_va_ten": p["ho_va_ten"], "vai_tro": "R", "goi_y": True}
            )
            # Như khi Thư ký tự giao: đoạn chưa ai giữ A thì người thực hiện đầu tiên giữ luôn A
            if not any(a["vai_tro"] == "A" for a in block["assignees"]):
                block["assignees"].append(
                    {"user_id": p["user_id"], "ho_va_ten": p["ho_va_ten"], "vai_tro": "A", "goi_y": True}
                )
    if block["assignees"]:
        fill_task_fields(block)


def fill_task_fields(block, ref=None):
    """Đoạn có giao người mà chưa đặt tên việc, thời hạn: rút từ chính đoạn văn (Thư ký sửa lại được)."""
    if not (block.get("cong_viec") or "").strip():
        block["cong_viec"] = suggest_task_name(block.get("text"))[:MAX_TASK_NAME]
    if not block.get("thoi_han"):
        found = find_deadline(block.get("text"), ref)
        block["thoi_han"] = found.isoformat() if found else None
    return block


def assignment_problems(blocks):
    """Mỗi việc giao phải có đúng 1 người chịu trách nhiệm (A) và ít nhất 1 người thực hiện (R);
    tham vấn (C), được thông báo (I) có hay không đều được. Trả về danh sách lỗi theo đoạn."""
    out = []
    for b in blocks or []:
        people = [a for a in (b.get("assignees") or []) if isinstance(a, dict)]
        if b.get("loai") != LOAI_NOI_DUNG or not people:
            continue
        accountable = {a.get("user_id") for a in people if a.get("vai_tro") == "A"}
        miss = []
        if not any(a.get("vai_tro") == "R" for a in people):
            miss.append("chưa có người thực hiện (R)")
        if not accountable:
            miss.append("chưa có người chịu trách nhiệm (A)")
        elif len(accountable) > 1:
            miss.append("chỉ được một người chịu trách nhiệm (A)")
        if miss:
            text = re.sub(r"\s+", " ", b.get("text") or "").strip()
            out.append({"block_id": b.get("id"), "doan": text[:60] + ("…" if len(text) > 60 else ""), "loi": ", ".join(miss)})
    return out


def assert_assignments(blocks):
    problems = assignment_problems(blocks)
    if problems:
        first = problems[0]
        more = f" (và {len(problems) - 1} đoạn khác)" if len(problems) > 1 else ""
        raise AppError(
            ErrorCode.VALIDATION_ERROR,
            "Mỗi việc giao cần đúng 1 người chịu trách nhiệm (A) và ít nhất 1 người thực hiện (R). "
            'Đoạn "%s" %s%s.' % (first["doan"], first["loi"], more),
        )


def _body_from_ai(ai_blocks):
    """Phần thân của bản AI: bỏ quốc hiệu, tiêu đề, mục thời gian và thành phần (sẽ dựng lại từ dữ
    liệu cuộc họp) và bỏ khối chữ ký, nơi nhận ở cuối."""
    start = None
    for i, b in enumerate(ai_blocks):
        if b["loai"] != LOAI_TIEU_DE or not b["section"]:
            continue
        num = b["section"].split(".", 1)[0]
        if ROMAN_RE.match(num) and not _HEADER_SECTION_RE.search(b["section"]):
            start = i
            break
    if start is None:  # bản AI không chia mục: giữ các đoạn nội dung
        return [b for b in ai_blocks if b["loai"] == LOAI_NOI_DUNG]
    body = ai_blocks[start:]
    while body and body[-1]["loai"] == LOAI_KY_THUAT:
        body.pop()
    return body


def _assemble(header, body, people):
    blocks = []
    for loai, text, section in header:
        blocks.append(new_block("", loai, text, section, False))
    for b in body:
        nb = new_block("", b["loai"], b["text"], b["section"], b["trong_ket_luan"])
        _suggest_assignees(nb, people)
        blocks.append(nb)
    for i, b in enumerate(blocks, 1):
        b["id"] = f"b{i}"
    return blocks


def _empty_body():
    return [
        new_block("", LOAI_TIEU_DE, SEC_CONTENT + ":", SEC_CONTENT, False),
        new_block("", LOAI_NOI_DUNG, "(Ghi nội dung cuộc họp tại đây.)", SEC_CONTENT, False),
        new_block("", LOAI_TIEU_DE, SEC_CONCLUSION + ":", SEC_CONCLUSION, True),
        new_block("", LOAI_NOI_DUNG, "(Ghi kết luận, việc cần làm tại đây.)", SEC_CONCLUSION, True),
    ]


_OLD_SIGNATURE_RE = re.compile(r"^(THƯ KÝ|CHỦ TRÌ|CHỦ TỌA)\n", re.IGNORECASE)


def _drop_old_layout(blocks, meeting):
    """Biên bản nạp trước khi có mẫu (12/11/2026) còn tiêu đề và khối chữ ký nằm trong các đoạn;
    nay hai phần đó đã do phần đầu, phần cuối của mẫu đảm nhận nên bỏ đi để không hiện hai lần.
    Chỉ bỏ đúng các đoạn do bản cũ tự sinh: tiêu đề ở đầu và chữ ký ở cuối."""
    out = list(blocks)
    head = {"BIÊN BẢN HỌP", (meeting.tieu_de or "").strip()}
    while out and out[0].get("loai") == LOAI_TIEU_DE and (out[0].get("text") or "").strip() in head:
        out.pop(0)
    while out and out[-1].get("loai") == LOAI_KY_THUAT and _OLD_SIGNATURE_RE.match(out[-1].get("text") or ""):
        out.pop()
    return out


# ---------------------------------------------------------------- API
def document_payload(meeting, minutes, people=None):
    """Biên bản đã soạn (phần đầu, phần cuối theo mẫu + các đoạn) để xem: tab Biên bản trên web, app."""
    people = people if people is not None else _people(meeting.id)
    meta = _default_meta(meeting, _meeting_info(meeting, people))
    if minutes and minutes.editor_meta:
        meta.update(minutes.editor_meta)
    blocks = _drop_old_layout(minutes.blocks, meeting) if minutes and minutes.blocks else None
    return meta, blocks


def _payload(meeting, minutes, current_roles):
    from app.services.minutesComment import list_comments

    people = _people(meeting.id)
    status = minutes.trang_thai if minutes else None
    editable = not minutes or status == TrangThaiBienBan.DU_THAO
    info = _meeting_info(meeting, people)
    meta, blocks = document_payload(meeting, minutes, people)
    return {
        "meeting_info": info,
        "meta": meta,
        "people": people,
        "blocks": blocks,
        "minutes_status": status,
        "updated_at": minutes.to_dict()["updated_at"] if minutes else None,
        "my_roles": list(current_roles),
        "can_edit": VaiTro.THU_KY in current_roles and editable,
        # Ghi chú như Word: Chủ trì, Thư ký, khi biên bản chưa công bố
        "can_comment": bool(blocks) and status in (TrangThaiBienBan.DU_THAO, TrangThaiBienBan.CHO_DUYET),
        "can_review": VaiTro.CHU_TRI in current_roles and status == TrangThaiBienBan.CHO_DUYET,
        "comments": list_comments(meeting.id) if minutes else [],
        "ai_enabled": ai.is_enabled(),
    }


def get_editor(meeting_id, current_user_id):
    meeting = get_meeting_by_id(meeting_id)
    roles = assert_role(meeting_id, current_user_id, VIEW_ROLES)
    minutes = MeetingMinutes.query.filter_by(meeting_id=meeting_id).first()
    return _payload(meeting, minutes, roles)


def _editable_minutes(meeting_id, current_user_id, create=False):
    roles = assert_role(meeting_id, current_user_id, [VaiTro.THU_KY])
    minutes = MeetingMinutes.query.filter_by(meeting_id=meeting_id).first()
    if minutes and minutes.trang_thai != TrangThaiBienBan.DU_THAO:
        raise AppError(ErrorCode.INVALID_STATE, "Biên bản đã gửi duyệt hoặc đã công bố, không sửa được nữa.")
    if not minutes and create:
        minutes = MeetingMinutes(meeting_id=meeting_id, created_by=current_user_id)
        db.session.add(minutes)
    return minutes, roles


def import_blocks(meeting_id, current_user_id, source="ai"):
    """Nạp biên bản vào trang soạn. source="ai": lấy biên bản AI soạn từ các lượt nói; "blank": khung
    trống. Cả hai đều có phần đầu lấy từ dữ liệu cuộc họp. Ghi đè bản đang soạn."""
    if source not in ("ai", "blank"):
        raise AppError(ErrorCode.VALIDATION_ERROR, "source phải là 'ai' hoặc 'blank'.")
    meeting = get_meeting_by_id(meeting_id)
    minutes, roles = _editable_minutes(meeting_id, current_user_id, create=True)
    people = _people(meeting_id)
    info = _meeting_info(meeting, people)

    if source == "ai":
        try:
            docx_bytes = ai.export_transcript(meeting.effective_ai_meeting_id, fmt="docx", event=event_info(meeting))
        except AIMeetingError as e:
            db.session.rollback()
            raise AppError(ErrorCode.INVALID_STATE, str(e))
        try:
            body = _body_from_ai(segment(docx_to_text(docx_bytes)))
        except Exception as e:
            db.session.rollback()
            logger.error(f"Không đọc được biên bản AI của cuộc họp {meeting_id}: {e}")
            raise AppError(ErrorCode.INVALID_STATE, "Không đọc được file biên bản do AI trả về.")
        if not body:
            db.session.rollback()
            raise AppError(ErrorCode.INVALID_STATE, "Biên bản AI trả về không có nội dung.")
    else:
        body = _empty_body()

    try:
        minutes.blocks = _assemble(_header_blocks(meeting, people, info), body, people)
        minutes.editor_meta = None  # nạp lại thì phần đầu, phần cuối về mặc định theo cuộc họp
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi lưu biên bản: {e}")
    return _payload(meeting, minutes, roles)


def _clean_blocks(raw, member_names):
    if not isinstance(raw, list):
        raise AppError(ErrorCode.VALIDATION_ERROR, "'blocks' phải là một danh sách.")
    if len(raw) > MAX_BLOCKS:
        raise AppError(ErrorCode.VALIDATION_ERROR, f"Biên bản tối đa {MAX_BLOCKS} đoạn.")
    out, seen = [], set()
    for i, b in enumerate(raw, 1):
        if not isinstance(b, dict):
            raise AppError(ErrorCode.VALIDATION_ERROR, f"Đoạn thứ {i} không hợp lệ.")
        loai = b.get("loai")
        if loai not in LOAI_HOP_LE:
            raise AppError(ErrorCode.VALIDATION_ERROR, f"Đoạn thứ {i} có loại không hợp lệ.")
        # Đoạn có định dạng (đậm, nghiêng, màu...): chữ thuần lấy từ HTML đã lọc để hai bản luôn khớp nhau.
        rich, text = None, b.get("text")
        if loai != LOAI_BANG and isinstance(b.get("html"), str) and b["html"].strip():
            if len(b["html"]) > MAX_HTML:
                raise AppError(ErrorCode.VALIDATION_ERROR, f"Đoạn thứ {i} dài quá giới hạn.")
            rich, text = sanitize_rich(b["html"])
        if not isinstance(text, str) or not text.strip():
            raise AppError(ErrorCode.VALIDATION_ERROR, f"Đoạn thứ {i} đang trống, hãy nhập nội dung hoặc xoá đoạn.")
        text = text.strip()
        if len(text) > MAX_TEXT:
            raise AppError(ErrorCode.VALIDATION_ERROR, f"Đoạn thứ {i} dài quá {MAX_TEXT} ký tự.")

        assignees, used = [], set()
        for a in b.get("assignees") or []:
            uid = a.get("user_id") if isinstance(a, dict) else None
            role = str(a.get("vai_tro") or "").upper() if isinstance(a, dict) else ""
            if uid not in member_names:
                raise AppError(ErrorCode.VALIDATION_ERROR, f"Đoạn thứ {i}: có người được gán không thuộc cuộc họp.")
            if role not in RACI_ROLES:
                raise AppError(ErrorCode.VALIDATION_ERROR, f"Đoạn thứ {i}: vai trò phải là R, A, C hoặc I.")
            if (uid, role) in used:
                continue
            used.add((uid, role))
            # Tên lấy từ hệ thống, không tin tên trình duyệt gửi lên.
            assignees.append({"user_id": uid, "ho_va_ten": member_names[uid], "vai_tro": role, "goi_y": bool(a.get("goi_y"))})
        if assignees and loai != LOAI_NOI_DUNG:
            raise AppError(ErrorCode.VALIDATION_ERROR, f"Đoạn thứ {i}: chỉ gán người vào đoạn nội dung.")

        align = b.get("align") or None
        if align is not None and align not in ALIGNS:
            raise AppError(ErrorCode.VALIDATION_ERROR, f"Đoạn thứ {i}: căn lề phải là left, center, right hoặc justify.")

        bullet = b.get("list") or None
        if bullet is not None and bullet not in LISTS:
            raise AppError(ErrorCode.VALIDATION_ERROR, f"Đoạn thứ {i}: kiểu gạch đầu dòng không hợp lệ.")
        indent = b.get("indent") or None
        if indent is not None:
            try:
                lo, hi = INDENT_RANGE
                indent = {k: round(min(hi, max(lo, float(indent[k]))), 2) for k in ("left", "first")}
            except (TypeError, ValueError, KeyError):
                raise AppError(ErrorCode.VALIDATION_ERROR, f"Đoạn thứ {i}: thụt lề không hợp lệ.")

        cells_html = cell_align = cell_bg = None
        if loai == LOAI_BANG:
            cells_html = _clean_cells(b.get("cells_html"), i, _cell_html)
            cell_align = _clean_cells(b.get("cell_align"), i, lambda v: v if v in ALIGNS else None)
            cell_bg = _clean_cells(b.get("cell_bg"), i, lambda v: v if isinstance(v, str) and _COLOR_RE.match(v) else None)

        deadline = b.get("thoi_han") or None
        if deadline is not None:
            try:
                deadline = date.fromisoformat(str(deadline)[:10]).isoformat()
            except ValueError:
                raise AppError(ErrorCode.VALIDATION_ERROR, f"Đoạn thứ {i}: thời hạn phải có dạng năm-tháng-ngày.")

        bid = b.get("id")
        if not isinstance(bid, str) or not re.fullmatch(r"[A-Za-z0-9_.-]{1,40}", bid) or bid in seen:
            n = i
            bid = f"b{n}"
            while bid in seen:
                n += 1
                bid = f"b{n}"
        seen.add(bid)
        section = b.get("section")
        opinion = b.get("y_kien_id")
        opinion = opinion if isinstance(opinion, int) and not isinstance(opinion, bool) and loai == LOAI_NOI_DUNG else None
        out.append(
            {
                "id": bid,
                "loai": loai,
                "section": str(section)[:300] if section else None,
                "trong_ket_luan": bool(b.get("trong_ket_luan")),
                "text": text,
                "html": rich,
                "align": align if loai != LOAI_BANG else None,
                "list": bullet if loai != LOAI_BANG else None,
                "indent": indent if loai != LOAI_BANG else None,
                "cells_html": cells_html,
                "cell_align": cell_align,
                "cell_bg": cell_bg,
                "assignees": assignees,
                "cong_viec": str(b.get("cong_viec") or "").strip()[:MAX_TASK_NAME],
                "thoi_han": deadline,
                "y_kien_id": opinion,
            }
        )
    return out


def save_blocks(meeting_id, data, current_user_id):
    meeting = get_meeting_by_id(meeting_id)
    minutes, roles = _editable_minutes(meeting_id, current_user_id)
    if not minutes or not minutes.blocks:
        raise AppError(ErrorCode.INVALID_STATE, "Chưa nạp biên bản vào trang soạn.")
    members = {p["user_id"]: p["ho_va_ten"] for p in _people(meeting_id)}
    blocks = _clean_blocks((data or {}).get("blocks"), members)
    if not blocks:
        raise AppError(ErrorCode.VALIDATION_ERROR, "Biên bản phải có ít nhất một đoạn.")
    meta = _clean_meta((data or {}).get("meta"))
    try:
        minutes.blocks = blocks
        if meta is not None:
            minutes.editor_meta = {**(minutes.editor_meta or {}), **meta}
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi lưu biên bản: {e}")
    return _payload(meeting, minutes, roles)
