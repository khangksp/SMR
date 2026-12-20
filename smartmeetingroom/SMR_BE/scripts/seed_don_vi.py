"""Nạp danh mục đơn vị mặc định (bảng don_vi — xem app/models/DonVi.py).

An toàn để chạy lại nhiều lần (chỉ thêm những tên chưa có, không tạo trùng):

    python scripts/seed_don_vi.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from app import create_app
from app.models import db
from app.models.DonVi import DonVi

DEFAULT_DON_VI = ["Phòng Tổng hợp", "Viện AIDTI", "Ban giám hiệu"]


def main():
    app = create_app()
    with app.app_context():
        existing = {ten for (ten,) in db.session.query(DonVi.ten_don_vi).all()}
        added = [ten for ten in DEFAULT_DON_VI if ten not in existing]

        for ten in added:
            db.session.add(DonVi(ten_don_vi=ten))
        db.session.commit()

        if added:
            print(f"Đã thêm đơn vị: {', '.join(added)}.")
        else:
            print("Danh mục đơn vị đã có đủ, không cần thêm.")


if __name__ == "__main__":
    main()
