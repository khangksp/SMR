"""Mỗi ghế trong một cuộc họp chỉ có MỘT người: ràng buộc duy nhất (seating_chart_id, vi_tri).

Hai người chọn cùng một ghế cùng lúc thì bước kiểm tra "ghế còn trống" trong mã không chặn được, vì cả hai
cùng thấy ghế trống. Có ràng buộc ở DB thì người sau bị từ chối.

Đang có ghế trùng thì script chỉ in ra rồi dừng, không tự xoá chỗ của ai. Chạy lại nhiều lần không sao:

    python scripts/migrate_unique_seat.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from sqlalchemy import text

from app import create_app
from app.models import db

INDEX = "uq_seating_assignment_chart_seat"


def main():
    with create_app().app_context():
        exists = db.session.execute(
            text(
                "SELECT COUNT(*) FROM information_schema.statistics "
                "WHERE table_schema = DATABASE() AND table_name = 'seating_assignment' AND index_name = :n"
            ),
            {"n": INDEX},
        ).scalar()
        if exists:
            print(f"✓ Ràng buộc {INDEX} đã có")
            return
        dupes = db.session.execute(
            text(
                "SELECT seating_chart_id, vi_tri, COUNT(*) FROM seating_assignment "
                "GROUP BY seating_chart_id, vi_tri HAVING COUNT(*) > 1"
            )
        ).all()
        if dupes:
            for chart_id, seat, n in dupes:
                print(f"✗ Sơ đồ {chart_id}: ghế {seat} đang có {n} người")
            sys.exit("Còn ghế trùng, hãy bỏ bớt rồi chạy lại.")
        db.session.execute(text(f"ALTER TABLE seating_assignment ADD UNIQUE INDEX {INDEX} (seating_chart_id, vi_tri)"))
        db.session.commit()
        print(f"✓ Thêm ràng buộc duy nhất {INDEX}")


if __name__ == "__main__":
    main()
