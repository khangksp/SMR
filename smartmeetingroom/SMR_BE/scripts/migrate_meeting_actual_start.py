"""Thêm meeting.bat_dau_thuc_te — lúc bấm "Bắt đầu họp" thật sự, làm mốc tính đến trễ.

An toàn để chạy lại nhiều lần:

    python scripts/migrate_meeting_actual_start.py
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
        if "bat_dau_thuc_te" in cols:
            print("✓ Cột meeting.bat_dau_thuc_te đã có")
        else:
            db.session.execute(text("ALTER TABLE meeting ADD COLUMN bat_dau_thuc_te DATETIME NULL"))
            db.session.commit()
            print("✓ Thêm cột meeting.bat_dau_thuc_te")
    print("Xong.")


if __name__ == "__main__":
    main()
