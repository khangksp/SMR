"""Trang Soạn biên bản: nạp biên bản AI thành từng đoạn, phần đầu lấy từ dữ liệu cuộc họp, lưu chỉnh sửa."""

import io
import zipfile

import pytest

from app.helpers import AIMeetingClient
from app.helpers.MinutesSegmenter import docx_to_text, segment
from app.models import db
from tests.helpers import mark_in_progress

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def _docx(paragraphs):
    def p(text, bold=False):
        rpr = "<w:rPr><w:b/></w:rPr>" if bold else ""
        return f"<w:p><w:r>{rpr}<w:t>{text}</w:t></w:r></w:p>"

    body = "".join(p(t, b) for t, b in paragraphs)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("word/document.xml", f'<w:document xmlns:w="{W}"><w:body>{body}</w:body></w:document>')
    return buf.getvalue()


AI_DOCX = [
    ("BIÊN BẢN HỌP CHUYÊN MÔN", True),
    ("I. Thời gian, địa điểm:", True),
    ("Thời gian: 09:00 giờ, ngày  tháng  năm 2026", False),
    ("II. Thành phần tham dự:", True),
    ("Chủ tọa: Người Không Có Mặt.", False),
    ("III. Nội dung cuộc họp:", True),
    ("Thảo luận về kế hoạch tập huấn.", False),
    ("IV. Kết luận cuộc họp:", True),
    ("Giao Thư Ký Soạn chuẩn bị tài liệu trước thứ Hai.", False),
    ("Thống nhất tổ chức vào thứ Tư.", False),
    ("Cuộc họp kết thúc lúc 11:00.", False),
    ("Nơi nhận:", True),
]


@pytest.fixture()
def meeting(client, make_user, monkeypatch):
    secretary, sec = make_user("thuky_soan@example.com", "Thư Ký Soạn")
    chair, chair_h = make_user("chutri_soan@example.com", "Chủ Trì Soạn")
    member, member_h = make_user("tv_soan@example.com", "Thành Viên Soạn")
    resp = client.post(
        "/api/v1/meetings",
        json={
            "tieu_de": "Họp soạn biên bản",
            "thoi_gian_bat_dau": "2026-08-20T02:00:00",
            "chu_tri_user_id": chair["id"],
            "thanh_vien_user_ids": [member["id"]],
        },
        headers=sec,
    )
    mid = resp.get_json()["data"]["id"]
    from app.models.Meeting import Meeting

    mark_in_progress(db.session.get(Meeting, mid))
    monkeypatch.setattr(AIMeetingClient, "export_transcript", lambda *a, **k: _docx(AI_DOCX))
    return {"id": mid, "sec": sec, "chair": chair_h, "member": member_h, "secretary": secretary, "chair_user": chair}


def _url(m, suffix=""):
    return f"/api/v1/meetings/{m['id']}/minutes/editor{suffix}"


def test_segmenter_marks_conclusion_and_footer():
    blocks = segment(docx_to_text(_docx(AI_DOCX)))
    by_text = {b["text"]: b for b in blocks}
    assert by_text["IV. Kết luận cuộc họp:"]["loai"] == "tieu_de"
    assert by_text["Thống nhất tổ chức vào thứ Tư."]["trong_ket_luan"] is True
    assert by_text["Thảo luận về kế hoạch tập huấn."]["trong_ket_luan"] is False
    assert by_text["Cuộc họp kết thúc lúc 11:00."]["loai"] == "ky_thuat"
    assert by_text["Nơi nhận:"]["loai"] == "ky_thuat"


