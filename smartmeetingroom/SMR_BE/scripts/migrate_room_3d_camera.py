"""Thêm room.mo_hinh_3d và room.camera_url.

- `mo_hinh_3d`: khoá trỏ tới cảnh 3D đã dựng sẵn bên web (SMR_FE/src/features/room3d/rooms/):
  "a1", "isrc"... Để ở DB thay vì đoán theo tên phòng — đổi tên phòng không làm hỏng mô hình.
- `camera_url`: URL lấy hình trực tiếp của camera trong phòng (ảnh JPEG, MJPEG, hoặc HLS .m3u8).

Chạy xong, script tự gán `mo_hinh_3d = 'a1'` cho phòng nào tên có "A1" — phòng đó đã có mô hình 3D
từ 14/10 và trước giờ web luôn dựng A1 cho mọi phòng, giữ nguyên hành vi cũ cho nó.

An toàn để chạy lại nhiều lần:

    python scripts/migrate_room_3d_camera.py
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
                        "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'room'"
                    )
                )
            }

            for name, ddl in (
                ("mo_hinh_3d", "ADD COLUMN mo_hinh_3d VARCHAR(50) NULL"),
                ("camera_url", "ADD COLUMN camera_url VARCHAR(500) NULL"),
            ):
                if name in columns:
                    print(f"• room.{name} đã có, bỏ qua.")
                else:
                    conn.execute(text(f"ALTER TABLE room {ddl}"))
                    print(f"✓ Đã thêm room.{name}")

            updated = conn.execute(
                text(
                    "UPDATE room SET mo_hinh_3d = 'a1' "
                    "WHERE mo_hinh_3d IS NULL AND ten_phong LIKE '%A1%'"
                )
            ).rowcount
            print(f"✓ Gán mô hình 'a1' cho {updated} phòng có tên chứa A1.")

    print("Xong.")


if __name__ == "__main__":
    main()
