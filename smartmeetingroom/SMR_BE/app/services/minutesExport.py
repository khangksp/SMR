"""Xuất biên bản từ trang Soạn biên bản ra Word (.docx) và PDF.

Bản xuất phải giống trang soạn: cùng khổ A4, lề, phông, cỡ chữ, khoảng cách dòng và cùng độ rộng cột bảng
(xem LAYOUT bên dưới, trang web dùng đúng các số này trong SMR_FE/src/pages/meetings/minutesLayout.ts).
PDF được chuyển từ chính file Word (LibreOffice trên máy chủ, hoặc Word trên máy Windows khi phát triển)
nên PDF và Word giống nhau từng dòng.
"""

import io
import os
import re
import shutil
import subprocess
import tempfile
from html.parser import HTMLParser

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

from app.helpers.errors import AppError, ErrorCode
from app.helpers.logger import setup_logger
from app.services.minutesEditor import get_editor

logger = setup_logger()

# ------------------------------------------------------------------ bố cục dùng chung với trang soạn
LAYOUT = {
    "page_w": 21.0,
    "page_h": 29.7,
    "margin_top": 2.0,
    "margin_bottom": 2.0,
    "margin_left": 3.0,
    "margin_right": 2.0,
    "font": "Times New Roman",
    "size": 13,  # pt, chữ nội dung
    "line": 1.5,  # khoảng cách dòng = 1,5 x cỡ chữ (cố định)
    "head_size": 12,  # tên cơ quan, quốc hiệu
    "title_size": 14,  # "BIÊN BẢN HỌP"
    "table_size": 12,
    "small_size": 11,  # ghi chú nhỏ, nơi nhận
    "head_cols": (6.9, 9.6),  # cm: cột trái (cơ quan), cột phải (quốc hiệu)
    "head_indent": -0.5,  # cm: phần đầu lấn ra lề trái để tên trường, quốc hiệu nằm trên một dòng
    "head_pad": 0.1,  # cm: lề trong ô phần đầu
    "rule_w": 2.5,  # cm: gạch dưới tên đơn vị
    "table_indent": 0.75,  # cm: bảng lùi vào như đoạn nội dung
    "stt_w": 1.2,  # cm: cột Stt
    "cell_pad": 0.19,  # cm: lề trong ô (mặc định của Word)
    "list_text": 0.7,  # cm: chữ của dòng gạch đầu dòng cách lề đoạn
    "list_mark": 0.2,  # cm: dấu gạch cách lề đoạn
    "heading_before": 6,  # pt: khoảng trên đề mục
    "head_after": 10,  # pt: sau phần quốc hiệu
    "title_before": 14,
    "foot_before": 8,
    "sign_before": 14,
    "sign_gap": 48,  # pt: chỗ ký
    "nhan_before": 16,
}
TEXT_W = LAYOUT["page_w"] - LAYOUT["margin_left"] - LAYOUT["margin_right"]
DEFAULT_INDENT = {"noi_dung": (0.75, 0.0)}
LIST_MARKS = {"dash": "-", "dot": "•", "plus": "+"}
ALIGN = {
    "left": WD_ALIGN_PARAGRAPH.LEFT,
    "center": WD_ALIGN_PARAGRAPH.CENTER,
    "right": WD_ALIGN_PARAGRAPH.RIGHT,
    "justify": WD_ALIGN_PARAGRAPH.JUSTIFY,
}