def test_import_uses_meeting_data_for_header(client, meeting):
    assert client.get(_url(meeting), headers=meeting["sec"]).get_json()["data"]["blocks"] is None
    resp = client.post(_url(meeting, "/import"), json={"source": "ai"}, headers=meeting["sec"])
    assert resp.status_code == 200, resp.get_json()
    data = resp.get_json()["data"]
    texts = [b["text"] for b in data["blocks"]]
    # phần đầu là dữ liệu thật, không phải chủ toạ AI tự điền
    assert "Chủ tọa: Chủ Trì Soạn." in texts
    assert "Thư ký: Thư Ký Soạn." in texts
    assert "Thời gian: 09 giờ 00, ngày 20 tháng 08 năm 2026." in texts  # 02:00 UTC = 09:00 giờ Việt Nam
    assert not any("Người Không Có Mặt" in t for t in texts)
    assert "Thảo luận về kế hoạch tập huấn." in texts
    assert not any("Nơi nhận" in t for t in texts)
    assert data["meeting_info"]["chu_tri"] == ["Chủ Trì Soạn"]
    # phần đầu, phần cuối theo mẫu dựng từ cuộc họp
    assert data["meta"]["tieu_de"] == "BIÊN BẢN HỌP"
    assert data["meta"]["phu_de"] == "Họp soạn biên bản"
    assert data["meta"]["ky_phai"] == "Chủ Trì Soạn" and data["meta"]["ky_trai"] == "Thư Ký Soạn"
    assert data["meta"]["dia_danh_ngay"].endswith("ngày 20 tháng 08 năm 2026")
    assert any(b["loai"] == "bang" and "Chức vụ/ Đơn vị" in b["text"] for b in data["blocks"])
    # gợi ý người theo tên xuất hiện trong mục Kết luận
    task = next(b for b in data["blocks"] if b["text"].startswith("Giao Thư Ký Soạn"))
    assert [(a["ho_va_ten"], a["vai_tro"], a["goi_y"]) for a in task["assignees"]] == [("Thư Ký Soạn", "R", True), ("Thư Ký Soạn", "A", True)]
    assert len({b["id"] for b in data["blocks"]}) == len(data["blocks"])


def test_blank_import_and_permissions(client, meeting):
    assert client.post(_url(meeting, "/import"), json={"source": "blank"}, headers=meeting["chair"]).status_code == 403
    assert client.get(_url(meeting), headers=meeting["member"]).status_code == 403
    resp = client.post(_url(meeting, "/import"), json={"source": "blank"}, headers=meeting["sec"])
    assert resp.status_code == 200
    assert any(b["section"] == "IV. Kết luận cuộc họp" for b in resp.get_json()["data"]["blocks"])
    chair_view = client.get(_url(meeting), headers=meeting["chair"]).get_json()["data"]
    assert chair_view["can_edit"] is False and chair_view["blocks"]


def test_save_validates_and_normalises(client, meeting):
    blocks = client.post(_url(meeting, "/import"), json={"source": "ai"}, headers=meeting["sec"]).get_json()["data"]["blocks"]
    task = next(b for b in blocks if b["text"].startswith("Thống nhất"))
    task["text"] = "Thống nhất tổ chức vào sáng thứ Tư."
    task["cong_viec"] = "Tổ chức tập huấn"
    task["thoi_han"] = "2026-08-27"
    task["assignees"] = [
        {"user_id": meeting["chair_user"]["id"], "ho_va_ten": "Tên giả", "vai_tro": "a"},
        {"user_id": meeting["chair_user"]["id"], "ho_va_ten": "Tên giả", "vai_tro": "A"},
    ]
    blocks.append({"loai": "noi_dung", "text": "Đoạn thêm mới.", "section": task["section"], "trong_ket_luan": True})
    resp = client.put(_url(meeting), json={"blocks": blocks}, headers=meeting["sec"])
    assert resp.status_code == 200, resp.get_json()
    saved = resp.get_json()["data"]["blocks"]
    t = next(b for b in saved if b["cong_viec"] == "Tổ chức tập huấn")
    assert t["assignees"] == [
        {"user_id": meeting["chair_user"]["id"], "ho_va_ten": "Chủ Trì Soạn", "vai_tro": "A", "goi_y": False}
    ]
    assert t["thoi_han"] == "2026-08-27"
    assert saved[-1]["text"] == "Đoạn thêm mới." and saved[-1]["id"]
    assert len({b["id"] for b in saved}) == len(saved)

    # sửa phần đầu, phần cuối; trường lạ bị bỏ qua
    resp = client.put(_url(meeting), json={"blocks": saved, "meta": {"so_hieu": "Số: 12/BB-AIDTI", "la": "x"}}, headers=meeting["sec"])
    meta = resp.get_json()["data"]["meta"]
    assert meta["so_hieu"] == "Số: 12/BB-AIDTI" and "la" not in meta and meta["tieu_de"] == "BIÊN BẢN HỌP"
    assert client.put(_url(meeting), json={"blocks": saved, "meta": {"so_hieu": 5}}, headers=meeting["sec"]).status_code == 400

    bad = [dict(saved[0], assignees=[{"user_id": 999999, "vai_tro": "R"}], loai="noi_dung")]
    assert client.put(_url(meeting), json={"blocks": bad}, headers=meeting["sec"]).status_code == 400
    assert client.put(_url(meeting), json={"blocks": [dict(saved[0], text="  ")]}, headers=meeting["sec"]).status_code == 400
    assert client.put(_url(meeting), json={"blocks": saved}, headers=meeting["chair"]).status_code == 403


