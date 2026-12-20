"""Đọc biên bản .docx do AI Meeting sinh và cắt thành các ĐOẠN (block) theo cấu trúc tài liệu, để
Thư ký sửa nội dung và gán người ngay trên web (trang Soạn biên bản).

Chuyển từ bộ cắt của Hệ thống báo cáo thông minh (chatbotGV: ai_models/meeting_minutes/segmenter.py),
giữ nguyên hai nguyên tắc:
1. KHÔNG vứt đoạn nào: mọi đoạn đều được trả về, chỉ gắn nhãn `loai`; ghép các đoạn theo thứ tự là
   dựng lại nguyên văn biên bản.
2. KHÔNG dò từ khoá ("Giao", "Thống nhất"...) để đoán đoạn nào là công việc. Tín hiệu là VỊ TRÍ:
   `trong_ket_luan` = đoạn nằm trong mục "Kết luận cuộc họp".

Một block:
    {"id": "b7", "loai": "noi_dung", "section": "IV. Kết luận cuộc họp", "trong_ket_luan": True,
     "text": "...", "assignees": [], "cong_viec": "", "thoi_han": None}
"""

import io
import re
import unicodedata
import zipfile
from xml.etree import ElementTree

LOAI_TIEU_DE = "tieu_de"  # dòng tiêu đề mục
LOAI_NOI_DUNG = "noi_dung"  # đoạn văn nội dung
LOAI_BANG = "bang"  # bảng (vd Thành phần tham dự)
LOAI_KY_THUAT = "ky_thuat"  # quốc hiệu, số hiệu, chữ ký, nơi nhận
LOAI_HOP_LE = {LOAI_TIEU_DE, LOAI_NOI_DUNG, LOAI_BANG, LOAI_KY_THUAT}

_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"

_VI_LOWER = "a-zàáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệđìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ"
BULLET_START_RE = re.compile(r"^(?:[-+*•]\s+|\d+[.\)]\s+|[a-zA-Z][.\)]\s+)")
BOLD_LINE_RE = re.compile(r"^\*\*.+\*\*\s*:?\s*$")
HEADING_LINE_RE = re.compile(r"^(?:[IVXLC]{1,5}|\d{1,2})(?:\s*\.\s*\d{1,2})*\s*[.)]\s*\S.{0,120}:\s*$")
HEADING_NUM_RE = re.compile(r"^((?:[IVXLC]{1,5}|\d{1,2})(?:\s*\.\s*\d{1,2})*)\s*[.)]\s*(.+)$")
ROMAN_RE = re.compile(r"^[IVXLC]+$")
CONCLUSION_RE = re.compile(r"kết\s*luận", re.IGNORECASE)
PHIEN_RE = re.compile(r"^PHIÊN\s", re.IGNORECASE)
CONCLUSION_END_RE = re.compile(
    r"^(?:cuộc\s*họp\s*kết\s*thúc|thư\s*ký|chủ\s*tọa|nơi\s*nhận|t/?m\.?\s|xác\s*nhận)", re.IGNORECASE
)
SIGNATURE_RE = re.compile(
    r"(?:thư\s*ký.*chủ\s*tọa|chủ\s*tọa.*thư\s*ký|\(ký\s*và\s*ghi\s*rõ\s*họ\s*tên\)|^nơi\s*nhận:|^-\s*bgh|^-\s*lưu:\s*vt)",
    re.IGNORECASE | re.DOTALL,
)
TABLE_RE = re.compile(r"^\s*\|.*\|", re.MULTILINE)
MIN_BLOCK_LEN = 10
MAX_HEADING_LEN = 150


# ---------------------------------------------------------------- .docx → văn bản
def _paragraph_text(p):
    """Chữ của một đoạn; đoạn in đậm toàn bộ được bọc ** ** để bộ cắt nhận ra dòng tiêu đề."""
    parts, all_bold, has_text = [], True, False
    for r in p.iter(f"{_W}r"):
        text = "".join(
            (t.text or "") if t.tag == f"{_W}t" else ("\t" if t.tag == f"{_W}tab" else "\n" if t.tag == f"{_W}br" else "")
            for t in r
        )
        if not text:
            continue
        parts.append(text)
        if text.strip():
            has_text = True
            rpr = r.find(f"{_W}rPr")
            b = rpr.find(f"{_W}b") if rpr is not None else None
            if b is None or b.get(f"{_W}val") in ("0", "false"):
                all_bold = False
    text = "".join(parts).strip()
    if text and has_text and all_bold and "\n" not in text and len(text) <= MAX_HEADING_LEN:
        return f"**{text}**"
    return text


def _cell_text(tc):
    return " ".join(t for t in (_paragraph_text(p).strip("*") for p in tc.iter(f"{_W}p")) if t).replace("|", "/")


def _table_markdown(tbl):
    rows = [[_cell_text(tc) for tc in tr.findall(f"{_W}tc")] for tr in tbl.findall(f"{_W}tr")]
    rows = [r for r in rows if any(c.strip() for c in r)]
    if not rows:
        return ""
    width = max(len(r) for r in rows)
    rows = [r + [""] * (width - len(r)) for r in rows]
    lines = ["| " + " | ".join(rows[0]) + " |", "|" + "---|" * width]
    lines += ["| " + " | ".join(r) + " |" for r in rows[1:]]
    return "\n".join(lines)


def _is_layout_table(tbl):
    """Bảng không kẻ khung dùng để dàn trang (quốc hiệu hai cột, khối chữ ký) → đọc như đoạn văn."""
    rows = tbl.findall(f"{_W}tr")
    return len(rows) <= 2 and all(len(tr.findall(f"{_W}tc")) <= 2 for tr in rows)