def table_col_widths(rows, total=None):
    """Độ rộng cột bảng (cm) — cùng công thức với trang soạn (minutesLayout.ts: tableColWidths)."""
    total = TEXT_W - LAYOUT["table_indent"] if total is None else total
    n = max((len(r) for r in rows), default=1)
    stt = bool(rows) and re.fullmatch(r"(?i)stt|tt", (rows[0][0] if rows[0] else "").strip() or "") is not None
    weights = []
    for c in range(n):
        longest = max((len((r[c] if c < len(r) else "").strip()) for r in rows), default=0)
        weights.append(min(max(longest, 4), 40))
    # cột phải chứa vừa từ dài nhất của nó (ước 0,24 cm mỗi ký tự ở cỡ 12 + lề trong ô)
    mins = []
    for c in range(n):
        word = max((len(wd) for r in rows for wd in (r[c] if c < len(r) else "").split()), default=0)
        mins.append(min(round(word * 0.24 + 0.5, 2), 6.0))
    fixed = LAYOUT["stt_w"] if stt and n > 1 else 0.0
    idx = [i for i in range(n) if not (fixed and i == 0)]
    room = total - fixed
    total_w = sum(weights[i] for i in idx)
    widths = {i: room * weights[i] / total_w for i in idx}
    short = {i: mins[i] - widths[i] for i in idx if widths[i] < mins[i]}
    if short:
        spare = {i: widths[i] - mins[i] for i in idx if i not in short and widths[i] > mins[i]}
        need, have = sum(short.values()), sum(spare.values())
        take = min(need, have)
        for i in short:
            widths[i] += short[i] * (take / need)
        for i in spare:
            widths[i] -= spare[i] * (take / have) if have else 0
    out = [round(widths[i], 2) for i in idx]
    return ([fixed] if fixed else []) + out


def parse_table(text):
    rows = []
    for line in (text or "").split("\n"):
        t = line.strip()
        if not t.startswith("|") or re.match(r"^\|\s*:?-{2,}", t):
            continue
        rows.append([c.strip() for c in t.strip("|").split("|")])
    width = max((len(r) for r in rows), default=1)
    return [r + [""] * (width - len(r)) for r in rows]


# ------------------------------------------------------------------ chữ có định dạng → các đoạn chữ của Word
def _color(value):
    v = (value or "").strip().lower()
    m = re.fullmatch(r"#([0-9a-f]{3}|[0-9a-f]{6})", v)
    if m:
        h = m.group(1)
        return h if len(h) == 6 else "".join(ch * 2 for ch in h)
    m = re.fullmatch(r"rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)", v)
    if m:
        if m.group(4) is not None and float(m.group(4)) == 0:
            return None
        return "".join(f"{int(x):02x}" for x in m.group(1, 2, 3))
    named = {"red": "ff0000", "black": "000000", "blue": "0000ff", "green": "008000", "white": "ffffff"}
    return named.get(v)


def _style(css):
    out = {}
    for decl in (css or "").split(";"):
        if ":" not in decl:
            continue
        k, v = (x.strip().lower() for x in decl.split(":", 1))
        if k == "font-weight" and v in ("bold", "700"):
            out["b"] = True
        elif k == "font-style" and v == "italic":
            out["i"] = True
        elif k.startswith("text-decoration") and "underline" in v:
            out["u"] = True
        elif k.startswith("text-decoration") and "line-through" in v:
            out["s"] = True
        elif k == "color":
            out["color"] = _color(v)
        elif k == "background-color":
            out["bg"] = _color(v)
        elif k == "font-family":
            out["font"] = v.split(",")[0].strip().strip("\"'").title() if v else None
    return out


class _Runs(HTMLParser):
    """Đọc HTML đã lọc của trang soạn: mỗi đoạn chữ cùng định dạng thành một run, <br> thành xuống dòng."""

    TAGS = {"b": {"b": True}, "strong": {"b": True}, "i": {"i": True}, "em": {"i": True}, "u": {"u": True}, "s": {"s": True}, "strike": {"s": True}}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = [{}]
        self.runs = []  # (text, style) ; text "\n" = xuống dòng

    def handle_starttag(self, tag, attrs):
        if tag == "br":
            self.runs.append(("\n", dict(self.stack[-1])))
            return
        st = dict(self.stack[-1])
        st.update(self.TAGS.get(tag, {}))
        a = dict(attrs)
        if a.get("style"):
            st.update({k: v for k, v in _style(a["style"]).items() if v is not None})
        if tag == "font" and a.get("color"):
            st["color"] = _color(a["color"])
        self.stack.append(st)

    def handle_startendtag(self, tag, attrs):
        if tag == "br":
            self.runs.append(("\n", dict(self.stack[-1])))

    def handle_endtag(self, tag):
        if tag != "br" and len(self.stack) > 1:
            self.stack.pop()

    def handle_data(self, data):
        if data:
            self.runs.append((data.replace("\xa0", " "), dict(self.stack[-1])))


