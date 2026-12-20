"""Tạo bảng minutes_comment (ghi chú của Chủ trì trên biên bản) và meeting_task_evidence (ảnh minh
chứng công việc). An toàn để chạy lại nhiều lần:

    python scripts/migrate_minutes_review.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from sqlalchemy import inspect

from app import create_app
from app.models import db
from app.models.MeetingTask import MeetingTaskEvidence
from app.models.MinutesComment import MinutesComment


def main():
    app = create_app()
    with app.app_context():
        existing = set(inspect(db.engine).get_table_names())
        for model in (MinutesComment, MeetingTaskEvidence):
            name = model.__tablename__
            if name in existing:
                print(f"✓ Bảng {name} đã có")
            else:
                model.__table__.create(bind=db.engine, checkfirst=True)
                print(f"✓ Tạo bảng {name}")
    print("Xong.")


if __name__ == "__main__":
    main()
