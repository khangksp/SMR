"""Thêm cột cho tích hợp AI Meeting/BCTM vào DB đã tồn tại:
- meeting.ai_meeting_id (mã sự kiện bên AI Meeting/CBGV, NULL = dùng SMR-<id>)
- meeting_recording.stt_status / transcript / stt_error / stt_record_id / stt_updated_at

An toàn để chạy lại nhiều lần (tự kiểm tra cột đã tồn tại chưa trước khi ALTER):

    python scripts/migrate_ai_meeting.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from sqlalchemy import text

from app import create_app
from app.models import db

COLUMNS = {
    "meeting": [("ai_meeting_id", "VARCHAR(100) NULL")],
    "meeting_recording": [
        ("stt_status", "VARCHAR(20) NULL"),
        ("transcript", "TEXT NULL"),
        ("stt_error", "TEXT NULL"),
        ("stt_record_id", "INT NULL"),
        ("stt_updated_at", "DATETIME NULL"),
    ],
}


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
    added = 0
    with app.app_context():
        with db.engine.begin() as conn:
            for table, cols in COLUMNS.items():
                existing = _existing_columns(conn, table)
                for name, ddl in cols:
                    if name in existing:
                        continue
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}"))
                    print(f"Đã thêm cột: {table}.{name}")
                    added += 1
    if not added:
        print("Đã có đủ cột, không cần thay đổi.")


if __name__ == "__main__":
    main()
