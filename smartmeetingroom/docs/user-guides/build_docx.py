# -*- coding: utf-8 -*-
"""Sinh 4 file .docx huong dan su dung SMR (Chu tri / Thu ky / Don vi tham van / Thanh vien)."""
import os

from docx import Document
from docx.shared import Pt, Inches, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.section import WD_SECTION
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

BASE = os.path.dirname(os.path.abspath(__file__))
SHOT = os.path.join(BASE, "screenshots")
OUT = BASE

FONT = "Times New Roman"


# ---------------------------------------------------------------------------
# Helpers dinh dang
# ---------------------------------------------------------------------------

def set_run_font(run, size=13, bold=False, italic=False, color=None):
    run.font.name = FONT
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.italic = italic
    if color:
        run.font.color.rgb = RGBColor(*color)
    rpr = run._element.get_or_add_rPr()
    rFonts = rpr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts")
        rpr.append(rFonts)
    for attr in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"):
        rFonts.set(qn(attr), FONT)


def set_style_font(style, size=13, bold=False, color=None):
    style.font.name = FONT
    style.font.size = Pt(size)
    style.font.bold = bold
    if color:
        style.font.color.rgb = RGBColor(*color)
    rpr = style.element.get_or_add_rPr()
    rFonts = rpr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts")
        rpr.append(rFonts)
    for attr in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"):
        rFonts.set(qn(attr), FONT)


def configure_base_styles(doc):
    normal = doc.styles["Normal"]
    set_style_font(normal, size=13, bold=False, color=(0, 0, 0))
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.25

    h1 = doc.styles["Heading 1"]
    set_style_font(h1, size=14, bold=True, color=(0, 0, 0))
    h1.paragraph_format.space_before = Pt(18)
    h1.paragraph_format.space_after = Pt(10)
    h1.paragraph_format.page_break_before = True

    h2 = doc.styles["Heading 2"]
    set_style_font(h2, size=13, bold=True, color=(0, 0, 0))
    h2.paragraph_format.space_before = Pt(12)
    h2.paragraph_format.space_after = Pt(6)
    h2.paragraph_format.page_break_before = False


def add_para(doc, text="", size=13, bold=False, italic=False, align=None, space_after=6, indent=None):
    p = doc.add_paragraph()
    if align is not None:
        p.alignment = align
    p.paragraph_format.space_after = Pt(space_after)
    if indent is not None:
        p.paragraph_format.left_indent = Cm(indent)
    if text:
        r = p.add_run(text)
        set_run_font(r, size=size, bold=bold, italic=italic)
    return p


def add_heading1(doc, text):
    p = doc.add_heading(level=1)
    r = p.add_run(text)
    set_run_font(r, size=14, bold=True)
    return p


def add_heading2(doc, text):
    p = doc.add_heading(level=2)
    r = p.add_run(text)
    set_run_font(r, size=13, bold=True)
    return p


