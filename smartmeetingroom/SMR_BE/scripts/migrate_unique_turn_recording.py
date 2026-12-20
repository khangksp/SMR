"""Mỗi lượt phát biểu chỉ có MỘT bản ghi: ràng buộc duy nhất cho meeting_recording.speaking_request_id.

Một người mở cùng lúc app + web (hoặc web trên 2 máy) thì máy nào cũng tự ghi lượt phát biểu đó
và tải lên gần như cùng một lúc — kiểm tra "đã có chưa" trong code không chặn được vì cả hai cùng
thấy "chưa có". Ràng buộc ở DB thì bản tới sau bị từ chối, service trả lại bản đã có.

Trước khi thêm ràng buộc, script xoá các bản ghi trùng lượt đã lỡ tạo (giữ bản có id nhỏ nhất).
Cột cho phép NULL (ghi âm tự do không gắn lượt) — MySQL không tính NULL là trùng.

An toàn để chạy lại nhiều lần:

    python scripts/migrate_unique_turn_recording.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from sqlalchemy import text

from app import create_app
from app.models import db

INDEX = "uq_meeting_recording_turn"


def main():
    app = create_app()
    with app.app_context():
        dupes = db.session.execute(
            text(
                """
                SELECT r.id FROM meeting_recording r
                JOIN (
                    SELECT speaking_request_id, MIN(id) AS keep_id
                    FROM meeting_recording
                    WHERE speaking_request_id IS NOT NULL
                    GROUP BY speaking_request_id
                    HAVING COUNT(*) > 1
                ) d ON d.speaking_request_id = r.speaking_request_id AND r.id <> d.keep_id
                """
            )
        ).scalars().all()
        if dupes:
            db.session.execute(
                text("DELETE FROM meeting_recording WHERE id IN :ids").bindparams(
                    db.bindparam("ids", expanding=True)
                ),
                {"ids": list(dupes)},
            )
            db.session.commit()
        print(f"✓ Xoá {len(dupes)} bản ghi trùng lượt phát biểu")

        exists = db.session.execute(
            text(
                "SELECT COUNT(*) FROM information_schema.statistics "
                "WHERE table_schema = DATABASE() AND table_name = 'meeting_recording' AND index_name = :n"
            ),
            {"n": INDEX},
        ).scalar()
        if exists:
            print(f"✓ Ràng buộc {INDEX} đã có")
        else:
            db.session.execute(text(f"ALTER TABLE meeting_recording ADD UNIQUE INDEX {INDEX} (speaking_request_id)"))
            db.session.commit()
            print(f"✓ Thêm ràng buộc duy nhất {INDEX}")
    print("Xong.")


if __name__ == "__main__":
    main()
