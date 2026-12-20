"""Thêm cột speaking_request.luot_duyet (INT) — số thứ tự Chủ trì DUYỆT phát biểu trong cuộc họp, để người
được duyệt trước nói trước (người duyệt sau chờ tới lượt). Yêu cầu cũ để trống (xếp theo giờ duyệt).
An toàn để chạy lại nhiều lần:

    python scripts/migrate_speaking_turn_order.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

from sqlalchemy import inspect, text

from app import create_app
from app.models import db


def main():
    app = create_app()
    with app.app_context():
        cols = {c["name"] for c in inspect(db.engine).get_columns("speaking_request")}
        if "luot_duyet" in cols:
            print("speaking_request.luot_duyet đã có — bỏ qua.")
            return
        with db.engine.begin() as conn:
            conn.execute(text("ALTER TABLE speaking_request ADD COLUMN luot_duyet INT NULL"))
        print("Đã thêm cột speaking_request.luot_duyet.")


if __name__ == "__main__":
    main()
