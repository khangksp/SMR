"""Thêm cột meeting_recording.speaking_request_id — gắn đoạn ghi âm vào ĐÚNG LƯỢT PHÁT BIỂU.

Trước đây bản ghi chỉ gắn với người tải lên, nên biên bản AI ra một khối văn bản không biết câu nào
thuộc lượt phát biểu nào. Có cột này thì mỗi lượt phát biểu có đoạn ghi âm và đoạn văn bản riêng.

An toàn để chạy lại nhiều lần:

    python scripts/migrate_recording_speaking_turn.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from sqlalchemy import text

from app import create_app
from app.models import db


def main():
    app = create_app()
    with app.app_context():
        with db.engine.begin() as conn:
            columns = {
                row[0]
                for row in conn.execute(
                    text(
                        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS "
                        "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'meeting_recording'"
                    )
                )
            }

            if "speaking_request_id" in columns:
                print("• meeting_recording.speaking_request_id đã có, bỏ qua.")
            else:
                conn.execute(
                    text(
                        "ALTER TABLE meeting_recording "
                        "ADD COLUMN speaking_request_id INT NULL, "
                        "ADD CONSTRAINT fk_recording_speaking_request "
                        "FOREIGN KEY (speaking_request_id) REFERENCES speaking_request(id) "
                        "ON DELETE SET NULL"
                    )
                )
                print("✓ Đã thêm meeting_recording.speaking_request_id")

            indexes = {
                row["Key_name"]
                for row in conn.execute(text("SHOW INDEX FROM meeting_recording")).mappings()
            }
            if "ix_recording_speaking_request" in indexes:
                print("• Index ix_recording_speaking_request đã có, bỏ qua.")
            else:
                conn.execute(
                    text(
                        "CREATE INDEX ix_recording_speaking_request "
                        "ON meeting_recording (speaking_request_id)"
                    )
                )
                print("✓ Đã tạo index ix_recording_speaking_request")

    print("Xong.")


if __name__ == "__main__":
    main()