def html_runs(html_text, plain):
    if not html_text:
        return [(plain or "", {})]
    p = _Runs()
    p.feed(html_text)
    p.close()
    return p.runs


def _shade(run_or_cell_el, fill):
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    run_or_cell_el.append(shd)


def _set_font(run, name, size=None):
    run.font.name = name
    rpr = run._element.get_or_add_rPr()
    fonts = rpr.find(qn("w:rFonts"))
    if fonts is None:
        fonts = OxmlElement("w:rFonts")
        rpr.insert(0, fonts)
    for attr in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
        fonts.set(qn(attr), name)
    if size:
        run.font.size = Pt(size)


def add_runs(par, html_text, plain, size, base=None, caps=False):
    base = base or {}
    for text, st in html_runs(html_text, plain):
        style = {**base, **st}
        if text == "\n":
            par.add_run().add_break()
            continue
        for k, piece in enumerate(text.split("\n")):
            if k:
                par.add_run().add_break()
            if not piece:
                continue
            run = par.add_run(piece)
            _set_font(run, style.get("font") or LAYOUT["font"], size)
            run.bold = bool(style.get("b")) or None
            run.italic = bool(style.get("i")) or None
            run.underline = bool(style.get("u")) or None
            if style.get("s"):
                run.font.strike = True
            if caps:
                run.font.all_caps = True
            if style.get("color"):
                run.font.color.rgb = RGBColor.from_string(style["color"].upper())
            if style.get("bg"):
                _shade(run._element.get_or_add_rPr(), style["bg"])


# ------------------------------------------------------------------ đoạn văn
def _fmt(par, size, align=None, left=0.0, first=0.0, before=0, after=0, line_pt=None):
    pf = par.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    pf.line_spacing = Pt(line_pt or size * LAYOUT["line"])
    pf.left_indent = Cm(left)
    pf.first_line_indent = Cm(first)
    pf.right_indent = Cm(0)
    pf.widow_control = True
    if align:
        par.alignment = ALIGN[align]


def _para(container, html_text, plain, size, align=None, base=None, caps=False, **kw):
    par = container.add_paragraph()
    _fmt(par, size, align, **kw)
    add_runs(par, html_text, plain, size, base, caps)
    return par


def _no_borders(table):
    tbl_pr = table._tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        el = OxmlElement(f"w:{edge}")
        el.set(qn("w:val"), "nil")
        borders.append(el)
    tbl_pr.append(borders)


def _fixed_table(table, widths, indent=0.0, pad=None):
    table.autofit = False
    tbl_pr = table._tbl.tblPr
    layout = OxmlElement("w:tblLayout")
    layout.set(qn("w:type"), "fixed")
    tbl_pr.append(layout)
    tw = OxmlElement("w:tblW")
    tw.set(qn("w:w"), str(int(sum(widths) * 567)))
    tw.set(qn("w:type"), "dxa")
    tbl_pr.append(tw)
    pad = LAYOUT["cell_pad"] if pad is None else pad
    # Word đặt viền trái bảng lùi ra ngoài đúng bằng lề trong ô: cộng lại để viền trùng với trang soạn
    ind = OxmlElement("w:tblInd")
    ind.set(qn("w:w"), str(int(round((indent + pad) * 567))))
    ind.set(qn("w:type"), "dxa")
    tbl_pr.append(ind)
    # lề trong ô cố định, giống trang soạn
    mar = OxmlElement("w:tblCellMar")
    for side, val in (("top", 0), ("bottom", 0), ("left", pad), ("right", pad)):
        el = OxmlElement(f"w:{side}")
        el.set(qn("w:w"), str(int(val * 567)))
        el.set(qn("w:type"), "dxa")
        mar.append(el)
    tbl_pr.append(mar)
    grid = table._tbl.tblGrid
    for k, gc in enumerate(grid.findall(qn("w:gridCol"))):
        gc.set(qn("w:w"), str(int(widths[k] * 567)))
    for row in table.rows:
        for k, cell in enumerate(row.cells):
            cell.width = Cm(widths[k])


def _clear_cell(cell):
    for p in list(cell.paragraphs):
        p._element.getparent().remove(p._element)


