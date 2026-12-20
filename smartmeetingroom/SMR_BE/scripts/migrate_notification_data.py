"""Thêm cột notification.du_lieu (JSON) — chỗ cần mở khi bấm vào thông báo trong chuông (mở đúng việc,
đúng phiếu lấy ý kiến), cùng dữ liệu với push FCM. Rồi ĐIỀN BÙ cho thông báo cũ:

- GIAO_VIEC: tìm việc trong cùng cuộc họp có tên nằm trong ngoặc kép của nội dung thông báo
  (chỉ điền khi khớp đúng MỘT việc).
- LAY_Y_KIEN: tìm phiếu có tiêu đề nằm trong ngoặc kép (chỉ điền khi khớp đúng MỘT phiếu).

Không khớp chắc chắn thì để trống — bấm vào vẫn mở danh sách như trước. An toàn để chạy lại nhiều lần:

    python scripts/migrate_notification_data.py
"""

import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from sqlalchemy import inspect, text

from app import create_app
from app.models import db
from app.models.MeetingTask import MeetingTask
from app.models.Notification import Notification
from app.models.OpinionPoll.opinion_poll import OpinionPoll

QUOTED = re.compile(r'"([^"]+)"')


def _task_type(noi_dung):
    if "đã hoàn thành việc" in noi_dung:
        return "TASK_DONE"
    if "đến hạn vào ngày mai" in noi_dung or "đã quá hạn" in noi_dung:
        return "TASK_DEADLINE"
    if "gia hạn việc" in noi_dung or "điều chỉnh thời hạn việc" in noi_dung:
        return "TASK_DEADLINE_CHANGED"
    return "TASK_ASSIGNED"


def backfill():
    filled = 0
    tasks_by_meeting = {}
    for t in MeetingTask.query.all():
        tasks_by_meeting.setdefault(t.meeting_id, []).append(t)
    polls = OpinionPoll.query.all()

    for n in Notification.query.filter(Notification.loai.in_(("GIAO_VIEC", "LAY_Y_KIEN"))).all():
        if n.du_lieu:  # đã có (thông báo mới) — bỏ qua; NULL hay JSON null đều coi là trống
            continue
        names = QUOTED.findall(n.noi_dung or "")
        if not names:
            continue
        if n.loai == "GIAO_VIEC" and n.meeting_id:
            hits = [t for t in tasks_by_meeting.get(n.meeting_id, []) if t.ten_cong_viec == names[0]]
            if len(hits) == 1:
                n.du_lieu = {"type": _task_type(n.noi_dung), "task_id": hits[0].id, "meeting_id": n.meeting_id}
                filled += 1
        elif n.loai == "LAY_Y_KIEN":
            hits = [p for p in polls if p.tieu_de == names[0]]
            if len(hits) == 1:
                n.du_lieu = {"type": "LAY_Y_KIEN", "poll_id": hits[0].id}
                filled += 1
    db.session.commit()
    return filled


def main():
    app = create_app()
    with app.app_context():
        cols = {c["name"] for c in inspect(db.engine).get_columns("notification")}
        if "du_lieu" in cols:
            print("✓ Cột notification.du_lieu đã có")
        else:
            db.session.execute(text("ALTER TABLE notification ADD COLUMN du_lieu JSON NULL"))
            db.session.commit()
            print("✓ Thêm cột notification.du_lieu")
        print(f"✓ Điền bù cho {backfill()} thông báo cũ")
    print("Xong.")


if __name__ == "__main__":
    main()
