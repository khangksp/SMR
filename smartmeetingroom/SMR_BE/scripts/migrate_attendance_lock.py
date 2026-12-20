"""Thêm meeting.khoa_diem_danh — Thư ký/Chủ trì khoá điểm danh.

An toàn để chạy lại nhiều lần:

    python scripts/migrate_attendance_lock.py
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
        cols = {c["name"] for c in inspect(db.engine).get_columns("meeting")}
        if "khoa_diem_danh" in cols:
            print("✓ Cột meeting.khoa_diem_danh đã có")
        else:
            db.session.execute(text("ALTER TABLE meeting ADD COLUMN khoa_diem_danh BOOLEAN NOT NULL DEFAULT 0"))
            db.session.commit()
            print("✓ Thêm cột meeting.khoa_diem_danh")
    print("Xong.")


if __name__ == "__main__":
    main()