def docx_to_text(docx_bytes):
    """Văn bản của file .docx: mỗi đoạn cách nhau một dòng trống, bảng dữ liệu thành bảng markdown."""
    with zipfile.ZipFile(io.BytesIO(docx_bytes)) as z:
        root = ElementTree.fromstring(z.read("word/document.xml"))
    body = root.find(f"{_W}body")
    out = []
    for el in body:
        if el.tag == f"{_W}p":
            text = _paragraph_text(el)
            if text:
                out.append(text)
        elif el.tag == f"{_W}tbl":
            if _is_layout_table(el):
                for tc in el.iter(f"{_W}tc"):
                    text = "\n".join(t for t in (_paragraph_text(p).strip("*") for p in tc.iter(f"{_W}p")) if t)
                    if text:
                        out.append(text)
            else:
                md = _table_markdown(el)
                if md:
                    out.append(md)
    return "\n\n".join(out)


# ---------------------------------------------------------------- cắt đoạn
def _rebuild_paragraphs(text):
    text = unicodedata.normalize("NFC", str(text)).replace("\r\n", "\n").replace("\r", "\n")
    out, just_blank = "", True
    for line in text.split("\n"):
        l = line.strip()
        if not l:
            if not out.endswith("\n\n"):
                out += "\n\n"
            just_blank = True
            continue
        if BOLD_LINE_RE.match(l) or HEADING_LINE_RE.match(l):
            if out and not out.endswith("\n\n"):
                out += "\n\n"
            out += l + "\n\n"
            just_blank = True
            continue
        sep = "" if out.endswith("\n\n") else "\n"
        if BULLET_START_RE.match(l):
            out += sep + l
        elif not just_blank and out and not re.search(r"[.!?:–—|]\s*$", out) and re.match(rf"^[{_VI_LOWER}\d]", l):
            out += " " + l  # dòng nối tiếp của câu bị ngắt
        else:
            out += sep + l
        just_blank = False
    return out.strip()


def _detect_section(para):
    """Tiêu đề mục = dòng đơn, ngắn, mở đầu bằng đánh số, và (kết thúc ':' hoặc in đậm hoặc ngắn,
    không kết thúc bằng '.'). Nhờ điều kiện cuối, câu giao việc đánh số "1. Giao ... ." không bị
    nhận nhầm là tiêu đề."""
    s = para.strip()
    if "\n" in s or len(s) > MAX_HEADING_LEN:
        return None
    is_md = bool(re.match(r"^#{1,6}\s", s)) or (s.startswith("**") and s.endswith("**"))
    s_clean = re.sub(r"^#{1,6}\s*", "", s).strip().strip("*").strip()
    m = HEADING_NUM_RE.match(s_clean)
    if not m:
        return None
    num, title = m.group(1), m.group(2).strip()
    ends_colon = title.endswith(":")
    title = title.rstrip(":").strip()
    if len(title) < 2:
        return None
    short_no_period = (not title.endswith(".")) and len(title.split()) <= 10
    if not (ends_colon or is_md or short_no_period):
        return None
    num = num.replace(" ", "")
    return {"label": f"{num}. {title}", "num": num, "title": title}


def new_block(block_id, loai, text, section=None, trong_ket_luan=False):
    return {
        "id": block_id,
        "loai": loai,
        "section": section,
        "trong_ket_luan": bool(trong_ket_luan),
        "text": text,
        "assignees": [],
        "cong_viec": "",
        "thoi_han": None,
    }


def segment(md_text):
    """Cắt văn bản biên bản thành danh sách block (xem mô tả đầu file)."""
    if not md_text or not md_text.strip():
        return []
    raw_text = _rebuild_paragraphs(md_text)
    blocks, section, in_conclusion, in_footer = [], None, False, False
    for para in (b.strip() for b in re.split(r"\n{2,}", raw_text)):
        if not para:
            continue
        head = _detect_section(para)
        text = para
        if in_footer and not (head and ROMAN_RE.match(head["num"])):
            blocks.append(new_block(f"b{len(blocks) + 1}", LOAI_KY_THUAT, para.strip("*").strip(), section, False))
            continue
        if head:
            section, loai = head["label"], LOAI_TIEU_DE
            text = para.strip("*").strip()
            # Tiêu đề con ("4.1. ...") không làm thoát mục Kết luận, chỉ tiêu đề cấp La Mã khác mới đóng.
            if CONCLUSION_RE.search(head["title"]):
                in_conclusion, in_footer = True, False
            elif ROMAN_RE.match(head["num"]):
                in_conclusion, in_footer = False, False
        elif BOLD_LINE_RE.match(para):
            loai, text = LOAI_TIEU_DE, para.strip("*").strip()
            if PHIEN_RE.match(text):
                in_conclusion, in_footer = False, False
                section = text.rstrip(":").strip()
        elif in_footer or SIGNATURE_RE.search(para) or (in_conclusion and CONCLUSION_END_RE.match(para)):
            in_conclusion, in_footer, loai = False, True, LOAI_KY_THUAT
        elif TABLE_RE.match(para):
            loai = LOAI_BANG
        elif len(para) < MIN_BLOCK_LEN:
            loai = LOAI_KY_THUAT
        else:
            loai = LOAI_NOI_DUNG
        blocks.append(new_block(f"b{len(blocks) + 1}", loai, text, section, in_conclusion))
    return blocks
