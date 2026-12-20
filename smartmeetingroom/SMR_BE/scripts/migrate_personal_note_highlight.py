"""Thêm cột width/height vào bảng personal_note (tô vàng 1 vùng chữ nhật trên trang rồi ghi chú,
thay vì chỉ ghim 1 điểm — xem PersonalNote.py) cho DB đã tồn tại từ trước.

An toàn để chạy lại nhiều lần (tự kiểm tra cột đã tồn tại chưa trước khi ALTER):

    python scripts/migrate_personal_note_highlight.py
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
    "width": "ALTER TABLE personal_note ADD COLUMN width FLOAT NULL",
    "height": "ALTER TABLE personal_note ADD COLUMN height FLOAT NULL",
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