def _block(doc, b):
    loai = b.get("loai")
    text = b.get("text") or ""
    if loai == "bang":
        _table_block(doc, b)
        return
    left, first = DEFAULT_INDENT.get(loai, (0.0, 0.0))
    if b.get("indent"):
        left, first = float(b["indent"]["left"]), float(b["indent"]["first"])
    size = LAYOUT["size"] if loai != "ky_thuat" else LAYOUT["small_size"] + 1
    align = b.get("align") or ("justify" if loai == "noi_dung" else "left")
    base = {"b": True} if loai == "tieu_de" else {}
    if loai == "ky_thuat":
        base["color"] = "555555"
    before = LAYOUT["heading_before"] if loai == "tieu_de" else 0
    mark = LIST_MARKS.get(b.get("list") or "")
    if mark:
        # Gạch đầu dòng: dấu ở lề + 0,2 cm, chữ thẳng hàng ở lề + 0,7 cm (thụt treo như Word)
        par = doc.add_paragraph()
        _fmt(par, size, align, left=left + LAYOUT["list_text"], first=LAYOUT["list_mark"] - LAYOUT["list_text"], before=before)
        par.paragraph_format.tab_stops.add_tab_stop(Cm(left + LAYOUT["list_text"]))
        run = par.add_run(f"{mark}\t")
        _set_font(run, LAYOUT["font"], size)
        add_runs(par, b.get("html"), text, size, base)
        return
    _para(doc, b.get("html"), text, size, align, base, left=left, first=first, before=before)


def _table_block(doc, b):
    rows = parse_table(b.get("text") or "")
    if not rows:
        return
    widths = table_col_widths(rows)
    table = doc.add_table(rows=len(rows), cols=len(widths))
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.LEFT
    _fixed_table(table, widths, LAYOUT["table_indent"])
    stt = re.fullmatch(r"(?i)stt|tt", rows[0][0].strip()) is not None
    size = LAYOUT["table_size"]
    for r, row in enumerate(rows):
        for c, txt in enumerate(row[: len(widths)]):
            cell = table.cell(r, c)
            _clear_cell(cell)
            align = (b.get("cell_align") or [[]])[r][c] if r < len(b.get("cell_align") or []) and c < len((b.get("cell_align") or [])[r]) else None
            html_cell = (b.get("cells_html") or [[]])[r][c] if r < len(b.get("cells_html") or []) and c < len((b.get("cells_html") or [])[r]) else None
            bg = (b.get("cell_bg") or [[]])[r][c] if r < len(b.get("cell_bg") or []) and c < len((b.get("cell_bg") or [])[r]) else None
            default_align = "center" if r == 0 or (stt and c == 0) else "left"
            par = cell.add_paragraph()
            _fmt(par, size, align or default_align)
            add_runs(par, html_cell, txt, size, {"b": True} if r == 0 else {})
            if bg:
                _shade(cell._tc.get_or_add_tcPr(), bg.lstrip("#"))
    # khoảng nhỏ sau bảng như trang soạn
    gap = doc.add_paragraph()
    _fmt(gap, 6, line_pt=6)


# ------------------------------------------------------------------ phần đầu, phần cuối theo mẫu
def _meta(meta, key):
    return (meta.get("html") or {}).get(key), meta.get(key) or "", (meta.get("align") or {}).get(key)


