"""Thêm cột is_guest vào bảng user (đăng nhập ngoài domain @bdu.edu.vn/@student.bdu.edu.vn được
đánh dấu là tài khoản khách — xem app/services/auth.py::login_with_google) cho DB đã tồn tại từ
trước.

An toàn để chạy lại nhiều lần (tự kiểm tra cột đã tồn tại chưa trước khi ALTER):

    python scripts/migrate_user_is_guest.py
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
    "is_guest": "ALTER TABLE user ADD COLUMN is_guest BOOLEAN NOT NULL DEFAULT FALSE",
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
                        "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user'"
                    )
                )
            }

            added = []
            for column, ddl in NEW_COLUMNS.items():
                if column not in existing:
                    conn.execute(text(ddl))
                    added.append(column)

        if added:
            print(f"Đã thêm cột: {', '.join(added)} vào bảng user.")
        else:
            print("Bảng user đã có đủ cột, không cần thay đổi.")


if __name__ == "__main__":
    main()
