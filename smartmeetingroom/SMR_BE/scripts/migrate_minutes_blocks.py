"""Thêm meeting_minutes.blocks và editor_meta — biên bản dạng từng đoạn cho trang Soạn biên bản.

An toàn để chạy lại nhiều lần:

    python scripts/migrate_minutes_blocks.py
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
        cols = {c["name"] for c in inspect(db.engine).get_columns("meeting_minutes")}
        for name in ("blocks", "editor_meta"):
            if name in cols:
                print(f"✓ Cột meeting_minutes.{name} đã có")
            else:
                db.session.execute(text(f"ALTER TABLE meeting_minutes ADD COLUMN {name} JSON NULL"))
                db.session.commit()
                print(f"✓ Thêm cột meeting_minutes.{name}")
    print("Xong.")


if __name__ == "__main__":
    main()