def _header(doc, meta):
    lw, rw = LAYOUT["head_cols"]
    t = doc.add_table(rows=1, cols=2)
    _no_borders(t)
    _fixed_table(t, [lw, rw], LAYOUT["head_indent"], LAYOUT["head_pad"])
    left, right = t.cell(0, 0), t.cell(0, 1)
    _clear_cell(left)
    _clear_cell(right)
    hs = LAYOUT["head_size"]
    h, p, a = _meta(meta, "co_quan")
    _para(left, h, p, hs, a or "center", caps=True)
    h, p, a = _meta(meta, "don_vi")
    _para(left, h, p, hs, a or "center", {"b": True}, caps=True)
    # gạch ngắn dưới tên đơn vị
    rule = left.add_paragraph()
    pad = (lw - 2 * LAYOUT["head_pad"] - LAYOUT["rule_w"]) / 2
    _fmt(rule, 4, line_pt=4, left=pad)
    rule.paragraph_format.right_indent = Cm(pad)
    p_pr = rule._p.get_or_add_pPr()
    bdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    for k, v in (("w:val", "single"), ("w:sz", "6"), ("w:space", "1"), ("w:color", "000000")):
        bottom.set(qn(k), v)
    bdr.append(bottom)
    p_pr.append(bdr)
    h, p, a = _meta(meta, "so_hieu")
    _para(left, h, p, LAYOUT["size"], a or "center", before=4)
    _para(right, None, "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM", hs, "center", {"b": True})
    _para(right, None, "Độc lập – Tự do – Hạnh phúc", LAYOUT["size"], "center", {"b": True, "u": True})
    h, p, a = _meta(meta, "dia_danh_ngay")
    _para(doc, h, p, LAYOUT["size"], a or "right", {"i": True}, before=LAYOUT["head_after"])
    h, p, a = _meta(meta, "tieu_de")
    _para(doc, h, p, LAYOUT["title_size"], a or "center", {"b": True}, before=LAYOUT["title_before"])
    h, p, a = _meta(meta, "phu_de")
    _para(doc, h, p, LAYOUT["size"], a or "center", {"b": True}, after=LAYOUT["head_after"])


def _footer(doc, meta):
    h, p, a = _meta(meta, "ket_thuc")
    _para(doc, h, p, LAYOUT["size"], a or "justify", first=1.0, before=LAYOUT["foot_before"])
    t = doc.add_table(rows=1, cols=2)
    _no_borders(t)
    _fixed_table(t, [TEXT_W / 2, TEXT_W / 2])
    for k, (title, name) in enumerate((("chuc_danh_trai", "ky_trai"), ("chuc_danh_phai", "ky_phai"))):
        cell = t.cell(0, k)
        _clear_cell(cell)
        h, p, a = _meta(meta, title)
        _para(cell, h, p, LAYOUT["size"], a or "center", {"b": True}, caps=True, before=LAYOUT["sign_before"])
        _para(cell, None, "(Ký và ghi rõ họ tên)", LAYOUT["size"], "center", {"i": True})
        h, p, a = _meta(meta, name)
        _para(cell, h, p, LAYOUT["size"], a or "center", {"b": True}, before=LAYOUT["sign_gap"])
    n = doc.add_table(rows=1, cols=2)
    _no_borders(n)
    _fixed_table(n, [TEXT_W / 2, TEXT_W / 2])
    cell = n.cell(0, 0)
    _clear_cell(cell)
    _clear_cell(n.cell(0, 1))
    n.cell(0, 1).add_paragraph()
    _para(cell, None, "Nơi nhận:", LAYOUT["small_size"] + 1, "left", {"b": True, "i": True}, before=LAYOUT["nhan_before"])
    h, p, a = _meta(meta, "noi_nhan")
    _para(cell, h, p, LAYOUT["small_size"], a or "left")


def build_docx(data):
    """`data` là dữ liệu trang Soạn biên bản (get_editor)."""
    doc = Document()
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(LAYOUT["page_w"]), Cm(LAYOUT["page_h"])
    sec.top_margin, sec.bottom_margin = Cm(LAYOUT["margin_top"]), Cm(LAYOUT["margin_bottom"])
    sec.left_margin, sec.right_margin = Cm(LAYOUT["margin_left"]), Cm(LAYOUT["margin_right"])
    normal = doc.styles["Normal"]
    normal.font.name = LAYOUT["font"]
    normal.font.size = Pt(LAYOUT["size"])
    normal.element.get_or_add_rPr().get_or_add_rFonts().set(qn("w:eastAsia"), LAYOUT["font"])
    normal.paragraph_format.space_after = Pt(0)
    # bỏ đoạn trống mặc định của Document()
    body = doc.element.body
    for p in body.findall(qn("w:p")):
        body.remove(p)
    meta = data.get("meta") or {}
    _header(doc, meta)
    for b in data.get("blocks") or []:
        if (b.get("text") or "").strip():
            _block(doc, b)
    _footer(doc, meta)
    _fmt(doc.add_paragraph(), 2, line_pt=2)  # Word cần một đoạn sau bảng cuối
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


