"""XOÁ SẠCH toàn bộ dữ liệu rồi tạo lại schema mới nhất + nạp danh mục đơn vị mặc định
(scripts/seed_don_vi.py). CHỈ dùng cho môi trường dev — xoá vĩnh viễn mọi bảng/dữ liệu hiện có
trên DB đang cấu hình ở Config.SQLALCHEMY_DATABASE_URI, không có cách hoàn tác.

    python scripts/reset_db.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from app import create_app
from app.models import db

from seed_don_vi import DEFAULT_DON_VI
from app.models.DonVi import DonVi


def main():
    app = create_app()
    with app.app_context():
        db_uri = app.config["SQLALCHEMY_DATABASE_URI"]
        db.drop_all()
        db.create_all()
        for ten in DEFAULT_DON_VI:
            db.session.add(DonVi(ten_don_vi=ten))
        db.session.commit()
        print(f"Đã xoá sạch và tạo lại toàn bộ bảng trên: {db_uri}")
        print(f"Đã nạp danh mục đơn vị mặc định: {', '.join(DEFAULT_DON_VI)}.")


if __name__ == "__main__":
    main()
