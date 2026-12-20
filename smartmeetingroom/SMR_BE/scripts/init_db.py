"""Tạo toàn bộ bảng trong database theo cấu hình hiện tại (Config.SQLALCHEMY_DATABASE_URI).

Chạy 1 lần khi setup môi trường mới (DB đã tồn tại nhưng chưa có bảng nào), sau khi đã cấu hình
xong `.env`:

    python scripts/init_db.py

Script chỉ tạo bảng còn thiếu (dùng SQLAlchemy `create_all`, tương tự `_db.create_all()` trong
tests/conftest.py) — an toàn để chạy lại nhiều lần, không xoá/động vào bảng đã có sẵn. Không phải
migration tool: nếu sau này cần đổi cấu trúc bảng đã tồn tại (thêm/sửa/xoá cột), cân nhắc thêm
Flask-Migrate thay vì sửa tay.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from app import create_app
from app.models import db


def main():
    app = create_app()
    with app.app_context():
        db.create_all()
        # Không in mật khẩu DB ra log (log Docker ai xem cũng thấy)
        from sqlalchemy.engine import make_url

        print(f"Đã tạo xong toàn bộ bảng trên: {make_url(app.config['SQLALCHEMY_DATABASE_URI']).render_as_string(hide_password=True)}")


if __name__ == "__main__":
    main()
