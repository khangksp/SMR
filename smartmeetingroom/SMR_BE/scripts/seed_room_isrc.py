"""Tạo (hoặc cập nhật) phòng ISRC — Trung tâm Nghiên cứu Hệ thống Thông minh.

Phòng này có mô hình 3D riêng (`mo_hinh_3d = 'isrc'`, dựng ở
SMR_FE/src/features/room3d/rooms/isrc/). Sơ đồ mặc định là HAI BÀN LỤC GIÁC, mỗi bàn 6 chỗ — đúng
bố trí thật (xem ảnh mô phỏng trong `PhongISRC/`).

Mỗi bàn là một vòng 6 ghế cách đều 60°. Ghế "Chủ trì" nằm ở bàn TRÁI, phía cuối phòng, cho khớp
góc nhìn "Chỗ chủ trì" của cảnh 3D. Cảnh 3D tự gom ghế thành hai cụm rồi dựng một bàn cho mỗi
cụm, nên đổi số ghế ở đây thì bàn cũng co theo.

An toàn để chạy lại nhiều lần:

    python scripts/seed_room_isrc.py            # giữ sơ đồ đã có
    python scripts/seed_room_isrc.py --reset    # nạp lại sơ đồ mặc định
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from app import create_app
from app.models import db
from app.models.Room import Room
from app.models.enums import TrangThaiPhong

TEN_PHONG = "Phòng ISRC"
GHE_MOI_BAN = 6
# Tâm hai bàn trong khung thiết kế 100×100 (%), theo hình vẽ paint chốt cuối của người dùng.
# LAYOUT_AREA của cảnh 3D phủ phần phòng còn lại: X −7,8 → +2,5 m (rộng 10,3), Z −5,5 → +4,6 m
# (dài 10,1), nên:
#   bàn (8) thẳng hàng trước cụm bàn đen trái (dọc phòng)  → (−5,65 m; −1,35 m) = (20,87%; 41,09%)
#   bàn (9) thẳng hàng trước cụm bàn đen phải (ngang phòng) → (−1,65 m; +2,55 m) = (59,71%; 79,70%)
TAM_BAN = [(20.87, 41.09), (59.71, 79.70)]
# Bán kính vòng ghế ~1,45 m: theo trục X là 14,08% khung, theo trục Z là 14,36%.
BAN_KINH_X = 14.08
BAN_KINH_Y = 14.36
# Bàn (9) xoay 30° để có một ghế nằm đúng trên trục cụm bàn đen phải (như bàn (8) với cụm trái).
XOAY_BAN = [0.0, math.pi / 6]


def _seat_layout():
    seats = []
    for ban, ((tx, ty), xoay) in enumerate(zip(TAM_BAN, XOAY_BAN)):
        for i in range(GHE_MOI_BAN):
            # Bắt đầu từ phía CUỐI phòng (y lớn) rồi đi ngược chiều kim đồng hồ
            angle = math.pi / 2 - (2 * math.pi * i) / GHE_MOI_BAN + xoay
            x = tx + BAN_KINH_X * math.cos(angle)
            y = ty + BAN_KINH_Y * math.sin(angle)
            la_chu_tri = ban == 0 and i == 0
            seats.append(
                {
                    "id": "seat_chu_tri" if la_chu_tri else f"seat_isrc_{ban + 1}_{i}",
                    "label": "Chủ trì" if la_chu_tri else f"{'A' if ban == 0 else 'B'}{i if ban == 0 else i + 1}",
                    "x": round(x, 2),
                    "y": round(y, 2),
                }
            )

    return {
        # Khung 2D chỉ có hình tròn/chữ nhật/chữ U. Hai bàn lục giác không vẽ được bằng một hình,
        # nên để "circle" cho sơ đồ 2D dễ nhìn; cảnh 3D tự dựng đúng HAI bàn từ vòng ghế.
        "tableShape": "circle",
        # Khung 2D chỉ vẽ được MỘT bàn — vẽ quanh bàn (8) là bàn hay dùng; cảnh 3D dựng đủ cả hai.
        "tableX": 12,
        "tableY": 32,
        "tableWidth": 18,
        "tableHeight": 19,
        "seats": seats,
        "fixtures": [
            {"id": "fx_server", "type": "screen", "label": "Phòng server", "x": 42, "y": 0, "width": 58, "height": 59},
            {"id": "fx_tv_tren", "type": "screen", "label": "TV dashboard", "x": 10, "y": 0, "width": 22, "height": 3},
            {"id": "fx_tv_phai", "type": "screen", "label": "TV dashboard", "x": 97, "y": 66, "width": 3, "height": 26},
            {"id": "fx_cua", "type": "door", "label": "Cửa ra vào", "x": 0, "y": 78, "width": 21, "height": 22},
        ],
    }


def main():
    app = create_app()
    with app.app_context():
        room = Room.query.filter_by(ten_phong=TEN_PHONG).first()
        tao_moi = room is None

        if tao_moi:
            room = Room(
                ten_phong=TEN_PHONG,
                suc_chua=GHE_MOI_BAN * len(TAM_BAN),
                vi_tri="Trung tâm Nghiên cứu Hệ thống Thông minh",
                trang_thai=TrangThaiPhong.SAN_SANG,
                ghi_chu="Phòng lab của Trung tâm — hai bàn họp lục giác 6 chỗ, có camera giám sát.",
            )
            db.session.add(room)

        room.mo_hinh_3d = "isrc"
        # Sơ đồ chỉ nạp lại khi chưa có, để không đè lên bố trí người dùng đã tự chỉnh.
        # `--reset` = nạp lại sơ đồ mặc định (dùng khi đổi mặt bằng phòng).
        if tao_moi or not room.seat_layout or "--reset" in sys.argv:
            room.seat_layout = _seat_layout()
            print("✓ Đã nạp sơ đồ hai bàn lục giác, 12 chỗ.")
        else:
            print("• Phòng đã có sơ đồ riêng, giữ nguyên.")

        db.session.commit()
        print(f"{'✓ Đã tạo' if tao_moi else '• Đã cập nhật'} {TEN_PHONG} (id={room.id}).")
        if not room.camera_url:
            print("• Chưa cấu hình camera_url — điền vào khi có thông tin API camera.")

    print("Xong.")


if __name__ == "__main__":
    main()
