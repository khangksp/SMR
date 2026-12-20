"""Thêm phòng họp "Phòng họp A1": bàn chữ nhật, MÀN HÌNH ở đầu phòng (cạnh trên), 9 ghế mỗi bên
bàn (A1–A9 trái, B1–B9 phải), ghế CHỦ TRÌ ở cuối bàn (đối diện màn hình), CỬA ra vào góc dưới-phải.
Tổng 19 ghế.

An toàn để chạy lại nhiều lần (không tạo trùng nếu ten_phong đã tồn tại):

    python scripts/seed_room_a1.py

Ghi đè sơ đồ của phòng A1 đã có (khi đổi thiết kế) — KHÔNG đụng tới sơ đồ riêng của các cuộc họp
đã copy trước đó:

    python scripts/seed_room_a1.py --update

Ghi đè luôn sơ đồ của mọi cuộc họp đang gắn phòng A1 (giữ nguyên các ghế đã gán vì nhãn ghế không
đổi) — dùng ở môi trường dev/test:

    python scripts/seed_room_a1.py --update --sync-meetings
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from app import create_app
from app.models import db
from app.models.Meeting import Meeting
from app.models.Room import Room
from app.models.SeatingChart.seating_chart import SeatingChart
from app.models.enums import TrangThaiPhong

TEN_PHONG = "Phòng họp A1"

# Toạ độ % trong khung thiết kế (0,0 góc trên-trái) — cùng quy ước với SMR_FE SeatingChartVisual.
# Mọi giá trị là bội của 2.5 để khớp lưới bám (GRID_STEP) của trình thiết kế bên web.
TABLE = {"x": 32.5, "y": 12.5, "width": 35, "height": 67.5}
SO_GHE_MOI_BEN = 9
SEAT_STEP = 7.5  # khoảng cách dọc giữa 2 ghế (%)
FIXTURES = [
    # Màn hình chiếu: thanh ngang sát cạnh trên, chính giữa
    {"id": "fx_screen", "type": "screen", "x": 30, "y": 2.5, "width": 40, "height": 5},
    # Cửa ra vào: góc dưới-phải phòng
    {"id": "fx_door", "type": "door", "x": 85, "y": 90, "width": 10, "height": 7.5},
]


def _build_seat_layout():
    # Chủ trì ngồi cuối bàn, đối diện màn hình
    seats = [{"id": "seat_chu_tri", "label": "Chủ trì", "x": 50, "y": 90}]

    top = 17.5
    step = SEAT_STEP
    left_x = 22.5
    right_x = 77.5

    for i in range(SO_GHE_MOI_BEN):
        y = round(top + step * i, 2)
        seats.append({"id": f"seat_a{i + 1}", "label": f"A{i + 1}", "x": left_x, "y": y})
    for i in range(SO_GHE_MOI_BEN):
        y = round(top + step * i, 2)
        seats.append({"id": f"seat_b{i + 1}", "label": f"B{i + 1}", "x": right_x, "y": y})

    return {
        "tableShape": "rectangle",
        "tableX": TABLE["x"],
        "tableY": TABLE["y"],
        "tableWidth": TABLE["width"],
        "tableHeight": TABLE["height"],
        "seats": seats,
        "fixtures": FIXTURES,
    }


def main():
    update = "--update" in sys.argv
    sync_meetings = "--sync-meetings" in sys.argv

    app = create_app()
    with app.app_context():
        existing = Room.query.filter_by(ten_phong=TEN_PHONG).first()
        if existing and not update:
            print(f"Phòng '{TEN_PHONG}' đã tồn tại (id={existing.id}), không tạo trùng. Dùng --update để ghi đè sơ đồ.")
            return

        if existing:
            seat_layout = _build_seat_layout()
            existing.seat_layout = seat_layout
            existing.suc_chua = 1 + SO_GHE_MOI_BEN * 2
            synced = 0
            if sync_meetings:
                meeting_ids = [m.id for m in Meeting.query.filter_by(room_id=existing.id).all()]
                for chart in SeatingChart.query.filter(SeatingChart.meeting_id.in_(meeting_ids)).all():
                    chart.layout = seat_layout
                    synced += 1
            db.session.commit()
            print(f"Đã cập nhật sơ đồ phòng '{TEN_PHONG}' (id={existing.id}); đồng bộ {synced} cuộc họp.")
            return

        seat_layout = _build_seat_layout()
        room = Room(
            ten_phong=TEN_PHONG,
            suc_chua=1 + SO_GHE_MOI_BEN * 2,
            vi_tri="Chưa xác định",
            trang_thai=TrangThaiPhong.SAN_SANG,
            seat_layout=seat_layout,
            mo_hinh_3d="a1",
        )
        db.session.add(room)
        db.session.commit()
        print(f"Đã tạo phòng '{TEN_PHONG}' (id={room.id}, sức chứa={room.suc_chua}).")


if __name__ == "__main__":
    main()
