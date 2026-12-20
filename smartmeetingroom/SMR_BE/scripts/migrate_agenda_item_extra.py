"""Thêm cột agenda_item.nguoi_trinh_bay_user_id (người trình bày) và agenda_item.file_path (file
đính kèm) cho DB đã tồn tại từ trước.

An toàn để chạy lại nhiều lần (tự kiểm tra cột đã tồn tại chưa trước khi ALTER):

    python scripts/migrate_agenda_item_extra.py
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
            columns = _existing_columns(conn, "agenda_item")
            if "nguoi_trinh_bay_user_id" not in columns:
                conn.execute(
                    text("ALTER TABLE agenda_item ADD COLUMN nguoi_trinh_bay_user_id INT NULL")
                )
                conn.execute(
                    text(
                        "ALTER TABLE agenda_item ADD CONSTRAINT fk_agenda_item_presenter "
                        "FOREIGN KEY (nguoi_trinh_bay_user_id) REFERENCES user(id) ON DELETE SET NULL"
                    )
                )
                added.append("agenda_item.nguoi_trinh_bay_user_id")

            if "file_path" not in columns:
                conn.execute(text("ALTER TABLE agenda_item ADD COLUMN file_path VARCHAR(500) NULL"))
                added.append("agenda_item.file_path")

        if added:
            print(f"Đã thêm cột: {', '.join(added)}.")
        else:
            print("Đã có đủ cột, không cần thay đổi.")


if __name__ == "__main__":
    main()
