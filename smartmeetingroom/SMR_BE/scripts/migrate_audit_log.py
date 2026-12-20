"""Tạo bảng audit_log (nhật ký thao tác — nhật ký xử lý phiên họp + nhật ký hệ thống) và system_setting (cấu hình
sửa được trên khu quản trị, vd mẫu thư mời) cho DB đã có từ trước.

An toàn để chạy lại nhiều lần (bảng đã có thì bỏ qua):

    python scripts/migrate_audit_log.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from sqlalchemy import inspect

from app import create_app
from app.models import db
from app.models.AuditLog import AuditLog
from app.models.SystemSetting import SystemSetting


def main():
    app = create_app()
    with app.app_context():
        existing = set(inspect(db.engine).get_table_names())
        created = []
        for model in (AuditLog, SystemSetting):
            if model.__tablename__ not in existing:
                model.__table__.create(db.engine)
                created.append(model.__tablename__)
        print(f"Đã tạo bảng: {', '.join(created)}." if created else "Các bảng đã có sẵn, không cần làm gì.")


if __name__ == "__main__":
    main()
