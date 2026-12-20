"""Thêm cột opinion_poll.lua_chon_them (JSON) — các lựa chọn do người được hỏi tự thêm (kiểu bình chọn
Zalo), kèm ai đã thêm. Phiếu cũ để trống. An toàn để chạy lại nhiều lần:

    python scripts/migrate_poll_added_options.py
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
        cols = {c["name"] for c in inspect(db.engine).get_columns("opinion_poll")}
        if "lua_chon_them" in cols:
            print("opinion_poll.lua_chon_them đã có — bỏ qua.")
            return
        with db.engine.begin() as conn:
            conn.execute(text("ALTER TABLE opinion_poll ADD COLUMN lua_chon_them JSON NULL"))
        print("Đã thêm cột opinion_poll.lua_chon_them.")


if __name__ == "__main__":
    main()
