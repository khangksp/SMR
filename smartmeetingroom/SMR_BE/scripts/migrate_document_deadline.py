"""Hạn nộp / hạn duyệt tài liệu trước giờ họp (yêu cầu CBHD 17/10/2026):

- meeting.han_nop_tai_lieu, meeting.han_duyet_tai_lieu (DATETIME NULL)
- bảng meeting_deadline_log — lịch sử Chủ trì gia hạn

Cuộc họp CŨ giữ NULL (không giới hạn) để không khoá ngang các cuộc họp đang chuẩn bị dở; chỉ cuộc
họp lập mới mới tự có hạn mặc định (xem services/documentDeadline.py).

An toàn để chạy lại nhiều lần:

    python scripts/migrate_document_deadline.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from sqlalchemy import text

from app import create_app
from app.models import db
from app.models.MeetingDeadlineLog import MeetingDeadlineLog


def main():
    app = create_app()
    with app.app_context():
        with db.engine.begin() as conn:
            columns = {
                row[0]
                for row in conn.execute(
                    text(
                        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS "
                        "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'meeting'"
                    )
                )
            }
            for col in ("han_nop_tai_lieu", "han_duyet_tai_lieu"):
                if col in columns:
                    print(f"• meeting.{col} đã có, bỏ qua.")
                else:
                    conn.execute(text(f"ALTER TABLE meeting ADD COLUMN {col} DATETIME NULL"))
                    print(f"✓ Đã thêm meeting.{col}")

        MeetingDeadlineLog.__table__.create(bind=db.engine, checkfirst=True)
        print("✓ Bảng meeting_deadline_log sẵn sàng")

    print("Xong.")


if __name__ == "__main__":
    main()
