"""Tạo bảng personal_document (kho tài liệu cá nhân) cho DB đã có từ trước.

An toàn để chạy lại nhiều lần (bảng đã có thì bỏ qua):

    python scripts/migrate_personal_docs.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from sqlalchemy import inspect

from app import create_app
from app.models import db
from app.models.PersonalDocument import PersonalDocument


def main():
    app = create_app()
    with app.app_context():
        if PersonalDocument.__tablename__ in set(inspect(db.engine).get_table_names()):
            print("Bảng personal_document đã có sẵn, không cần làm gì.")
            return
        PersonalDocument.__table__.create(db.engine)
        print("Đã tạo bảng personal_document.")


if __name__ == "__main__":
    main()
