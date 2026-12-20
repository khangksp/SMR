"""Khung email HTML dùng chung cho mọi thông báo của SMR.

Email client (Gmail, Outlook) bỏ <style>, không chạy JS, Outlook còn không hiểu flex/grid — nên toàn
bộ dùng <table> + CSS inline, chiều rộng cố định 600px, màu đỏ BDU. Mỗi thư kèm bản chữ trơn
(`text`) cho máy đọc thư không hiển thị HTML.
"""

from datetime import timedelta
from html import escape

from config import Config

BRAND = "#AD171C"
INK = "#1f1a1a"
MUTED = "#6b6160"
LINE = "#ece4e1"
SOFT = "#fbf6f5"


def fmt_vn(dt):
    """Giờ trong DB là UTC (naive) — thư gửi người Việt Nam nên đổi sang giờ Việt Nam (UTC+7)."""
    if dt is None:
        return None
    return (dt + timedelta(hours=7)).strftime("%H:%M ngày %d/%m/%Y")


def poll_url(poll_id):
    return f"{Config.WEB_BASE_URL.rstrip('/')}/opinion-polls/{poll_id}"


def meeting_url(meeting_id, tab=None):
    url = f"{Config.WEB_BASE_URL.rstrip('/')}/meetings/{meeting_id}"
    return f"{url}?tab={tab}" if tab else url


def render_email(title, intro, rows=None, cta=None, note=None, tone="brand", qr=None):
    """Dựng một email. Trả về (html, text).

    - title: dòng tiêu đề lớn trong thư
    - intro: một hai câu mở đầu (chữ trơn, sẽ được escape)
    - rows: [(nhãn, giá trị)] — bảng thông tin cuộc họp; giá trị None thì bỏ dòng
    - cta: (chữ trên nút, đường dẫn)
    - note: dòng chú thích nhỏ cuối thư
    - tone: "brand" | "warn" | "danger" — màu dải nhấn trên đầu thư
    - qr: (content-id, chú thích) — khung ảnh mã QR nhúng trong thư (ảnh gửi kèm qua
      send_email_async(images=...); Gmail chặn ảnh data: nên phải nhúng kiểu cid)
    """
    accent = {"brand": BRAND, "warn": "#C77700", "danger": "#B91C1C"}.get(tone, BRAND)
    rows = [(k, v) for k, v in (rows or []) if v]

    row_html = "".join(
        f'<tr><td style="padding:8px 0;color:{MUTED};font-size:13px;width:140px;vertical-align:top">{escape(k)}</td>'
        f'<td style="padding:8px 0;color:{INK};font-size:14px;font-weight:600">{escape(str(v))}</td></tr>'
        for k, v in rows
    )
    cta_html = (
        f'<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 4px"><tr>'
        f'<td style="background:{accent};border-radius:8px">'
        f'<a href="{escape(cta[1])}" style="display:inline-block;padding:12px 22px;color:#ffffff;'
        f'font-size:14px;font-weight:700;text-decoration:none">{escape(cta[0])}</a></td></tr></table>'
        if cta
        else ""
    )
    note_html = f'<p style="margin:16px 0 0;color:{MUTED};font-size:12.5px;line-height:1.6">{escape(note)}</p>' if note else ""
    qr_html = (
        f'<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 0;width:100%;'
        f'border:1px dashed {LINE};border-radius:10px;background:{SOFT}"><tr>'
        f'<td style="padding:14px;width:170px"><img src="cid:{escape(qr[0])}" width="160" height="160" '
        f'alt="Mã QR điểm danh" style="display:block;border:0;background:#ffffff"></td>'
        f'<td style="padding:14px 14px 14px 0;vertical-align:middle;color:{INK};font-size:13.5px;line-height:1.6">'
        f'<div style="font-weight:700;margin-bottom:4px">Thẻ điểm danh</div>{escape(qr[1])}</td></tr></table>'
        if qr
        else ""
    )

    html = f"""<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(title)}</title></head>
<body style="margin:0;padding:0;background:{SOFT};font-family:'Segoe UI',Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{SOFT};padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid {LINE};border-radius:12px;overflow:hidden">
<tr><td style="background:{BRAND};padding:16px 24px;color:#ffffff">
<div style="font-size:15px;font-weight:800;letter-spacing:.3px">SMART MEETING ROOM</div>
<div style="font-size:12px;opacity:.85">Trường Đại học Bình Dương</div></td></tr>
<tr><td style="height:4px;background:{accent};opacity:.35"></td></tr>
<tr><td style="padding:24px">
<h1 style="margin:0 0 10px;font-size:20px;line-height:1.3;color:{INK}">{escape(title)}</h1>
<p style="margin:0 0 14px;color:{INK};font-size:14.5px;line-height:1.6">{escape(intro)}</p>
{f'<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-top:1px solid {LINE};border-bottom:1px solid {LINE}">{row_html}</table>' if row_html else ''}
{cta_html}
{qr_html}
{note_html}
</td></tr>
<tr><td style="padding:14px 24px;border-top:1px solid {LINE};color:{MUTED};font-size:12px;line-height:1.5">
Thư tự động từ hệ thống Smart Meeting Room — Trung tâm Chuyển đổi số, Trường Đại học Bình Dương. Vui lòng không trả lời thư này.
</td></tr>
</table></td></tr></table></body></html>"""

    text_lines = [title, "", intro, ""]
    text_lines += [f"- {k}: {v}" for k, v in rows]
    if cta:
        text_lines += ["", f"{cta[0]}: {cta[1]}"]
    if qr:
        text_lines += ["", f"Thẻ điểm danh (ảnh mã QR — xem bản HTML của thư): {qr[1]}"]
    if note:
        text_lines += ["", note]
    text_lines += ["", "— Smart Meeting Room, Trường Đại học Bình Dương (thư tự động)"]
    return html, "\n".join(text_lines)
