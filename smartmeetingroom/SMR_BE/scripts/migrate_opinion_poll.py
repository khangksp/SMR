"""Tạo bảng cho "Lấy ý kiến / biểu quyết NGOÀI cuộc họp" + cột trưởng đơn vị.

- 3 bảng mới: opinion_poll, opinion_poll_target, opinion_poll_vote (xem models/OpinionPoll/).
- don_vi.truong_don_vi_user_id: người NHẬN THAY cho cả đơn vị — trả lời phiếu lấy ý kiến gắn cho
  đơn vị, và (sắp tới) nhận thư mời họp theo đơn vị.

An toàn để chạy lại nhiều lần:

    python scripts/migrate_opinion_poll.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")  # tránh UnicodeEncodeError trên cmd.exe/PowerShell

from sqlalchemy import inspect, text

from app import create_app
from app.models import db
from app.models.OpinionPoll.opinion_poll import OpinionPoll
from app.models.OpinionPoll.opinion_poll_target import OpinionPollTarget
from app.models.OpinionPoll.opinion_poll_vote import OpinionPollVote

NEW_MODELS = (OpinionPoll, OpinionPollTarget, OpinionPollVote)


def main():
    app = create_app()
    with app.app_context():
        # 1) Cột trưởng đơn vị — phải có TRƯỚC khi tạo opinion_poll_target (bảng đó trỏ vào don_vi)
        with db.engine.begin() as conn:
            columns = {
                row[0]
                for row in conn.execute(
                    text(
                        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS "
                        "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'don_vi'"
                    )
                )
            }
            if "truong_don_vi_user_id" in columns:
                print("• don_vi.truong_don_vi_user_id đã có, bỏ qua.")
            else:
                conn.execute(
                    text(
                        "ALTER TABLE don_vi "
                        "ADD COLUMN truong_don_vi_user_id INT NULL, "
                        "ADD CONSTRAINT fk_don_vi_truong "
                        "FOREIGN KEY (truong_don_vi_user_id) REFERENCES user(id) ON DELETE SET NULL"
                    )
                )
                print("✓ Đã thêm don_vi.truong_don_vi_user_id")

        # 2) 3 bảng mới — create_all chỉ tạo bảng còn thiếu, không đụng bảng đã có
        existing = set(inspect(db.engine).get_table_names())
        missing = [m for m in NEW_MODELS if m.__tablename__ not in existing]
        if not missing:
            print("• 3 bảng lấy ý kiến đã có, bỏ qua.")
        else:
            db.metadata.create_all(
                db.engine, tables=[m.__table__ for m in missing], checkfirst=True
            )
            for m in missing:
                print(f"✓ Đã tạo bảng {m.__tablename__}")

    print("Xong.")


if __name__ == "__main__":
    main()