def test_locked_after_submit(client, meeting):
    blocks = client.post(_url(meeting, "/import"), json={"source": "blank"}, headers=meeting["sec"]).get_json()["data"]["blocks"]
    from app.models.Meeting import Meeting

    db.session.get(Meeting, meeting["id"]).trang_thai = "DA_KET_THUC"
    db.session.commit()
    assert client.post(f"/api/v1/meetings/{meeting['id']}/minutes/submit", headers=meeting["sec"]).status_code == 200
    assert client.put(_url(meeting), json={"blocks": blocks}, headers=meeting["sec"]).status_code == 400
    assert client.post(_url(meeting, "/import"), json={"source": "blank"}, headers=meeting["sec"]).status_code == 400
    assert client.get(_url(meeting), headers=meeting["sec"]).get_json()["data"]["can_edit"] is False


def test_old_layout_blocks_are_dropped(client, meeting):
    """Biên bản nạp trước khi có mẫu còn tiêu đề và chữ ký trong các đoạn: mở trang không hiện lại lần nữa."""
    from app.models.MeetingMinutes import MeetingMinutes

    old = [
        {"id": "b1", "loai": "tieu_de", "section": None, "trong_ket_luan": False, "text": "BIÊN BẢN HỌP", "assignees": [], "cong_viec": "", "thoi_han": None},
        {"id": "b2", "loai": "tieu_de", "section": None, "trong_ket_luan": False, "text": "Họp soạn biên bản", "assignees": [], "cong_viec": "", "thoi_han": None},
        {"id": "b3", "loai": "noi_dung", "section": "III", "trong_ket_luan": False, "text": "Nội dung giữ lại.", "assignees": [], "cong_viec": "", "thoi_han": None},
        {"id": "b4", "loai": "ky_thuat", "section": None, "trong_ket_luan": False, "text": "THƯ KÝ\nThư Ký Soạn", "assignees": [], "cong_viec": "", "thoi_han": None},
        {"id": "b5", "loai": "ky_thuat", "section": None, "trong_ket_luan": False, "text": "CHỦ TRÌ\nChủ Trì Soạn", "assignees": [], "cong_viec": "", "thoi_han": None},
    ]
    db.session.add(MeetingMinutes(meeting_id=meeting["id"], blocks=old))
    db.session.commit()
    blocks = client.get(_url(meeting), headers=meeting["sec"]).get_json()["data"]["blocks"]
    assert [b["text"] for b in blocks] == ["Nội dung giữ lại."]


def test_rich_text_is_sanitised():
    from app.helpers.RichText import sanitize

    # Định dạng thanh công cụ tạo ra được giữ nguyên như trình duyệt viết
    kept = '<b>Đậm</b> <i>nghiêng</i> <u>gạch</u> <span style="color: rgb(192, 0, 0);">đỏ</span>&nbsp;x<br>dòng 2'
    assert sanitize(kept) == (kept, "Đậm nghiêng gạch đỏ x\ndòng 2")
    # Thẻ lạ, script, thuộc tính sự kiện, kiểu chữ nguy hiểm bị bỏ, chữ còn lại
    html, text = sanitize(
        '<strong onclick="x()">A</strong><script>alert(1)</script><img src=x onerror=y>'
        '<span style="color: red; background-image: url(evil)">B</span><a href="javascript:z">C</a>'
        '<font color="#1f4e79">D</font>'
    )
    assert html == '<b>A</b><span style="color: red;">B</span>C<span style="color: #1f4e79;">D</span>'
    assert text == "ABCD"
    # Màu gắn thẳng vào thẻ đậm/gạch chân vẫn giữ; style rỗng bỏ đi
    assert sanitize('<u style="color: rgb(192, 0, 0);">HỌP</u><i style="">x</i>')[0] == '<u style="color: rgb(192, 0, 0);">HỌP</u><i>x</i>'
    # Không có định dạng thì không lưu HTML
    assert sanitize("Chỉ là chữ &amp; số") == (None, "Chỉ là chữ & số")


