"""Thêm user.is_admin — người quản trị gán trên trang Quản trị của web.

An toàn để chạy lại nhiều lần:

    python scripts/migrate_user_admin.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from sqlalchemy import inspect, text

from app import create_app
from app.models import db


def main():
    app = create_app()
    with app.app_context():
        cols = {c["name"] for c in inspect(db.engine).get_columns("user")}
        if "is_admin" in cols:
            print("✓ Cột user.is_admin đã có")
        else:
            db.session.execute(text("ALTER TABLE user ADD COLUMN is_admin BOOLEAN NOT NULL DEFAULT 0"))
            db.session.commit()
            print("✓ Thêm cột user.is_admin")
    print("Xong.")


if __name__ == "__main__":
    main()