# ------------------------------------------------------------------ Word → PDF
def _find_soffice():
    for name in ("soffice", "libreoffice"):
        path = shutil.which(name)
        if path:
            return path
    for path in (r"C:\Program Files\LibreOffice\program\soffice.exe", r"C:\Program Files (x86)\LibreOffice\program\soffice.exe"):
        if os.path.exists(path):
            return path
    return None


def docx_to_pdf(docx_bytes, src_ext=".docx"):
    """Chuyển file văn bản (mặc định .docx; tài liệu cuộc họp có thể là .doc/.odt/.rtf) sang PDF."""
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "bien-ban" + src_ext)
        out = os.path.join(tmp, "bien-ban.pdf")
        with open(src, "wb") as f:
            f.write(docx_bytes)
        soffice = _find_soffice()
        if soffice:
            env = {**os.environ, "HOME": tmp}  # LibreOffice cần thư mục ghi được cho hồ sơ người dùng
            subprocess.run(
                [soffice, "--headless", "--norestore", "--convert-to", "pdf", "--outdir", tmp, src],
                check=True,
                timeout=120,
                capture_output=True,
                env=env,
            )
        elif os.name == "nt":
            # Máy phát triển Windows không có LibreOffice: nhờ Word có sẵn chuyển sang PDF
            # Đường dẫn truyền qua biến môi trường (tên thư mục có thể chứa dấu nháy)
            script = (
                "$ErrorActionPreference = 'Stop'; $w = New-Object -ComObject Word.Application; $w.Visible = $false; "
                "try { $d = $w.Documents.Open($env:SMR_DOCX, $false, $true); "
                "$d.ExportAsFixedFormat($env:SMR_PDF, 17); $d.Close($false) } finally { $w.Quit() }"
            )
            subprocess.run(
                ["powershell", "-NoProfile", "-Command", script],
                check=True,
                timeout=180,
                capture_output=True,
                env={**os.environ, "SMR_DOCX": src, "SMR_PDF": out},
            )
        else:
            raise AppError(ErrorCode.VALIDATION_ERROR, "Máy chủ chưa cài LibreOffice nên chưa xuất được PDF.")
        if not os.path.exists(out):
            raise AppError(ErrorCode.VALIDATION_ERROR, "Không chuyển được tài liệu sang PDF.")
        with open(out, "rb") as f:
            return f.read()


def _export_data(meeting_id, current_user_id):
    """Chủ trì, Thư ký xuất được bản đang soạn; người dự họp khác xuất được khi biên bản đã công bố."""
    from app.models.MeetingMinutes import MeetingMinutes
    from app.models.enums import TrangThaiBienBan
    from app.services.meeting import get_meeting_by_id
    from app.services.meetingParticipant import assert_participant, get_participant_roles
    from app.services.minutesEditor import VIEW_ROLES, _payload

    roles = get_participant_roles(meeting_id, current_user_id)
    if any(r in VIEW_ROLES for r in roles):
        return get_editor(meeting_id, current_user_id)
    assert_participant(meeting_id, current_user_id)
    minutes = MeetingMinutes.query.filter_by(meeting_id=meeting_id).first()
    if not minutes or minutes.trang_thai != TrangThaiBienBan.DA_DUYET:
        raise AppError(ErrorCode.ROLE_NOT_ALLOWED, "Biên bản chưa công bố.")
    return _payload(get_meeting_by_id(meeting_id), minutes, roles)


def export_minutes(meeting_id, current_user_id, fmt="docx"):
    """Trả (bytes, tên file, kiểu nội dung)."""
    if fmt not in ("docx", "pdf"):
        raise AppError(ErrorCode.VALIDATION_ERROR, "Chỉ xuất được Word (docx) hoặc PDF.")
    data = _export_data(meeting_id, current_user_id)
    if not data.get("blocks"):
        raise AppError(ErrorCode.VALIDATION_ERROR, "Chưa có biên bản để xuất.")
    docx_bytes = build_docx(data)
    name = f"bien-ban-hop-{meeting_id}"
    if fmt == "docx":
        return docx_bytes, f"{name}.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    return docx_to_pdf(docx_bytes), f"{name}.pdf", "application/pdf"