def test_save_keeps_formatting(client, meeting):
    blocks = client.post(_url(meeting, "/import"), json={"source": "blank"}, headers=meeting["sec"]).get_json()["data"]["blocks"]
    b = next(x for x in blocks if x["loai"] == "noi_dung")
    b["html"] = 'Giao <b>Thư Ký Soạn</b> lập <span style="color: rgb(192, 0, 0);">kế hoạch</span><script>x</script>'
    b["text"] = "chữ cũ không khớp"
    saved = client.put(_url(meeting), json={"blocks": blocks}, headers=meeting["sec"]).get_json()["data"]["blocks"]
    got = next(x for x in saved if x["id"] == b["id"])
    assert got["html"] == 'Giao <b>Thư Ký Soạn</b> lập <span style="color: rgb(192, 0, 0);">kế hoạch</span>'
    assert got["text"] == "Giao Thư Ký Soạn lập kế hoạch"


def test_meta_keeps_formatting(client, meeting):
    blocks = client.post(_url(meeting, "/import"), json={"source": "blank"}, headers=meeting["sec"]).get_json()["data"]["blocks"]
    meta = {"tieu_de": "x", "html": {"tieu_de": 'BIÊN BẢN <u>HỌP</u><img src=x onerror=y>', "so_hieu": "", "la": "<b>z</b>"}}
    got = client.put(_url(meeting), json={"blocks": blocks, "meta": meta}, headers=meeting["sec"]).get_json()["data"]["meta"]
    assert got["html"] == {"tieu_de": "BIÊN BẢN <u>HỌP</u>"}
    assert got["tieu_de"] == "BIÊN BẢN HỌP"
    assert client.put(_url(meeting), json={"blocks": blocks, "meta": {"html": "x"}}, headers=meeting["sec"]).status_code == 400


def test_alignment_saved(client, meeting):
    blocks = client.post(_url(meeting, "/import"), json={"source": "blank"}, headers=meeting["sec"]).get_json()["data"]["blocks"]
    b = next(x for x in blocks if x["loai"] == "noi_dung")
    b["align"] = "center"
    meta = {"align": {"tieu_de": "right", "noi_nhan": "giua", "la": "left"}}
    data = client.put(_url(meeting), json={"blocks": blocks, "meta": meta}, headers=meeting["sec"]).get_json()["data"]
    assert next(x for x in data["blocks"] if x["id"] == b["id"])["align"] == "center"
    assert data["meta"]["align"] == {"tieu_de": "right"}
    b["align"] = "middle"
    assert client.put(_url(meeting), json={"blocks": blocks}, headers=meeting["sec"]).status_code == 400


def test_list_indent_font_saved(client, meeting):
    from app.helpers.RichText import sanitize

    assert sanitize('<span style="font-family: &quot;Times New Roman&quot;;">a</span><span style="font-family: Comic Sans MS;">b</span>')[0] == (
        '<span style="font-family: &quot;Times New Roman&quot;;">a</span>b'
    )
    blocks = client.post(_url(meeting, "/import"), json={"source": "blank"}, headers=meeting["sec"]).get_json()["data"]["blocks"]
    b = next(x for x in blocks if x["loai"] == "noi_dung")
    b["list"] = "dash"
    b["indent"] = {"left": 1.256, "first": -99}
    saved = client.put(_url(meeting), json={"blocks": blocks}, headers=meeting["sec"]).get_json()["data"]["blocks"]
    got = next(x for x in saved if x["id"] == b["id"])
    assert got["list"] == "dash" and got["indent"] == {"left": 1.26, "first": -5.0}
    b["list"] = "star"
    assert client.put(_url(meeting), json={"blocks": blocks}, headers=meeting["sec"]).status_code == 400
    b["list"], b["indent"] = None, {"left": "x"}
    assert client.put(_url(meeting), json={"blocks": blocks}, headers=meeting["sec"]).status_code == 400


