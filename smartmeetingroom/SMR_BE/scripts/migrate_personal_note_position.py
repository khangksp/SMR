"""Thêm cột page_number/pos_x/pos_y vào bảng personal_note (ghim ghi chú lên vị trí trên trang
tài liệu, giống note trong Word) cho DB đã tồn tại từ trước.

`scripts/init_db.py` dùng SQLAlchemy `create_all()` nên chỉ tạo bảng còn thiếu, KHÔNG thêm cột mới
vào bảng đã có sẵn — script này bù cho phần đó. An toàn để chạy lại nhiều lần (tự kiểm tra cột đã
tồn tại chưa trước khi ALTER):

    python scripts/migrate_personal_note_position.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from sqlalchemy import text

from app import create_app
from app.models import db

NEW_COLUMNS = {
    "page_number": "ALTER TABLE personal_note ADD COLUMN page_number INT NULL",
    "pos_x": "ALTER TABLE personal_note ADD COLUMN pos_x FLOAT NULL",
    "pos_y": "ALTER TABLE personal_note ADD COLUMN pos_y FLOAT NULL",
}


def main():
    app = create_app()
    with app.app_context():
        with db.engine.begin() as conn:
            existing = {
                row[0]
                for row in conn.execute(
                    text(
                        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS "
                        "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'personal_note'"
                    )
                )
            }

            added = []
            for column, ddl in NEW_COLUMNS.items():
                if column not in existing:
                    conn.execute(text(ddl))
                    added.append(column)

        if added:
            print(f"Đã thêm cột: {', '.join(added)} vào bảng personal_note.")
        else:
            print("Bảng personal_note đã có đủ cột, không cần thay đổi.")


if __name__ == "__main__":
    main()
