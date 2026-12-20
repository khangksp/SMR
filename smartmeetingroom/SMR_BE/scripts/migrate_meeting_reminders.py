"""Thêm cột meeting.da_nhac (JSON) — ghi các lần nhắc lịch / nhắc hạn duyệt đã gửi qua email, để
bộ nhắc chạy mỗi phút (app/scheduler/reminder_scheduler.py) không gửi trùng.

Cuộc họp đã lên lịch từ trước: đánh dấu sẵn các mốc đã lọt qua để bật tính năng lên không dội cả
loạt thư nhắc cho cuộc họp sắp tới.

An toàn để chạy lại nhiều lần:

    python scripts/migrate_meeting_reminders.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from sqlalchemy import text

from app import create_app
from app.models import db
from app.models.Meeting import Meeting
from app.scheduler.reminder_scheduler import premark_reminders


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
            if "da_nhac" in columns:
                print("• meeting.da_nhac đã có, bỏ qua.")
            else:
                conn.execute(text("ALTER TABLE meeting ADD COLUMN da_nhac JSON NULL"))
                print("✓ Đã thêm meeting.da_nhac")

        n = 0
        for m in Meeting.query.filter(Meeting.trang_thai.in_(["DA_LEN_LICH", "DANG_CHUAN_BI_TAI_LIEU"])).all():
            if m.da_nhac is None:
                premark_reminders(m)
                n += 1
        db.session.commit()
        print(f"✓ Đánh dấu sẵn mốc nhắc cho {n} cuộc họp đang chờ")

    print("Xong.")


if __name__ == "__main__":
    main()
