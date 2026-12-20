#!/bin/sh
set -e

# Đợi MySQL nhận kết nối (compose đã có healthcheck, đây là lớp phòng hờ khi chạy ngoài compose)
python - <<'PY'
import os, socket, time

host, port = os.environ.get("DB_HOST", "localhost"), int(os.environ.get("DB_PORT", "3306"))
for _ in range(60):
    try:
        socket.create_connection((host, port), 2).close()
        break
    except OSError:
        time.sleep(2)
else:
    raise SystemExit(f"Không kết nối được MySQL {host}:{port}")
PY

# Chỉ tạo bảng còn thiếu, chạy lại nhiều lần vẫn an toàn (xem scripts/init_db.py)
python scripts/init_db.py

# DB chưa có phòng nào (dựng mới, không kèm dump dữ liệu thật trong db/init) → nạp dữ liệu mặc định:
# danh sách đơn vị + phòng A1 + phòng ISRC (mô hình 3D, sơ đồ ghế). Có dump rồi thì bỏ qua.
if python - <<'PY'
from app import create_app
from app.models import Room
with create_app().app_context():
    raise SystemExit(0 if Room.query.count() == 0 else 1)
PY
then
    echo "DB trống — nạp dữ liệu mặc định (đơn vị, phòng A1, phòng ISRC)"
    python scripts/seed_don_vi.py
    python scripts/seed_room_a1.py
    python scripts/seed_room_isrc.py
fi

exec "$@"
