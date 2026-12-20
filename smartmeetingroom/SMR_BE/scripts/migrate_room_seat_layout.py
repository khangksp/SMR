"""Thêm cột room.seat_layout (sơ đồ chỗ ngồi mặc định của phòng) và meeting.room_id (liên kết cuộc
họp với phòng quản lý) cho DB đã tồn tại từ trước.

An toàn để chạy lại nhiều lần (tự kiểm tra cột đã tồn tại chưa trước khi ALTER):

    python scripts/migrate_room_seat_layout.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from sqlalchemy import text

from app import create_app
from app.models import db


def _existing_columns(conn, table_name):
    return {
        row[0]
        for row in conn.execute(
            text(
                "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS "
                "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table"
            ),
            {"table": table_name},
        )
    }


def main():
    app = create_app()
    with app.app_context():
        added = []
        with db.engine.begin() as conn:
            room_columns = _existing_columns(conn, "room")
            if "seat_layout" not in room_columns:
                conn.execute(text("ALTER TABLE room ADD COLUMN seat_layout JSON NULL"))
                added.append("room.seat_layout")

            meeting_columns = _existing_columns(conn, "meeting")
            if "room_id" not in meeting_columns:
                conn.execute(text("ALTER TABLE meeting ADD COLUMN room_id INT NULL"))
                conn.execute(
                    text(
                        "ALTER TABLE meeting ADD CONSTRAINT fk_meeting_room "
                        "FOREIGN KEY (room_id) REFERENCES room(id) ON DELETE SET NULL"
                    )
                )
                added.append("meeting.room_id")

        if added:
            print(f"Đã thêm cột: {', '.join(added)}.")
        else:
            print("Đã có đủ cột, không cần thay đổi.")


if __name__ == "__main__":
    main()
