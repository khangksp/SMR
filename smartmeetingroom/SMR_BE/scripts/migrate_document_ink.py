"""Tạo bảng document_ink — nét vẽ tay / tô sáng của từng người trên trang tài liệu PDF (app mobile).

An toàn để chạy lại nhiều lần (Docker tự tạo bảng còn thiếu lúc khởi động, không cần chạy tay):

    python scripts/migrate_document_ink.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from sqlalchemy import inspect

from app import create_app
from app.models import db
from app.models.DocumentInk import DocumentInk


def main():
    app = create_app()
    with app.app_context():
        if DocumentInk.__tablename__ in set(inspect(db.engine).get_table_names()):
            print(f"✓ Bảng {DocumentInk.__tablename__} đã có")
        else:
            DocumentInk.__table__.create(bind=db.engine, checkfirst=True)
            print(f"✓ Tạo bảng {DocumentInk.__tablename__}")
    print("Xong.")


if __name__ == "__main__":
    main()
