"""Thêm room.camera_calib (JSON) — kết quả căn camera thật khớp với phòng 3D.

An toàn để chạy lại nhiều lần:

    python scripts/migrate_room_camera_calib.py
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
        cols = {c["name"] for c in inspect(db.engine).get_columns("room")}
        if "camera_calib" in cols:
            print("✓ Cột room.camera_calib đã có")
        else:
            db.session.execute(text("ALTER TABLE room ADD COLUMN camera_calib JSON NULL"))
            db.session.commit()
            print("✓ Thêm cột room.camera_calib")
    print("Xong.")


if __name__ == "__main__":
    main()
