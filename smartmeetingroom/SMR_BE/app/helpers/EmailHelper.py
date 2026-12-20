"""Gửi email NỀN (socketio.start_background_task) để request HTTP không phải chờ SMTP — trước đây
mỗi thư mời tốn ~2s (timeout khi MAIL_USERNAME trống), 3–4 người nhận là request treo 6–8s.
Chưa cấu hình MAIL_USERNAME/MAIL_PASSWORD → chỉ log 1 lần rồi bỏ qua, app vẫn chạy bình thường.

Có MAIL_OUTBOX_DIR thì không gửi thật mà lưu từng thư thành file .html (hộp thư thử khi phát triển).
"""

import base64
import os
import re
from datetime import datetime

from flask import current_app
from flask_mail import Message

from app.extensions import mail, socketio
from app.helpers.logger import setup_logger
from config import Config

logger = setup_logger()
_warned_not_configured = False


def is_mail_configured():
    return bool(Config.MAIL_OUTBOX_DIR or (Config.MAIL_USERNAME and Config.MAIL_PASSWORD))


def _save_to_outbox(subject, recipients, body, html, images=None):
    os.makedirs(Config.MAIL_OUTBOX_DIR, exist_ok=True)
    # Ảnh nhúng kiểu cid: chỉ hiện trong máy đọc thư — file xem thử thì thay bằng data URI.
    for cid, data in images or []:
        if html:
            html = html.replace(f"cid:{cid}", "data:image/png;base64," + base64.b64encode(data).decode())
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", subject.encode("ascii", "ignore").decode())[:40].strip("-")
    path = os.path.join(Config.MAIL_OUTBOX_DIR, f"{stamp}-{slug or 'thu'}.html")
    head = f"<!-- To: {', '.join(recipients)} | Subject: {subject} -->\n"
    with open(path, "w", encoding="utf-8") as f:
        f.write(head + (html or f"<pre>{body}</pre>"))
    logger.info(f"[hộp thư thử] {subject} → {recipients} ({path})")


def _send_sync(app, subject, recipients, body, html, images=None):
    with app.app_context():
        try:
            if Config.MAIL_OUTBOX_DIR:
                _save_to_outbox(subject, recipients, body, html, images)
                return
            msg = Message(subject=subject, recipients=recipients, body=body, html=html)
            for cid, data in images or []:
                msg.attach(f"{cid}.png", "image/png", data, "inline", headers=[("Content-ID", f"<{cid}>")])
            mail.send(msg)
        except Exception as e:
            logger.error(f"Gửi email '{subject}' tới {recipients} thất bại: {e}")


def send_email_async(subject, recipients, body, html=None, images=None):
    """Xếp email vào background task. Gọi SAU KHI đã commit dữ liệu liên quan. Trả về True nếu đã
    xếp lịch gửi, False nếu bỏ qua (chưa cấu hình / không có người nhận).

    Mỗi người nhận một thư riêng — không gom chung "To" để người nhận không thấy email của nhau.
    `images`: [(content-id, bytes PNG)] nhúng vào thư, HTML trỏ tới bằng src="cid:<content-id>"."""
    global _warned_not_configured
    # Bỏ địa chỉ thuộc tên miền dành riêng ".invalid" (RFC 2606) — dùng cho tài khoản thử (đo tải nhiều người):
    # gửi tới đó chỉ dội thư lỗi về hộp thư hệ thống.
    recipients = sorted({r for r in (recipients or []) if r and not r.strip().lower().endswith(".invalid")})
    if not recipients:
        return False
    if not is_mail_configured():
        if not _warned_not_configured:
            logger.warning("MAIL_USERNAME/MAIL_PASSWORD chưa cấu hình — bỏ qua gửi email (chỉ cảnh báo 1 lần).")
            _warned_not_configured = True
        return False
    app = current_app._get_current_object()
    for r in recipients:
        socketio.start_background_task(_send_sync, app, subject, [r], body, html, images)
    return True
