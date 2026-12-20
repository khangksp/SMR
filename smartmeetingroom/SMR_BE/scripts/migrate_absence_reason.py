"""Thêm cột meeting_participant.ly_do_vang_mat — khai báo vắng mặt CÓ LÝ DO.

Trước đây từ chối lời mời chỉ đổi `invite_status` thành TU_CHOI, Thư ký nhìn vào chỉ thấy con số
mà không biết vì sao vắng. Giờ phải nhập lý do rồi
mới được từ chối, và có màn "Danh sách vắng mặt".

An toàn để chạy lại nhiều lần:

    python scripts/migrate_absence_reason.py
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

            if "ly_do_vang_mat" in columns:
                print("• meeting_participant.ly_do_vang_mat đã có, bỏ qua.")
            else:
                conn.execute(text("ALTER TABLE meeting_participant ADD COLUMN ly_do_vang_mat TEXT NULL"))
                print("✓ Đã thêm meeting_participant.ly_do_vang_mat")

    print("Xong.")


if __name__ == "__main__":
    main()
