"""Bảng document_review_log — "Trao đổi khi duyệt" tài liệu (ai gửi / trả về / duyệt, lời nhắn).

An toàn để chạy lại nhiều lần:

    python scripts/migrate_document_review_log.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from app import create_app
from app.models import db
from app.models.Document.document_review_log import DocumentReviewLog


def main():
    app = create_app()
    with app.app_context():
        DocumentReviewLog.__table__.create(bind=db.engine, checkfirst=True)
        print("✓ Bảng document_review_log sẵn sàng")
    print("Xong.")


if __name__ == "__main__":
    main()
