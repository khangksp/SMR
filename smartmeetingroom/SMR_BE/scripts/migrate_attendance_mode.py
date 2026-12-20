"""Thêm cột meeting_participant.hinh_thuc_tham_du — tham dự TRỰC TIẾP tại phòng hay TRỰC TUYẾN từ
xa (yêu cầu CBHD 17/10/2026: người đi công tác vẫn tham gia được). Người dự cũ mặc định TRUC_TIEP.

An toàn để chạy lại nhiều lần:

    python scripts/migrate_attendance_mode.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from sqlalchemy import text

from app import create_app
from app.models import db


def main():
    app = create_app()
    with app.app_context():
        with db.engine.begin() as conn:
            columns = {
                row[0]
                for row in conn.execute(
                    text(
                        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS "
                        "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'meeting_participant'"
                    )
                )
            }

            if "hinh_thuc_tham_du" in columns:
                print("• meeting_participant.hinh_thuc_tham_du đã có, bỏ qua.")
            else:
                conn.execute(
                    text(
                        "ALTER TABLE meeting_participant "
                        "ADD COLUMN hinh_thuc_tham_du VARCHAR(20) NOT NULL DEFAULT 'TRUC_TIEP'"
                    )
                )
                print("✓ Đã thêm meeting_participant.hinh_thuc_tham_du")

    print("Xong.")


if __name__ == "__main__":
    main()
