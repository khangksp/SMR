"""Thêm cột chuc_danh (chức danh trong cuộc họp) vào bảng meeting_participant cho DB đã có từ trước.

An toàn để chạy lại nhiều lần (cột đã có thì bỏ qua):

    python scripts/migrate_participant_title.py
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
        columns = {c["name"] for c in inspect(db.engine).get_columns("meeting_participant")}
        if "chuc_danh" in columns:
            print("Cột chuc_danh đã có, không cần làm gì.")
            return
        with db.engine.begin() as conn:
            conn.execute(text("ALTER TABLE meeting_participant ADD COLUMN chuc_danh VARCHAR(150) NULL"))
        print("Đã thêm cột chuc_danh vào bảng meeting_participant.")


if __name__ == "__main__":
    main()
