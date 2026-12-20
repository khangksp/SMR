"""Thêm seating_assignment.tu_dong — đánh dấu ghế do hệ thống tự xếp khi điểm danh.

An toàn để chạy lại nhiều lần:

    python scripts/migrate_seat_auto_assign.py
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
        cols = {c["name"] for c in inspect(db.engine).get_columns("seating_assignment")}
        if "tu_dong" in cols:
            print("✓ Cột seating_assignment.tu_dong đã có")
        else:
            db.session.execute(text("ALTER TABLE seating_assignment ADD COLUMN tu_dong BOOLEAN NOT NULL DEFAULT 0"))
            db.session.commit()
            print("✓ Thêm cột seating_assignment.tu_dong")
    print("Xong.")


if __name__ == "__main__":
    main()