def test_table_cell_formatting_saved(client, meeting):
    blocks = client.post(_url(meeting, "/import"), json={"source": "blank"}, headers=meeting["sec"]).get_json()["data"]["blocks"]
    t = next(x for x in blocks if x["loai"] == "bang")
    t["cells_html"] = [[None, "<b>Họ</b> và tên<script>x</script>", None], [None, "plain", '<span style="color: red;">A</span>']]
    t["cell_align"] = [[None, "center", "giua"], [None, None, "right"]]
    t["cell_bg"] = [["#f2f2f2", "url(x)", None]]
    saved = client.put(_url(meeting), json={"blocks": blocks}, headers=meeting["sec"]).get_json()["data"]["blocks"]
    got = next(x for x in saved if x["id"] == t["id"])
    assert got["cells_html"] == [[None, "<b>Họ</b> và tên", None], [None, None, '<span style="color: red;">A</span>']]
    assert got["cell_align"] == [[None, "center", None], [None, None, "right"]]
    assert got["cell_bg"] == [["#f2f2f2", None, None]]
    t["cells_html"] = "x"
    assert client.put(_url(meeting), json={"blocks": blocks}, headers=meeting["sec"]).status_code == 400


def test_export_docx_matches_editor(client, meeting):
    """Bản Word dùng đúng khổ A4, lề, phông của trang soạn; giữ đậm, gạch đầu dòng, căn lề, độ rộng cột bảng."""
    from docx import Document

    from app.services.minutesExport import TEXT_W, table_col_widths

    blocks = client.post(_url(meeting, "/import"), json={"source": "blank"}, headers=meeting["sec"]).get_json()["data"]["blocks"]
    b = next(x for x in blocks if x["loai"] == "noi_dung")
    b.update(html="Giao <b>Thư Ký</b> làm", text="Giao Thư Ký làm", list="dash", align="center")
    t = next(x for x in blocks if x["loai"] == "bang")
    t["cell_bg"] = [["#deeaf6"]]
    client.put(_url(meeting), json={"blocks": blocks}, headers=meeting["sec"])

    resp = client.get(_url(meeting, "/export?format=docx"), headers=meeting["sec"])
    assert resp.status_code == 200, resp.get_data(as_text=True)[:200]
    assert resp.headers["Content-Disposition"].endswith(".docx")
    doc = Document(io.BytesIO(resp.data))
    sec = doc.sections[0]
    assert round(sec.page_width.cm, 1) == 21.0 and round(sec.left_margin.cm, 1) == 3.0 and round(sec.right_margin.cm, 1) == 2.0
    par = next(p for p in doc.paragraphs if "Thư Ký" in p.text and p.text.startswith("-"))
    assert par.alignment == 1  # căn giữa
    assert any(r.bold and r.text == "Thư Ký" for r in par.runs)
    assert par.runs[0].font.name == "Times New Roman" and par.runs[0].font.size.pt == 13
    # bảng thành phần: độ rộng cột theo cùng công thức với trang soạn
    tbl = next(tb for tb in doc.tables if tb.cell(0, 0).text.strip().lower() == "stt")
    rows = [[c.text for c in r.cells] for r in tbl.rows]
    assert [round(c.width.cm, 2) for c in tbl.rows[0].cells] == [round(w, 2) for w in table_col_widths(rows)]
    assert abs(sum(table_col_widths(rows)) - (TEXT_W - 0.75)) < 0.05
    assert 'w:fill="deeaf6"' in tbl.cell(0, 0)._tc.xml
    assert client.get(_url(meeting, "/export?format=xls"), headers=meeting["sec"]).status_code == 400
    assert client.get(_url(meeting, "/export?format=docx"), headers=meeting["member"]).status_code == 403
