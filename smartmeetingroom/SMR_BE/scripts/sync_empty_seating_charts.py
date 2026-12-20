"""Vá dữ liệu cũ: với các cuộc họp đã gán phòng (room_id) nhưng sơ đồ chỗ ngồi (SeatingChart.layout)
vẫn đang rỗng — do được tạo trước khi có logic tự đồng bộ (xem services/meeting.py::
_sync_seating_chart_with_room và services/seatingChart.py::get_or_create_chart) — nạp lại
seat_layout từ phòng vào sơ đồ đó. Không đụng tới sơ đồ đã có ghế (Thư ký tự thiết kế).

An toàn để chạy lại nhiều lần:

    python scripts/sync_empty_seating_charts.py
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


def main():
    app = create_app()
    with app.app_context():
        charts = SeatingChart.query.join(Meeting, SeatingChart.meeting_id == Meeting.id).filter(
            Meeting.room_id.isnot(None)
        ).all()

        synced = []
        for chart in charts:
            if chart.layout and chart.layout.get("seats"):
                continue
            meeting = db.session.get(Meeting, chart.meeting_id)
            room = db.session.get(Room, meeting.room_id) if meeting else None
            if room and room.seat_layout:
                chart.layout = room.seat_layout
                synced.append((meeting.id, meeting.tieu_de, room.ten_phong))

        db.session.commit()

        if synced:
            print("Đã đồng bộ sơ đồ chỗ ngồi cho:")
            for meeting_id, tieu_de, ten_phong in synced:
                print(f"  - Cuộc họp #{meeting_id} '{tieu_de}' <- phòng '{ten_phong}'")
        else:
            print("Không có sơ đồ nào cần đồng bộ lại.")


if __name__ == "__main__":
    main()