def add_step(doc, num, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(4)
    p.paragraph_format.left_indent = Cm(0.5)
    r1 = p.add_run("Bước {}: ".format(num))
    set_run_font(r1, size=13, bold=True)
    r2 = p.add_run(text)
    set_run_font(r2, size=13, bold=False)
    return p


def add_bullet(doc, text, marker="•"):
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(4)
    p.paragraph_format.left_indent = Cm(0.6)
    r = p.add_run("{}  {}".format(marker, text))
    set_run_font(r, size=13)
    return p


def add_check(doc, text):
    add_bullet(doc, text, marker="☐")


FIG_COUNTER = {"n": 0}


def add_figure(doc, role_folder, filename, caption, width_in=6.0):
    FIG_COUNTER["n"] += 1
    path = os.path.join(SHOT, role_folder, filename) if role_folder else os.path.join(SHOT, filename)
    doc.add_picture(path, width=Inches(width_in))
    pic_para = doc.paragraphs[-1]
    pic_para.alignment = WD_ALIGN_PARAGRAPH.CENTER
    pic_para.paragraph_format.space_before = Pt(6)
    cap = doc.add_paragraph()
    cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = cap.add_run("Hình {}. {}".format(FIG_COUNTER["n"], caption))
    set_run_font(r, size=12, italic=True)
    cap.paragraph_format.space_after = Pt(14)


def add_page_number_field(paragraph, prefix="Trang "):
    if prefix:
        r0 = paragraph.add_run(prefix)
        set_run_font(r0, size=11)
    run = paragraph.add_run()
    set_run_font(run, size=11)
    fld1 = OxmlElement("w:fldChar")
    fld1.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = "PAGE"
    fld2 = OxmlElement("w:fldChar")
    fld2.set(qn("w:fldCharType"), "end")
    run._r.append(fld1)
    run._r.append(instr)
    run._r.append(fld2)

    r1 = paragraph.add_run(" / ")
    set_run_font(r1, size=11)

    run2 = paragraph.add_run()
    set_run_font(run2, size=11)
    fld3 = OxmlElement("w:fldChar")
    fld3.set(qn("w:fldCharType"), "begin")
    instr2 = OxmlElement("w:instrText")
    instr2.set(qn("xml:space"), "preserve")
    instr2.text = "NUMPAGES"
    fld4 = OxmlElement("w:fldChar")
    fld4.set(qn("w:fldCharType"), "end")
    run2._r.append(fld3)
    run2._r.append(instr2)
    run2._r.append(fld4)


def add_toc(doc):
    p = doc.add_paragraph()
    run = p.add_run()
    set_run_font(run, size=13, italic=True)
    fld1 = OxmlElement("w:fldChar")
    fld1.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = 'TOC \\o "1-2" \\h \\z \\u'
    fld2 = OxmlElement("w:fldChar")
    fld2.set(qn("w:fldCharType"), "separate")
    txt = OxmlElement("w:t")
    txt.text = "(Nhấn Ctrl+A rồi F9, hoặc chọn “Update Field” để hiển thị Mục lục — Word sẽ tự cập nhật khi mở file.)"
    fld3 = OxmlElement("w:fldChar")
    fld3.set(qn("w:fldCharType"), "end")
    run._r.append(fld1)
    run._r.append(instr)
    run._r.append(fld2)
    run._r.append(txt)
    run._r.append(fld3)


def enable_update_fields(doc):
    element = doc.settings.element
    uf = OxmlElement("w:updateFields")
    uf.set(qn("w:val"), "true")
    element.append(uf)


def setup_page(section):
    section.page_width = Cm(21)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(2.5)
    section.bottom_margin = Cm(2.5)
    section.left_margin = Cm(2.5)
    section.right_margin = Cm(2)


def setup_header_footer(section, role_title):
    section.header.is_linked_to_previous = False
    section.footer.is_linked_to_previous = False

    hp = section.header.paragraphs[0]
    hp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    hr = hp.add_run("BDU SMART MEETING ROOM — Hướng dẫn sử dụng: {}".format(role_title))
    set_run_font(hr, size=11, italic=True)

    fp = section.footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    add_page_number_field(fp)


def restart_page_numbering(section, start=1):
    sectPr = section._sectPr
    pgNumType = OxmlElement("w:pgNumType")
    pgNumType.set(qn("w:start"), str(start))
    sectPr.append(pgNumType)


def add_cover(doc, role_title, role_subtitle):
    for _ in range(4):
        add_para(doc, "", size=13, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=0)

    add_para(doc, "TRƯỜNG ĐẠI HỌC BÌNH DƯƠNG", size=14, bold=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=4)
    add_para(doc, "HỆ THỐNG PHÒNG HỌP THÔNG MINH", size=14, bold=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=0)
    add_para(doc, "(BDU SMART MEETING ROOM)", size=14, bold=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=4)

    for _ in range(5):
        add_para(doc, "", size=13, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=0)

    add_para(doc, "TÀI LIỆU HƯỚNG DẪN SỬ DỤNG", size=14, bold=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=10)
    add_para(doc, role_title, size=14, bold=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=6)
    add_para(doc, role_subtitle, size=13, italic=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=0)

    for _ in range(8):
        add_para(doc, "", size=13, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=0)

    add_para(doc, "Phiên bản 1.0 — Tháng 08/2026", size=13, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=0)


# ---------------------------------------------------------------------------
# Noi dung dung chung
# ---------------------------------------------------------------------------

MEETING_TITLE = "Họp Hội đồng thông qua Kế hoạch Ngân sách Quý III/2026"
ROOM_NAME = "Phòng họp A1"
DOC_TITLE = "Báo cáo Kế hoạch Ngân sách Quý III/2026"
AGENDA_TITLE = "Trình bày Kế hoạch Ngân sách Quý III/2026"

MOCK_ACCOUNTS = {
    "chu_tri": ("chutri@bdu.edu.vn", "Nguyễn Văn An"),
    "thu_ky": ("thuky@bdu.edu.vn", "Trần Thị Bình"),
    "tham_van": ("thamvan@bdu.edu.vn", "Lê Văn Cường"),
    "thanh_vien": ("thanhvien1@student.bdu.edu.vn", "Phạm Thị Dung"),
}


def render_login_section(doc, role_folder, account_email, account_name):
    add_heading2(doc, "3.1. Đăng nhập hệ thống")
    add_para(
        doc,
        "SMR xác thực người dùng qua Google OAuth 2.0 — hệ thống không sử dụng mật khẩu nội bộ. "
        "Mỗi tài khoản Google phải được quản trị viên thêm trước vào danh sách người dùng của hệ thống với "
        "vai trò tương ứng thì mới đăng nhập được.",
    )
    add_step(doc, 1, "Truy cập địa chỉ ứng dụng SMR trên trình duyệt.")
    add_step(doc, 2, "Bấm nút “Đăng nhập với Google” trên màn hình đăng nhập.")
    add_figure(doc, "", "_shared-login.png", "Màn hình đăng nhập SMR — xác thực qua Google OAuth 2.0.")
    add_step(
        doc,
        3,
        "Chọn tài khoản Google tương ứng với vai trò của bạn — ví dụ tài khoản {} ({}) — "
        "và cấp quyền truy cập. Hệ thống chuyển hướng về trang Tổng quan (Dashboard) sau khi xác thực thành công.".format(
            account_email, account_name
        ),
    )


# ---------------------------------------------------------------------------
# 1. CHU TRI
# ---------------------------------------------------------------------------

def build_chu_tri():
    doc = Document()
    configure_base_styles(doc)
    role_title = "DÀNH CHO CHỦ TRÌ CUỘC HỌP"
    setup_page(doc.sections[0])
    add_cover(doc, role_title, "Chủ trì điều hành, phê duyệt tài liệu và biên bản cuộc họp")

    sec2 = doc.add_section(WD_SECTION.NEW_PAGE)
    setup_page(sec2)
    setup_header_footer(sec2, "Chủ trì")
    restart_page_numbering(sec2, start=1)

    add_para(doc, "MỤC LỤC", size=14, bold=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=10)
    add_toc(doc)

    # ================= 1. THONG TIN VAI TRO =================
    add_heading1(doc, "1. THÔNG TIN VAI TRÒ CHỦ TRÌ")
    add_para(
        doc,
        "Chủ trì là 1 trong 4 vai trò cố định của SMR, là người điều hành toàn bộ vòng đời cuộc họp: từ phê "
        "duyệt tài liệu, gửi tham vấn, chốt tài liệu, bắt đầu — điều hành — kết thúc cuộc họp, khởi tạo biểu "
        "quyết điện tử, cho đến duyệt biên bản cuối cùng. Chủ trì có quyền cao nhất trong phạm vi một cuộc họp.",
    )
    add_heading2(doc, "1.1. Tài khoản mẫu dùng trong tài liệu này")
    add_bullet(doc, "Email: chutri@bdu.edu.vn")
    add_bullet(doc, "Họ tên: Nguyễn Văn An")
    add_bullet(doc, "Vai trò trong cuộc họp minh hoạ: Chủ trì")
    add_heading2(doc, "1.2. Quyền hạn chính")
    add_bullet(doc, "Duyệt / từ chối tài liệu cuộc họp; gửi tài liệu sang bước tham vấn hoặc bỏ qua tham vấn.")
    add_bullet(doc, "Chốt (khoá) phiên bản tài liệu cuối cùng trước khi họp.")
    add_bullet(doc, "Bắt đầu cuộc họp, kết thúc cuộc họp.")
    add_bullet(doc, "Gán / gỡ vai trò tạm thời “Hỗ trợ điều hành” cho một thành viên trong phạm vi cuộc họp.")
    add_bullet(doc, "Khởi tạo, theo dõi và đóng sớm phiên biểu quyết điện tử.")
    add_bullet(doc, "Duyệt hoặc trả lại biên bản cuộc họp do Thư ký soạn để chỉnh sửa.")
    add_bullet(doc, "Điểm danh hộ người tham dự (cùng quyền với Thư ký / Hỗ trợ điều hành).")

    # ================= 2. TONG QUAN NGHIEP VU =================
    add_heading1(doc, "2. TỔNG QUAN NGHIỆP VỤ")
    add_para(
        doc,
        "Một cuộc họp trong SMR đi qua vòng đời: Thư ký khởi tạo cuộc họp và tài liệu → Chủ trì duyệt tài liệu "
        "→ (tuỳ chọn) gửi tham vấn cho Đơn vị tham vấn góp ý → Thư ký hoàn thiện tài liệu → Chủ trì chốt tài "
        "liệu → Chủ trì bắt đầu họp → các thành viên tham dự, phát biểu, biểu quyết, gửi ý kiến trong cuộc họp "
        "→ Chủ trì kết thúc họp → Thư ký lập biên bản → Chủ trì duyệt biên bản → mọi người có thể tra cứu lại "
        "lịch sử cuộc họp đã kết thúc.",
    )
    add_para(
        doc,
        "Chủ trì tham gia vào gần như toàn bộ vòng đời này ở vai trò người quyết định tại các cột mốc quan "
        "trọng: duyệt tài liệu, chốt tài liệu, bắt đầu/kết thúc họp, khởi tạo biểu quyết và duyệt biên bản. "
        "Tài liệu này minh hoạ toàn bộ luồng nghiệp vụ bằng ví dụ thực tế: cuộc họp “{}” tại {}.".format(
            MEETING_TITLE, ROOM_NAME
        ),
    )

    # ================= 3. HUONG DAN CHI TIET =================
    add_heading1(doc, "3. HƯỚNG DẪN CHI TIẾT TỪNG NGHIỆP VỤ")
    render_login_section(doc, "chu-tri", *MOCK_ACCOUNTS["chu_tri"])

    add_heading2(doc, "3.2. Duyệt tài liệu cuộc họp")
    add_para(
        doc,
        "Sau khi Thư ký tạo cuộc họp, thêm chương trình họp và gửi tài liệu chính lên hệ thống, tài liệu "
        "chuyển sang trạng thái “Chờ Chủ trì duyệt”. Chủ trì vào chi tiết cuộc họp, chọn tab "
        "“Tài liệu” để xử lý.",
    )
    add_step(doc, 1, "Vào Cuộc họp → chọn cuộc họp “{}” → tab “Tài liệu”.".format(MEETING_TITLE))
    add_figure(
        doc, "chu-tri", "01-tai-lieu-cho-duyet.png",
        "Tài liệu “{}” đang ở trạng thái “Chờ Chủ trì duyệt”.".format(DOC_TITLE),
    )
    add_step(doc, 2, "Xem trước nội dung tài liệu (tải xuống hoặc mở trực tiếp trình xem PDF tích hợp) rồi bấm “Duyệt tài liệu”.")
    add_figure(doc, "chu-tri", "02-confirm-duyet-tai-lieu.png", "Hộp thoại xác nhận “Duyệt tài liệu?” trước khi thực hiện.")
    add_step(
        doc, 3,
        "Xác nhận. Chủ trì có 2 lựa chọn tại đây: gửi tài liệu sang bước tham vấn để Đơn vị tham vấn góp ý, "
        "hoặc bỏ qua tham vấn và chốt thẳng nếu tài liệu không cần lấy ý kiến thêm. Trong ví dụ này, tài liệu "
        "được gửi sang tham vấn — trạng thái chuyển thành “Đang tham vấn”.",
    )
    add_figure(doc, "chu-tri", "03-tai-lieu-dang-tham-van.png", "Tài liệu chuyển sang trạng thái “Đang tham vấn”, chờ Đơn vị tham vấn góp ý.")

    add_heading2(doc, "3.3. Gán vai trò “Hỗ trợ điều hành” tạm thời")
    add_para(
        doc,
        "Khi cần một thành viên hỗ trợ Chủ trì/Thư ký xử lý các tác vụ điều hành trong cuộc họp (điểm danh hộ, "
        "xử lý yêu cầu hỗ trợ...), Chủ trì có thể gán tạm thời vai trò “Hỗ trợ điều hành” cho một "
        "thành viên bất kỳ trong danh sách người tham dự, và gỡ lại bất cứ lúc nào.",
    )
    add_step(doc, 1, "Ở tab “Tổng quan”, tại mục “Người tham dự”, bấm “Gán hỗ trợ điều hành” bên cạnh tên thành viên muốn gán — ví dụ Hoàng Văn Em.")
    add_figure(doc, "chu-tri", "04-gan-ho-tro-dieu-hanh.png", "Hoàng Văn Em được gán vai trò tạm thời “Hỗ trợ điều hành”, hiển thị nhãn mới trong danh sách người tham dự.")
    add_step(doc, 2, "Có thể gỡ vai trò này bất kỳ lúc nào bằng nút “Bỏ hỗ trợ điều hành” tại cùng vị trí.")

    add_heading2(doc, "3.4. Chốt tài liệu và bắt đầu cuộc họp")
    add_para(
        doc,
        "Sau khi Thư ký hoàn thiện tài liệu theo góp ý tham vấn (mục 3.4 trong tài liệu dành cho Thư ký), tài "
        "liệu chuyển sang trạng thái “Chờ duyệt cuối”. Chủ trì xem lại và chốt tài liệu — đây là bước "
        "khoá phiên bản cuối cùng, không thể chỉnh sửa thêm sau khi chốt.",
    )
    add_step(doc, 1, "Ở tab “Tài liệu”, bấm “Chốt tài liệu”.")
    add_figure(doc, "chu-tri", "05-confirm-chot-tai-lieu.png", "Hộp thoại xác nhận “Chốt tài liệu?”.")
    add_step(
        doc, 2,
        "Sau khi chốt, tài liệu chuyển trạng thái “Đã chốt” và cuộc họp tự động chuyển sang trạng "
        "thái “Đã lên lịch”, xuất hiện nút “Bắt đầu họp”.",
    )
    add_figure(doc, "chu-tri", "06-tai-lieu-da-chot-cuoc-hop-da-len-lich.png", "Tài liệu ở trạng thái “Đã chốt”; cuộc họp chuyển sang “Đã lên lịch” với nút “Bắt đầu họp”.")
    add_step(doc, 3, "Đến giờ họp, bấm “Bắt đầu họp” và xác nhận trong hộp thoại.")
    add_figure(doc, "chu-tri", "07-confirm-bat-dau-hop.png", "Hộp thoại xác nhận “Bắt đầu cuộc họp?”.")
    add_step(doc, 4, "Cuộc họp chuyển sang trạng thái “Đang diễn ra” — các tab điều hành trong-cuộc-họp (mic, chia sẻ màn hình, biểu quyết...) được kích hoạt cho mọi người tham dự.")
    add_figure(doc, "chu-tri", "08-cuoc-hop-dang-dien-ra.png", "Cuộc họp chuyển sang trạng thái “Đang diễn ra”.")

    add_heading2(doc, "3.5. Điều hành trong cuộc họp: yêu cầu phát biểu và yêu cầu hỗ trợ")
    add_para(
        doc,
        "Trong tab “Trong cuộc họp”, Chủ trì theo dõi hàng chờ yêu cầu phát biểu do thành viên gửi lên "
        "và các yêu cầu hỗ trợ (ví dụ sự cố kỹ thuật) để chấp nhận hoặc xử lý.",
    )
    add_step(doc, 1, "Quan sát hàng chờ “Yêu cầu phát biểu” và danh sách “Yêu cầu hỗ trợ” đang chờ xử lý.")
    add_figure(doc, "chu-tri", "09-trong-cuoc-hop-hang-cho-yeu-cau.png", "Tab “Trong cuộc họp” hiển thị 1 yêu cầu phát biểu và 1 yêu cầu hỗ trợ đang chờ xử lý.")
    add_step(doc, 2, "Bấm “Chấp nhận” trên yêu cầu phát biểu để cấp quyền phát biểu (mở mic) cho thành viên đó.")
    add_figure(doc, "chu-tri", "10-hang-cho-phat-bieu-da-chap-nhan.png", "Yêu cầu phát biểu chuyển sang trạng thái đã chấp nhận.")
    add_step(
        doc, 3,
        "Yêu cầu hỗ trợ có thể được xử lý bởi chính Chủ trì, Thư ký, hoặc thành viên đang giữ vai trò tạm thời "
        "“Hỗ trợ điều hành” (xem mục 3.3). Trong ví dụ này, Hoàng Văn Em — người vừa được gán hỗ trợ "
        "điều hành — tiếp nhận và xử lý yêu cầu.",
    )
    add_figure(doc, "chu-tri", "11-ho-tro-dieu-hanh-xu-ly-yeu-cau.png", "Người giữ vai trò “Hỗ trợ điều hành” xem và xử lý yêu cầu hỗ trợ của thành viên.")

    add_heading2(doc, "3.6. Khởi tạo và theo dõi phiên biểu quyết điện tử")
    add_step(doc, 1, "Vào tab “Biểu quyết”, bấm “Khởi tạo phiên biểu quyết”, điền tiêu đề, các lựa chọn (ví dụ Đồng ý / Không đồng ý) và thời lượng phiên (tính bằng giây).")
    add_figure(doc, "chu-tri", "12-modal-khoi-tao-bieu-quyet.png", "Biểu mẫu khởi tạo phiên biểu quyết đã điền — thời lượng 120 giây.")
    add_step(
        doc, 2,
        "Sau khi khởi tạo, phiên chuyển sang trạng thái “Đang diễn ra” với đồng hồ đếm ngược "
        "“Còn lại: mm:ss” cập nhật theo thời gian thực; đồng hồ chuyển sang màu đỏ khi còn dưới 10 "
        "giây. Kết quả tạm thời cũng cập nhật theo thời gian thực khi có người biểu quyết.",
    )
    add_figure(doc, "chu-tri", "13-phien-bieu-quyet-dang-dien-ra.png", "Phiên biểu quyết đang diễn ra — đồng hồ đếm ngược hiển thị “Còn lại: 1:48”.")
    add_step(
        doc, 3,
        "Khi đồng hồ về 0:00, nút biểu quyết tự động bị khoá đối với người tham dự; hệ thống backend sẽ tự "
        "động đóng phiên trong ít giây sau đó. Chủ trì cũng có thể chủ động bấm “Đóng phiên sớm” bất "
        "cứ lúc nào để chốt kết quả ngay lập tức.",
    )
    add_figure(doc, "chu-tri", "14-phien-bieu-quyet-da-ket-thuc.png", "Đồng hồ về “Còn lại: 0:00”, nút “Biểu quyết” bị khoá, chờ hệ thống hoặc Chủ trì đóng phiên.")
    add_step(doc, 4, "Xác nhận đóng phiên (nếu đóng sớm thủ công) để xem “Kết quả cuối cùng”.")
    add_figure(doc, "chu-tri", "15-bieu-quyet-ket-qua-cuoi-cung.png", "Kết quả cuối cùng của phiên biểu quyết sau khi đóng phiên.")

    add_heading2(doc, "3.7. Kết thúc cuộc họp")
    add_step(doc, 1, "Ở đầu trang chi tiết cuộc họp, bấm “Kết thúc họp” và xác nhận.")
    add_figure(doc, "chu-tri", "16-ket-thuc-hop-confirm.png", "Hộp thoại xác nhận “Kết thúc cuộc họp?” — lưu ý tab “Trong cuộc họp” (mic/chia sẻ màn hình) sẽ ẩn đi sau khi kết thúc.")
    add_step(doc, 2, "Cuộc họp chuyển sang trạng thái “Đã kết thúc”. Thư ký có thể bắt đầu soạn biên bản (xem tài liệu hướng dẫn dành cho Thư ký, mục 3.8).")

    add_heading2(doc, "3.8. Duyệt biên bản cuộc họp")
    add_para(doc, "Sau khi Thư ký soạn xong biên bản và gửi duyệt, biên bản xuất hiện ở trạng thái “Chờ duyệt” trong tab “Biên bản” của Chủ trì.")
    add_step(doc, 1, "Vào tab “Biên bản”, đọc lại nội dung chính, ý kiến thảo luận đã tổng hợp, kết luận và file đính kèm (nếu có).")
    add_figure(doc, "chu-tri", "17-bien-ban-cho-duyet-view.png", "Chủ trì xem lại biên bản ở trạng thái “Chờ duyệt”, với 2 lựa chọn “Duyệt” hoặc “Trả về chỉnh sửa”.")
    add_step(
        doc, 2,
        "Nếu nội dung đạt yêu cầu, bấm “Duyệt” và xác nhận. Nếu cần chỉnh sửa thêm, bấm “Trả về "
        "chỉnh sửa” để Thư ký cập nhật lại rồi gửi duyệt lần nữa.",
    )
    add_step(doc, 3, "Sau khi duyệt, biên bản chuyển sang trạng thái “Đã duyệt” — đây cũng là bước khoá lại toàn bộ hồ sơ cuộc họp.")
    add_figure(doc, "chu-tri", "18-bien-ban-da-duyet.png", "Biên bản chuyển sang trạng thái “Đã duyệt”, ghi nhận thời điểm duyệt.")

    # ================= 4. TRUONG HOP DAC BIET =================
    add_heading1(doc, "4. CÁC TRƯỜNG HỢP ĐẶC BIỆT / NGOẠI LỆ")
    add_bullet(doc, "Chủ trì có toàn quyền bỏ qua bước tham vấn: khi duyệt tài liệu, có thể chốt thẳng mà không gửi cho Đơn vị tham vấn nếu tài liệu không cần góp ý thêm.")
    add_bullet(doc, "Chủ trì có thể ép chốt tài liệu ở bất kỳ giai đoạn nào sau khi đã duyệt, kể cả khi tham vấn chưa có phản hồi, để chủ động về tiến độ cuộc họp.")
    add_bullet(doc, "Nếu phiên biểu quyết hết giờ nhưng chưa có đủ số phiếu mong muốn, kết quả tạm thời tại thời điểm hết giờ sẽ được dùng làm kết quả cuối cùng — Chủ trì cần cân nhắc đặt thời lượng phiên đủ dài trước khi khởi tạo.")
    add_bullet(doc, "Nếu Chủ trì trả biên bản về cho Thư ký chỉnh sửa, cuộc họp vẫn giữ trạng thái “Đã kết thúc” — chỉ trạng thái biên bản thay đổi, không ảnh hưởng đến việc đã kết thúc phiên họp.")
    add_bullet(doc, "Ghi chú cá nhân (tab “Ghi chú”) của từng người tham dự là riêng tư tuyệt đối — kể cả Chủ trì cũng không xem được ghi chú của người khác, kể cả khi tra cứu lại lịch sử cuộc họp.")

    # ================= 5. CHECKLIST =================
    add_heading1(doc, "5. CHECKLIST HOÀN THÀNH VAI TRÒ CHỦ TRÌ")
    add_check(doc, "Đăng nhập hệ thống bằng tài khoản Google được cấp vai trò Chủ trì.")
    add_check(doc, "Duyệt tài liệu do Thư ký gửi lên; chọn gửi tham vấn hoặc chốt thẳng.")
    add_check(doc, "(Nếu cần) Gán vai trò “Hỗ trợ điều hành” tạm thời cho một thành viên.")
    add_check(doc, "Chốt phiên bản tài liệu cuối cùng trước giờ họp.")
    add_check(doc, "Bắt đầu cuộc họp đúng giờ.")
    add_check(doc, "Điều hành hàng chờ phát biểu và yêu cầu hỗ trợ trong suốt cuộc họp.")
    add_check(doc, "Khởi tạo phiên biểu quyết điện tử khi cần lấy quyết định tập thể; theo dõi đến khi có kết quả.")
    add_check(doc, "Kết thúc cuộc họp khi đã hoàn tất chương trình.")
    add_check(doc, "Duyệt (hoặc trả về chỉnh sửa) biên bản do Thư ký soạn.")

    enable_update_fields(doc)
    path = os.path.join(OUT, "01_User_Guide_Chu_Tri.docx")
    doc.save(path)
    print("Saved", path)


# ---------------------------------------------------------------------------
# 2. THU KY
# ---------------------------------------------------------------------------

def build_thu_ky():
    FIG_COUNTER["n"] = 0
    doc = Document()
    configure_base_styles(doc)
    role_title = "DÀNH CHO THƯ KÝ CUỘC HỌP"
    setup_page(doc.sections[0])
    add_cover(doc, role_title, "Thư ký khởi tạo cuộc họp, quản lý tài liệu, sơ đồ chỗ ngồi và biên bản")

    sec2 = doc.add_section(WD_SECTION.NEW_PAGE)
    setup_page(sec2)
    setup_header_footer(sec2, "Thư ký")
    restart_page_numbering(sec2, start=1)

    add_para(doc, "MỤC LỤC", size=14, bold=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=10)
    add_toc(doc)

    add_heading1(doc, "1. THÔNG TIN VAI TRÒ THƯ KÝ")
    add_para(
        doc,
        "Thư ký là 1 trong 4 vai trò cố định của SMR, chịu trách nhiệm khởi tạo và chuẩn bị toàn bộ hồ sơ cho "
        "một cuộc họp: tạo cuộc họp, xây dựng chương trình họp, soạn thảo/tải lên tài liệu, hoàn thiện tài "
        "liệu theo góp ý tham vấn, sắp xếp sơ đồ chỗ ngồi, và cuối cùng là soạn biên bản sau khi cuộc họp kết "
        "thúc.",
    )
    add_heading2(doc, "1.1. Tài khoản mẫu dùng trong tài liệu này")
    add_bullet(doc, "Email: thuky@bdu.edu.vn")
    add_bullet(doc, "Họ tên: Trần Thị Bình")
    add_bullet(doc, "Vai trò trong cuộc họp minh hoạ: Thư ký")
    add_heading2(doc, "1.2. Quyền hạn chính")
    add_bullet(doc, "Tạo cuộc họp mới, thêm/sửa/xoá mục chương trình họp (agenda item).")
    add_bullet(doc, "Tải lên, gửi duyệt và hoàn thiện (tạo phiên bản mới) tài liệu cuộc họp.")
    add_bullet(doc, "Thiết lập sơ đồ chỗ ngồi cho cuộc họp dựa trên bố cục mặc định của phòng.")
    add_bullet(doc, "Điểm danh hộ người tham dự, kể cả điểm danh hàng loạt nhiều người cùng lúc.")
    add_bullet(doc, "Soạn thảo, lưu nháp và gửi duyệt biên bản cuộc họp.")

    add_heading1(doc, "2. TỔNG QUAN NGHIỆP VỤ")
    add_para(
        doc,
        "Thư ký là người khởi động toàn bộ vòng đời cuộc họp trong SMR: chọn phòng phù hợp, tạo cuộc họp với "
        "đầy đủ thành phần tham dự, xây dựng chương trình nghị sự, và chuẩn bị tài liệu để Chủ trì duyệt. Sau "
        "khi tài liệu được gửi tham vấn và nhận góp ý, Thư ký hoàn thiện lại tài liệu (tạo phiên bản mới) "
        "trước khi Chủ trì chốt. Thư ký cũng chuẩn bị sơ đồ chỗ ngồi trước giờ họp, và sau khi cuộc họp kết "
        "thúc, chịu trách nhiệm soạn biên bản gửi Chủ trì duyệt.",
    )
    add_para(
        doc,
        "Tài liệu này minh hoạ toàn bộ luồng nghiệp vụ trên bằng ví dụ thực tế: tạo cuộc họp “{}” tại "
        "{}, với tài liệu chính “{}”.".format(MEETING_TITLE, ROOM_NAME, DOC_TITLE),
    )

    add_heading1(doc, "3. HƯỚNG DẪN CHI TIẾT TỪNG NGHIỆP VỤ")
    render_login_section(doc, "thu-ky", *MOCK_ACCOUNTS["thu_ky"])

    add_heading2(doc, "3.2. Xem danh sách phòng họp")
    add_para(doc, "Trước khi tạo cuộc họp, Thư ký nên kiểm tra danh sách phòng họp khả dụng (sức chứa, vị trí, sơ đồ chỗ ngồi mặc định) tại mục “Quản lý phòng” để chọn phòng phù hợp với số lượng người tham dự.")
    add_step(doc, 1, "Vào mục “Quản lý phòng” ở thanh điều hướng bên trái.")
    add_figure(doc, "thu-ky", "01-danh-sach-phong-hop.png", "Danh sách phòng họp khả dụng, gồm “Phòng họp A1” với sức chứa và vị trí cụ thể.")
    add_step(doc, 2, "Ghi nhận phòng phù hợp — trong ví dụ này là “{}” — để chọn khi tạo cuộc họp ở bước tiếp theo.".format(ROOM_NAME))

    add_heading2(doc, "3.3. Tạo cuộc họp mới")
    add_step(doc, 1, "Vào mục “Cuộc họp” → bấm “Tạo cuộc họp”.")
    add_step(
        doc, 2,
        "Điền đầy đủ thông tin: tiêu đề cuộc họp, phòng họp, thời gian bắt đầu, loại cuộc họp (thường/có biểu "
        "quyết), người giữ vai trò Chủ trì, Thư ký, Đơn vị tham vấn và danh sách Thành viên tham dự.",
    )
    add_figure(doc, "thu-ky", "02-form-tao-cuoc-hop-da-dien.png", "Biểu mẫu tạo cuộc họp đã điền đầy đủ: “{}”, loại “Có biểu quyết”.".format(MEETING_TITLE))
    add_step(doc, 3, "Bấm “Tạo cuộc họp” để lưu. Hệ thống chuyển vào trang chi tiết cuộc họp vừa tạo, tab “Tổng quan”.")
    add_figure(doc, "thu-ky", "03-chi-tiet-cuoc-hop-tong-quan.png", "Trang chi tiết cuộc họp vừa tạo — tab “Tổng quan” hiển thị thông tin chung và danh sách người tham dự.")

    add_heading2(doc, "3.4. Xây dựng chương trình họp (agenda)")
    add_step(doc, 1, "Tại tab “Tổng quan”, mục “Chương trình họp”, bấm “Thêm”.")
    add_step(doc, 2, "Điền tiêu đề mục chương trình, mô tả, thời lượng dự kiến, chọn người trình bày và có thể đính kèm file (ví dụ slide trình bày) ngay trong mục chương trình.")
    add_figure(doc, "thu-ky", "04-modal-them-chuong-trinh-hop.png", "Biểu mẫu thêm mục chương trình họp “{}” đã điền, kèm người trình bày và file đính kèm.".format(AGENDA_TITLE))
    add_step(doc, 3, "Lưu lại. Mục chương trình xuất hiện trong danh sách với đầy đủ thời lượng, người trình bày và liên kết tài liệu đính kèm.")
    add_figure(doc, "thu-ky", "05-chuong-trinh-hop-da-them.png", "Mục chương trình họp đã được thêm, hiển thị người trình bày và “Tài liệu đính kèm”.")

    add_heading2(doc, "3.5. Tải lên tài liệu chính và gửi duyệt")
    add_step(doc, 1, "Chuyển sang tab “Tài liệu” — ban đầu danh sách còn trống.")
    add_figure(doc, "thu-ky", "06-tab-tai-lieu-trong.png", "Tab “Tài liệu” chưa có tài liệu nào.")
    add_step(doc, 2, "Bấm tải lên tài liệu mới, điền tiêu đề, chọn loại tài liệu và chọn file (PDF) từ máy tính.")
    add_figure(doc, "thu-ky", "07-modal-upload-tai-lieu-da-dien.png", "Biểu mẫu tải lên tài liệu đã điền: “{}”.".format(DOC_TITLE))
    add_step(doc, 3, "Sau khi tải lên, tài liệu ở trạng thái “Đang soạn” (v1) — Thư ký có thể xem lại, thay thế file trước khi gửi duyệt chính thức.")
    add_figure(doc, "thu-ky", "08-tai-lieu-da-upload-dang-soan.png", "Tài liệu “{}” ở trạng thái “Đang soạn”, phiên bản v1.".format(DOC_TITLE))
    add_step(doc, 4, "Bấm “Gửi duyệt” để chuyển tài liệu sang trạng thái “Chờ Chủ trì duyệt”.")
    add_figure(doc, "thu-ky", "09-tai-lieu-cho-chu-tri-duyet.png", "Tài liệu chuyển sang trạng thái “Chờ Chủ trì duyệt”, chờ Chủ trì xử lý (xem hướng dẫn dành cho Chủ trì, mục 3.2).")

    add_heading2(doc, "3.6. Tiếp nhận góp ý và hoàn thiện tài liệu")
    add_para(
        doc,
        "Sau khi Chủ trì duyệt và gửi tham vấn, Đơn vị tham vấn xem tài liệu và gửi góp ý (xem hướng dẫn dành "
        "cho Đơn vị tham vấn). Khi có góp ý, tài liệu chuyển sang trạng thái “Đã nhận góp ý” và nội "
        "dung góp ý hiển thị ngay trên tab “Tài liệu” để Thư ký tham khảo.",
    )
    add_figure(doc, "thu-ky", "10-tai-lieu-da-nhan-gop-y.png", "Tài liệu ở trạng thái “Đã nhận góp ý”, hiển thị nội dung góp ý của Đơn vị tham vấn ngay trên trang.")
    add_step(doc, 1, "Chỉnh sửa lại nội dung tài liệu gốc theo góp ý (ngoài hệ thống), sau đó bấm “Hoàn thiện tài liệu”.")
    add_step(doc, 2, "Chọn file phiên bản mới (v2) để thay thế; hệ thống tự động lưu lịch sử phiên bản, không ghi đè file cũ.")
    add_figure(doc, "thu-ky", "11-modal-hoan-thien-tai-lieu.png", "Biểu mẫu “Hoàn thiện tài liệu” — đã chọn file phiên bản v2.")
    add_step(doc, 3, "Sau khi hoàn thiện, tài liệu chuyển sang trạng thái “Chờ duyệt cuối” (v2), có thể mở rộng để xem lại lịch sử các phiên bản trước đó.")
    add_figure(doc, "thu-ky", "12-tai-lieu-cho-duyet-cuoi.png", "Tài liệu ở trạng thái “Chờ duyệt cuối”, phiên bản v2, kèm lịch sử phiên bản có thể mở rộng.")

    add_heading2(doc, "3.7. Thiết lập sơ đồ chỗ ngồi")
    add_step(doc, 1, "Chuyển sang tab “Sơ đồ chỗ ngồi”. Hệ thống tự nạp bố cục mặc định của phòng đã chọn — ban đầu mọi chỗ đều ở trạng thái “Trống”.")
    add_figure(doc, "thu-ky", "13-so-do-cho-ngoi-da-nap-tu-phong.png", "Sơ đồ chỗ ngồi tự nạp theo bố cục mặc định của {} — 6 chỗ, đều đang “Trống”.".format(ROOM_NAME))
    add_step(doc, 2, "Bấm vào từng chỗ ngồi, chọn người tham dự tương ứng để gán (ví dụ CT-01 → Chủ trì, TK-01 → Thư ký, các chỗ A-01…A-03 → các thành viên/đơn vị tham vấn còn lại).")
    add_step(doc, 3, "Lặp lại cho đến khi gán xong toàn bộ người tham dự cần thiết.")
    add_figure(doc, "thu-ky", "14-so-do-cho-ngoi-da-gan-du.png", "Sơ đồ chỗ ngồi sau khi gán đầy đủ 5 người tham dự vào các vị trí tương ứng.")

    add_heading2(doc, "3.8. Soạn biên bản cuộc họp (sau khi họp kết thúc)")
    add_para(doc, "Sau khi Chủ trì bấm “Kết thúc họp”, Thư ký chuyển sang tab “Biên bản” để bắt đầu soạn thảo.")
    add_step(doc, 1, "Vào tab “Biên bản” — ban đầu chưa có biên bản nào, bấm “Tạo bản nháp”.")
    add_figure(doc, "thu-ky", "15-bien-ban-empty.png", "Tab “Biên bản” chưa có dữ liệu, sẵn nút “Tạo bản nháp”.")
    add_step(doc, 2, "Điền “Nội dung chính” tóm tắt diễn biến cuộc họp (thời gian, thành phần, nội dung trình bày).")
    add_step(
        doc, 3,
        "Ở mục “Ý kiến thảo luận”, bấm “Kéo ý kiến thành viên vào đây” để tự động tổng hợp "
        "toàn bộ ý kiến (“Ý kiến”) mà các thành viên đã gửi trong cuộc họp vào biên bản, tránh phải "
        "gõ lại thủ công.",
    )
    add_step(doc, 4, "Điền “Kết luận của Chủ trì” tóm tắt quyết định cuối cùng (bao gồm kết quả biểu quyết nếu có) và phần việc giao tiếp theo.")
    add_step(doc, 5, "Đính kèm file biên bản chính thức (nếu có bản in/scan) vào mục “File đính kèm”.")
    add_figure(doc, "thu-ky", "16-bien-ban-da-dien.png", "Biên bản đã được điền đầy đủ nội dung chính, ý kiến thảo luận (đã kéo tự động), kết luận và file đính kèm.")
    add_step(doc, 6, "Bấm “Lưu” để lưu nháp tiếp tục chỉnh sửa sau, hoặc “Gửi duyệt” khi đã hoàn tất để chuyển cho Chủ trì.")
    add_figure(doc, "thu-ky", "17-bien-ban-cho-duyet.png", "Biên bản chuyển sang trạng thái “Chờ duyệt” sau khi gửi Chủ trì (xem hướng dẫn dành cho Chủ trì, mục 3.8).")

    add_heading1(doc, "4. CÁC TRƯỜNG HỢP ĐẶC BIỆT / NGOẠI LỆ")
    add_bullet(doc, "Nếu Chủ trì trả biên bản về để chỉnh sửa, biên bản quay lại trạng thái có thể chỉnh sửa — Thư ký cập nhật và “Gửi duyệt” lại như bình thường.")
    add_bullet(doc, "Việc “Hoàn thiện tài liệu” (tạo phiên bản mới) chỉ thực hiện được khi tài liệu đang ở trạng thái đã nhận góp ý hoặc bị từ chối — không ghi đè trực tiếp lên file đã gửi duyệt.")
    add_bullet(doc, "Điểm danh hộ có thể thực hiện theo từng người hoặc hàng loạt (chọn nhiều dòng trong bảng rồi bấm “Có mặt hàng loạt”/“Vắng mặt hàng loạt”); riêng trạng thái “Uỷ quyền” bắt buộc thực hiện từng người vì mỗi người cần chỉ định người nhận uỷ quyền riêng.")
    add_bullet(doc, "Nếu cuộc họp không yêu cầu tham vấn, Chủ trì có thể chốt tài liệu ngay từ bước duyệt đầu tiên — khi đó Thư ký bỏ qua bước 3.6 (tiếp nhận góp ý) và chuyển thẳng sang chuẩn bị sơ đồ chỗ ngồi.")

    add_heading1(doc, "5. CHECKLIST HOÀN THÀNH VAI TRÒ THƯ KÝ")
    add_check(doc, "Đăng nhập hệ thống bằng tài khoản Google được cấp vai trò Thư ký.")
    add_check(doc, "Kiểm tra phòng họp phù hợp trước khi tạo cuộc họp.")
    add_check(doc, "Tạo cuộc họp với đầy đủ thành phần tham dự và loại cuộc họp phù hợp.")
    add_check(doc, "Thêm chương trình họp (agenda) với người trình bày và tài liệu đính kèm (nếu có).")
    add_check(doc, "Tải lên tài liệu chính và gửi Chủ trì duyệt.")
    add_check(doc, "Theo dõi góp ý tham vấn (nếu có) và hoàn thiện tài liệu (tạo phiên bản mới).")
    add_check(doc, "Thiết lập sơ đồ chỗ ngồi trước giờ họp.")
    add_check(doc, "Sau khi họp kết thúc: soạn biên bản, kéo ý kiến thành viên, điền kết luận và gửi Chủ trì duyệt.")

    enable_update_fields(doc)
    path = os.path.join(OUT, "02_User_Guide_Thu_Ky.docx")
    doc.save(path)
    print("Saved", path)


# ---------------------------------------------------------------------------
# 3. DON VI THAM VAN
# ---------------------------------------------------------------------------

def build_tham_van():
    FIG_COUNTER["n"] = 0
    doc = Document()
    configure_base_styles(doc)
    role_title = "DÀNH CHO ĐƠN VỊ THAM VẤN"
    setup_page(doc.sections[0])
    add_cover(doc, role_title, "Đơn vị tham vấn xem xét và góp ý tài liệu trước khi cuộc họp diễn ra")

    sec2 = doc.add_section(WD_SECTION.NEW_PAGE)
    setup_page(sec2)
    setup_header_footer(sec2, "Đơn vị tham vấn")
    restart_page_numbering(sec2, start=1)

    add_para(doc, "MỤC LỤC", size=14, bold=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=10)
    add_toc(doc)

    add_heading1(doc, "1. THÔNG TIN VAI TRÒ ĐƠN VỊ THAM VẤN")
    add_para(
        doc,
        "Đơn vị tham vấn là 1 trong 4 vai trò cố định của SMR. Đây là vai trò có phạm vi hẹp nhất trong 4 vai "
        "trò: chỉ tham gia ở giai đoạn chuẩn bị tài liệu, với nhiệm vụ xem xét tài liệu do Chủ trì gửi tham "
        "vấn và gửi lại góp ý chuyên môn trước khi Thư ký hoàn thiện tài liệu lần cuối.",
    )
    add_heading2(doc, "1.1. Tài khoản mẫu dùng trong tài liệu này")
    add_bullet(doc, "Email: thamvan@bdu.edu.vn")
    add_bullet(doc, "Họ tên: Lê Văn Cường")
    add_bullet(doc, "Vai trò trong cuộc họp minh hoạ: Đơn vị tham vấn")
    add_heading2(doc, "1.2. Quyền hạn chính")
    add_bullet(doc, "Xem và tải xuống tài liệu cuộc họp đang ở trạng thái “Đang tham vấn”.")
    add_bullet(doc, "Gửi góp ý bằng văn bản cho tài liệu đang tham vấn.")
    add_bullet(doc, "Tham dự cuộc họp với đầy đủ các quyền của một người tham dự thông thường (xem tài liệu, điểm danh, ghi chú, gửi ý kiến, biểu quyết...).")

    add_heading1(doc, "2. TỔNG QUAN NGHIỆP VỤ")
    add_para(
        doc,
        "Trong vòng đời cuộc họp, Đơn vị tham vấn chỉ xuất hiện ở một bước duy nhất nhưng quan trọng: sau khi "
        "Chủ trì duyệt tài liệu và chọn gửi tham vấn (thay vì chốt thẳng), tài liệu chuyển sang trạng thái "
        "“Đang tham vấn” và Đơn vị tham vấn có trách nhiệm xem xét, gửi góp ý. Góp ý này sẽ được Thư "
        "ký tiếp nhận để hoàn thiện tài liệu (tạo phiên bản mới) trước khi Chủ trì chốt bản cuối cùng.",
    )
    add_para(
        doc,
        "Ngoài vai trò góp ý tài liệu, nếu được mời tham dự cuộc họp chính thức, Đơn vị tham vấn cũng thực "
        "hiện đầy đủ các thao tác của một người tham dự như mọi thành viên khác (xem tài liệu hướng dẫn dành "
        "cho Thành viên để biết chi tiết các thao tác trong cuộc họp).",
    )

    add_heading1(doc, "3. HƯỚNG DẪN CHI TIẾT TỪNG NGHIỆP VỤ")
    render_login_section(doc, "thamvan", *MOCK_ACCOUNTS["tham_van"])

    add_heading2(doc, "3.2. Xem thông tin cuộc họp được mời tham vấn")
    add_step(doc, 1, "Vào mục “Cuộc họp”, chọn cuộc họp “{}” — tab “Tổng quan” hiển thị chương trình họp và danh sách người tham dự, trong đó có tên Đơn vị tham vấn.".format(MEETING_TITLE))
    add_figure(doc, "thamvan", "01-tong-quan-goc-nhin-tham-van.png", "Tab “Tổng quan” nhìn từ tài khoản Đơn vị tham vấn.")

    add_heading2(doc, "3.3. Xem tài liệu đang tham vấn và gửi góp ý")
    add_step(doc, 1, "Chuyển sang tab “Tài liệu” — tài liệu “{}” đang ở trạng thái “Đang tham vấn”, có thể xem/tải xuống để nghiên cứu.".format(DOC_TITLE))
    add_figure(doc, "thamvan", "02-tai-lieu-dang-tham-van.png", "Tài liệu ở trạng thái “Đang tham vấn”, sẵn sàng để Đơn vị tham vấn xem xét và góp ý.")
    add_step(doc, 2, "Bấm “Góp ý tài liệu”, nhập nội dung góp ý chuyên môn cụ thể (ví dụ: đề nghị bổ sung, làm rõ hoặc điều chỉnh một mục nào đó trong tài liệu).")
    add_figure(doc, "thamvan", "03-modal-gop-y-da-dien.png", "Biểu mẫu “Góp ý tài liệu” đã điền nội dung góp ý chi tiết.")
    add_step(doc, 3, "Bấm gửi. Góp ý được lưu lại và hiển thị công khai cho Chủ trì và Thư ký ngay trên tab “Tài liệu”; tài liệu chuyển sang trạng thái “Đã nhận góp ý”.")
    add_figure(doc, "thamvan", "04-tai-lieu-da-nhan-gop-y.png", "Sau khi gửi, tài liệu chuyển sang trạng thái “Đã nhận góp ý” — Đơn vị tham vấn cũng nhìn thấy lại nội dung góp ý của chính mình.")

    add_heading1(doc, "4. CÁC TRƯỜNG HỢP ĐẶC BIỆT / NGOẠI LỆ")
    add_bullet(doc, "Đơn vị tham vấn chỉ gửi góp ý được khi tài liệu đang ở trạng thái “Đang tham vấn” — nếu Chủ trì chọn chốt thẳng tài liệu mà không gửi tham vấn, bước này sẽ không xuất hiện.")
    add_bullet(doc, "Sau khi đã gửi góp ý, nội dung góp ý không thể chỉnh sửa hoặc xoá — nếu cần bổ sung, Đơn vị tham vấn nên trao đổi trực tiếp với Thư ký/Chủ trì ngoài hệ thống hoặc chờ tài liệu quay lại trạng thái tham vấn ở phiên bản sau (nếu có).")
    add_bullet(doc, "Nếu không có phản hồi trước khi Thư ký hoàn thiện tài liệu, tài liệu vẫn được xử lý tiếp theo tiến độ chung của cuộc họp — góp ý muộn nên được gửi càng sớm càng tốt trong thời gian tài liệu ở trạng thái tham vấn.")

    add_heading1(doc, "5. CHECKLIST HOÀN THÀNH VAI TRÒ ĐƠN VỊ THAM VẤN")
    add_check(doc, "Đăng nhập hệ thống bằng tài khoản Google được cấp vai trò Đơn vị tham vấn.")
    add_check(doc, "Kiểm tra cuộc họp và tài liệu được mời tham vấn.")
    add_check(doc, "Xem/tải xuống tài liệu đang ở trạng thái “Đang tham vấn”.")
    add_check(doc, "Gửi góp ý bằng văn bản trước thời hạn hoàn thiện tài liệu.")
    add_check(doc, "(Nếu được mời dự họp chính thức) Tham dự đầy đủ các thao tác như một người tham dự — xem tài liệu hướng dẫn dành cho Thành viên.")

    enable_update_fields(doc)
    path = os.path.join(OUT, "03_User_Guide_Don_Vi_Tham_Van.docx")
    doc.save(path)
    print("Saved", path)


# ---------------------------------------------------------------------------
# 4. THANH VIEN
# ---------------------------------------------------------------------------

def build_thanh_vien():
    FIG_COUNTER["n"] = 0
    doc = Document()
    configure_base_styles(doc)
    role_title = "DÀNH CHO THÀNH VIÊN THAM DỰ"
    setup_page(doc.sections[0])
    add_cover(doc, role_title, "Thành viên tham dự cuộc họp: phản hồi lời mời, điểm danh, phát biểu và biểu quyết")

    sec2 = doc.add_section(WD_SECTION.NEW_PAGE)
    setup_page(sec2)
    setup_header_footer(sec2, "Thành viên")
    restart_page_numbering(sec2, start=1)

    add_para(doc, "MỤC LỤC", size=14, bold=True, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=10)
    add_toc(doc)

    add_heading1(doc, "1. THÔNG TIN VAI TRÒ THÀNH VIÊN")
    add_para(
        doc,
        "Thành viên là 1 trong 4 vai trò cố định của SMR — vai trò có số lượng người dùng đông nhất trong mỗi "
        "cuộc họp. Thành viên tham dự cuộc họp, điểm danh, xem tài liệu, ghi chú cá nhân, tham gia trao đổi "
        "(mic/chia sẻ màn hình), gửi ý kiến, yêu cầu hỗ trợ và biểu quyết khi được Chủ trì yêu cầu.",
    )
    add_heading2(doc, "1.1. Tài khoản mẫu dùng trong tài liệu này")
    add_bullet(doc, "Email: thanhvien1@student.bdu.edu.vn")
    add_bullet(doc, "Họ tên: Phạm Thị Dung")
    add_bullet(doc, "Vai trò trong cuộc họp minh hoạ: Thành viên")
    add_para(
        doc,
        "(Một thành viên khác trong cùng cuộc họp — Hoàng Văn Em, thanhvien2@student.bdu.edu.vn — được Chủ "
        "trì gán tạm thời vai trò “Hỗ trợ điều hành” để hỗ trợ xử lý yêu cầu trong cuộc họp; xem chi "
        "tiết trong tài liệu hướng dẫn dành cho Chủ trì, mục 3.3.)",
    )
    add_heading2(doc, "1.2. Quyền hạn chính")
    add_bullet(doc, "Nhận và phản hồi thư mời họp (Chấp nhận / Từ chối).")
    add_bullet(doc, "Tự điểm danh khi tham dự; xem tài liệu cuộc họp (kèm tìm kiếm nội dung, phóng to/thu nhỏ).")
    add_bullet(doc, "Xem sơ đồ chỗ ngồi (chế độ chỉ xem).")
    add_bullet(doc, "Ghi chú cá nhân riêng tư trong lúc họp — chỉ bản thân xem được, kể cả sau này tra cứu lại lịch sử.")
    add_bullet(doc, "Trong lúc họp: bật/tắt mic, đăng ký phát biểu, chia sẻ màn hình, gửi yêu cầu hỗ trợ, gửi ý kiến (kèm tài liệu nếu cần), biểu quyết khi có phiên biểu quyết.")
    add_bullet(doc, "Tra cứu lại lịch sử các cuộc họp đã kết thúc, bao gồm biên bản đã được duyệt.")

    add_heading1(doc, "2. TỔNG QUAN NGHIỆP VỤ")
    add_para(
        doc,
        "Thành viên tham gia vào cuộc họp từ khi nhận được thư mời (ngay sau khi Thư ký tạo cuộc họp) cho đến "
        "khi cuộc họp kết thúc và biên bản được duyệt. Trong suốt cuộc họp, Thành viên vừa là người quan sát "
        "(xem tài liệu, sơ đồ chỗ ngồi) vừa là người tham gia chủ động (điểm danh, phát biểu, gửi ý kiến, "
        "biểu quyết).",
    )
    add_para(
        doc,
        "Tài liệu này minh hoạ toàn bộ luồng nghiệp vụ trên bằng ví dụ thực tế: Thành viên Phạm Thị Dung tham "
        "dự cuộc họp “{}”.".format(MEETING_TITLE),
    )

    add_heading1(doc, "3. HƯỚNG DẪN CHI TIẾT TỪNG NGHIỆP VỤ")
    render_login_section(doc, "thanh-vien", *MOCK_ACCOUNTS["thanh_vien"])

    add_heading2(doc, "3.2. Nhận và phản hồi thư mời họp")
    add_step(doc, 1, "Sau khi được Thư ký thêm vào danh sách tham dự, chuông thông báo ở góc trên bên phải xuất hiện số lượng thông báo mới, bao gồm “Thư mời” tham dự cuộc họp.")
    add_figure(doc, "thanh-vien", "01-thong-bao-thu-moi.png", "Chuông thông báo hiển thị thư mời tham dự cuộc họp mới.")
    add_step(doc, 2, "Vào chi tiết cuộc họp, tab “Tổng quan” — tại mục thông tin của bản thân xuất hiện 2 nút “Chấp nhận” / “Từ chối”.")
    add_figure(doc, "thanh-vien", "02-tong-quan-cho-phan-hoi.png", "Thành viên chưa phản hồi thư mời — hiển thị nút “Chấp nhận” / “Từ chối”.")
    add_step(doc, 3, "Bấm “Chấp nhận” nếu tham dự được, hoặc “Từ chối” nếu không thể tham dự.")

    add_heading2(doc, "3.3. Xem tài liệu và tìm kiếm nội dung")
    add_step(doc, 1, "Vào tab “Tài liệu”, mở tài liệu cần xem bằng trình xem PDF tích hợp sẵn trong hệ thống (không cần tải phần mềm ngoài).")
    add_step(doc, 2, "Dùng ô tìm kiếm để tra cứu nhanh một từ khoá trong tài liệu — hệ thống làm nổi bật kết quả và cho phép nhảy giữa các trang có chứa từ khoá.")
    add_figure(doc, "thanh-vien", "03-xem-tai-lieu-tim-kiem.png", "Tìm kiếm từ khoá “dự phòng” trong tài liệu — hệ thống hiển thị “1/3 trang” khớp kết quả và đánh dấu vị trí trên thanh điều hướng trang.")

    add_heading2(doc, "3.4. Điểm danh")
    add_step(doc, 1, "Vào tab “Điểm danh” — trước khi điểm danh, trạng thái hiển thị “Chưa điểm danh”.")
    add_figure(doc, "thanh-vien", "04-diem-danh-truoc.png", "Tab “Điểm danh” trước khi Thành viên tự điểm danh.")
    add_step(doc, 2, "Bấm “Có mặt” (hoặc “Vắng mặt” nếu không tham dự được nhưng vẫn muốn ghi nhận; ngoài ra còn có lựa chọn “Uỷ quyền” cho người khác).")
    add_figure(doc, "thanh-vien", "05-diem-danh-co-mat.png", "Trạng thái điểm danh chuyển thành “Có mặt” ngay sau khi Thành viên tự điểm danh.")

    add_heading2(doc, "3.5. Xem sơ đồ chỗ ngồi")
    add_step(doc, 1, "Vào tab “Sơ đồ chỗ ngồi” để xem vị trí ngồi của mình và những người tham dự khác (chế độ chỉ xem, không chỉnh sửa được).")
    add_figure(doc, "thanh-vien", "06-xem-so-do-cho-ngoi.png", "Sơ đồ chỗ ngồi ở chế độ chỉ xem dành cho Thành viên.")

    add_heading2(doc, "3.6. Ghi chú cá nhân")
    add_para(doc, "Ghi chú cá nhân là không gian riêng tư tuyệt đối của từng người tham dự — không ai khác, kể cả Chủ trì, xem được nội dung này.")
    add_step(doc, 1, "Vào tab “Ghi chú”, nhập nội dung cần lưu ý cho bản thân trong lúc theo dõi cuộc họp.")
    add_figure(doc, "thanh-vien", "07-ghi-chu-da-dien.png", "Ô ghi chú cá nhân đã được nhập nội dung.")
    add_step(doc, 2, "Bấm lưu. Ghi chú được lưu lại và có thể xem/sửa lại bất cứ lúc nào trong suốt cuộc họp.")
    add_figure(doc, "thanh-vien", "08-ghi-chu-da-luu.png", "Ghi chú cá nhân đã được lưu thành công.")

    add_heading2(doc, "3.7. Tham gia trong cuộc họp: mic, chia sẻ màn hình, đăng ký phát biểu")
    add_step(doc, 1, "Khi cuộc họp chuyển sang “Đang diễn ra”, vào tab “Trong cuộc họp” — giao diện dạng phòng họp trực tuyến (kiểu Google Meet) với 3 nút thao tác chính: Bật mic, Chia sẻ màn hình, Đăng ký phát biểu.")
    add_figure(doc, "thanh-vien", "09-trong-cuoc-hop-ban-dau.png", "Giao diện “Trong cuộc họp” ở trạng thái ban đầu — chưa có ai chia sẻ màn hình.")
    add_step(doc, 2, "Bấm “Đăng ký phát biểu” để gửi yêu cầu vào hàng chờ; Chủ trì sẽ chấp nhận và cấp quyền mic tương ứng (xem hướng dẫn dành cho Chủ trì, mục 3.5).")
    add_step(doc, 3, "Nút “Chia sẻ màn hình” cho phép chia sẻ trực tiếp màn hình của mình cho những người tham dự khác xem qua kết nối WebRTC thời gian thực.")

    add_heading2(doc, "3.8. Gửi yêu cầu hỗ trợ")
    add_step(doc, 1, "Khi gặp sự cố (kỹ thuật, âm thanh...) trong lúc họp, bấm nút gửi yêu cầu hỗ trợ và mô tả ngắn gọn vấn đề gặp phải.")
    add_figure(doc, "thanh-vien", "10-modal-yeu-cau-ho-tro.png", "Biểu mẫu gửi yêu cầu hỗ trợ đã điền nội dung.")
    add_step(doc, 2, "Gửi đi. Yêu cầu xuất hiện trong hàng chờ để Chủ trì, Thư ký hoặc người giữ vai trò “Hỗ trợ điều hành” tiếp nhận và xử lý.")

    add_heading2(doc, "3.9. Gửi ý kiến")
    add_step(doc, 1, "Vào tab “Ý kiến”, nhập nội dung ý kiến đóng góp cho nội dung đang được thảo luận; có thể đính kèm liên kết tới một tài liệu cụ thể của cuộc họp nếu ý kiến liên quan trực tiếp đến tài liệu đó.")
    add_figure(doc, "thanh-vien", "11-y-kien-da-dien.png", "Biểu mẫu gửi ý kiến đã điền nội dung và đính kèm tài liệu liên quan.")
    add_step(doc, 2, "Gửi đi. Ý kiến được ghi nhận và có thể được Thư ký tự động kéo vào biên bản cuộc họp sau khi kết thúc (xem hướng dẫn dành cho Thư ký, mục 3.8).")

    add_heading2(doc, "3.10. Biểu quyết")
    add_step(doc, 1, "Khi Chủ trì khởi tạo phiên biểu quyết, tab “Biểu quyết” hiển thị các lựa chọn kèm đồng hồ đếm ngược thời gian còn lại của phiên.")
    add_step(doc, 2, "Chọn một lựa chọn phù hợp (ví dụ “Đồng ý”).")
    add_figure(doc, "thanh-vien", "12-bieu-quyet-da-chon.png", "Đã chọn lựa chọn biểu quyết, sẵn sàng gửi.")
    add_step(doc, 3, "Bấm “Biểu quyết” để gửi lựa chọn. Lưu ý: chỉ có thể biểu quyết trong thời gian phiên còn hiệu lực (đồng hồ đếm ngược chưa về 0:00); sau khi gửi không thể đổi lại lựa chọn.")
    add_figure(doc, "thanh-vien", "13-bieu-quyet-thanh-cong.png", "Biểu quyết đã được ghi nhận thành công — hiển thị trạng thái “Đã biểu quyết”.")

    add_heading2(doc, "3.11. Tra cứu lịch sử cuộc họp đã kết thúc")
    add_para(doc, "Sau khi cuộc họp kết thúc và biên bản được Chủ trì duyệt, Thành viên vẫn có thể quay lại cuộc họp bất cứ lúc nào để tra cứu thông tin.")
    add_step(doc, 1, "Vào mục “Cuộc họp”, tìm cuộc họp có trạng thái “Đã kết thúc” trong danh sách.")
    add_figure(doc, "thanh-vien", "15-tra-cuu-danh-sach-cuoc-hop.png", "Danh sách cuộc họp — cuộc họp “{}” ở trạng thái “Đã kết thúc”.".format(MEETING_TITLE))
    add_step(doc, 2, "Mở lại cuộc họp, vào tab “Biên bản” để xem nội dung chính thức đã được Chủ trì duyệt, gồm nội dung chính, ý kiến thảo luận tổng hợp, kết luận và file đính kèm.")
    add_figure(doc, "thanh-vien", "14-tra-cuu-lich-su-bien-ban.png", "Xem lại biên bản đã “Đã duyệt” của cuộc họp đã kết thúc.")

    add_heading1(doc, "4. CÁC TRƯỜNG HỢP ĐẶC BIỆT / NGOẠI LỆ")
    add_bullet(doc, "Nếu bấm “Từ chối” thư mời, Thành viên vẫn có thể xem lại thông tin cuộc họp nhưng một số thao tác tương tác trong lúc họp (điểm danh, phát biểu, biểu quyết...) sẽ không khả dụng.")
    add_bullet(doc, "Nếu phiên biểu quyết kết thúc (hết giờ hoặc bị Chủ trì đóng sớm) trước khi kịp gửi lựa chọn, Thành viên sẽ không thể biểu quyết cho phiên đó nữa — nút “Biểu quyết” tự động bị khoá.")
    add_bullet(doc, "Ghi chú cá nhân không xuất hiện ở bất kỳ đâu ngoài chính tài khoản đã tạo ra nó — kể cả trong biên bản cuộc họp hay màn hình tra cứu lịch sử của người khác.")
    add_bullet(doc, "Trong một số cuộc họp, một thành viên có thể được Chủ trì gán tạm thời vai trò “Hỗ trợ điều hành” — khi đó thành viên đó có thêm quyền điểm danh hộ người khác và xử lý yêu cầu hỗ trợ, ngoài các quyền thông thường của Thành viên.")

    add_heading1(doc, "5. CHECKLIST HOÀN THÀNH VAI TRÒ THÀNH VIÊN")
    add_check(doc, "Đăng nhập hệ thống bằng tài khoản Google được cấp vai trò Thành viên.")
    add_check(doc, "Phản hồi thư mời họp (Chấp nhận/Từ chối).")
    add_check(doc, "Xem trước tài liệu cuộc họp; dùng tìm kiếm nếu cần tra cứu nhanh.")
    add_check(doc, "Điểm danh khi tham dự.")
    add_check(doc, "Xem sơ đồ chỗ ngồi để biết vị trí của mình.")
    add_check(doc, "Ghi chú cá nhân (nếu cần) trong lúc theo dõi cuộc họp.")
    add_check(doc, "Tham gia trao đổi trong cuộc họp: bật mic khi được cấp quyền, đăng ký phát biểu, chia sẻ màn hình khi cần.")
    add_check(doc, "Gửi yêu cầu hỗ trợ nếu gặp sự cố.")
    add_check(doc, "Gửi ý kiến đóng góp cho nội dung đang thảo luận.")
    add_check(doc, "Biểu quyết khi có phiên biểu quyết đang diễn ra.")
    add_check(doc, "Sau khi họp kết thúc: tra cứu lại biên bản đã duyệt khi cần.")

    enable_update_fields(doc)
    path = os.path.join(OUT, "04_User_Guide_Thanh_Vien.docx")
    doc.save(path)
    print("Saved", path)


if __name__ == "__main__":
    build_chu_tri()
    build_thu_ky()
    build_tham_van()
    build_thanh_vien()
    print("DONE")
