"""Công việc giao trong biên bản: mỗi đoạn có gắn người (R/A/C/I) thành một việc khi Chủ trì duyệt biên bản.

R (thực hiện) và A (chịu trách nhiệm) thấy việc trong mục "Công việc" trên điện thoại và đổi được trạng thái;
C (tham vấn) và I (được thông báo) chỉ nhận thông báo. Xem services/meetingTask.py.
"""

from datetime import datetime, timezone

from . import db
from ..helpers.DateTimeHelper import to_iso_utc


class MeetingTask(db.Model):
    __tablename__ = "meeting_task"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    meeting_id = db.Column(db.Integer, db.ForeignKey("meeting.id", ondelete="CASCADE"), nullable=False, index=True)
    block_id = db.Column(db.String(40), nullable=False)  # đoạn biên bản sinh ra việc này
    ten_cong_viec = db.Column(db.String(300), nullable=False)
    noi_dung = db.Column(db.Text, nullable=False)  # nguyên đoạn biên bản
    thoi_han = db.Column(db.Date, nullable=True)
    trang_thai = db.Column(db.String(20), nullable=False, default="CHUA_LAM")
    da_nhac = db.Column(db.JSON, nullable=True)  # mốc nhắc hạn đã gửi: "truoc_han", "qua_han"
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = db.Column(db.DateTime, nullable=True)
    completed_at = db.Column(db.DateTime, nullable=True)

    meeting = db.relationship("Meeting", lazy="joined")
    assignees = db.relationship(
        "MeetingTaskAssignee", backref="task", cascade="all, delete-orphan", lazy="selectin", order_by="MeetingTaskAssignee.id"
    )
    evidence = db.relationship(
        "MeetingTaskEvidence", backref="task", cascade="all, delete-orphan", lazy="selectin", order_by="MeetingTaskEvidence.id"
    )

    def to_dict(self):
        return {
            "id": self.id,
            "meeting_id": self.meeting_id,
            "meeting_tieu_de": self.meeting.tieu_de if self.meeting else None,
            "meeting_bat_dau": to_iso_utc(self.meeting.bat_dau_thuc_te or self.meeting.thoi_gian_bat_dau) if self.meeting else None,
            "block_id": self.block_id,
            "ten_cong_viec": self.ten_cong_viec,
            "noi_dung": self.noi_dung,
            "thoi_han": self.thoi_han.isoformat() if self.thoi_han else None,
            "trang_thai": self.trang_thai,
            "created_at": to_iso_utc(self.created_at),
            "updated_at": to_iso_utc(self.updated_at),
            "completed_at": to_iso_utc(self.completed_at),
            "assignees": [a.to_dict() for a in self.assignees],
            "minh_chung": [e.to_dict() for e in self.evidence],
        }


class MeetingTaskAssignee(db.Model):
    __tablename__ = "meeting_task_assignee"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    task_id = db.Column(db.Integer, db.ForeignKey("meeting_task.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True)
    vai_tro = db.Column(db.String(1), nullable=False)  # R / A / C / I

    user = db.relationship("User", lazy="joined")

    def to_dict(self):
        return {
            "user_id": self.user_id,
            "ho_va_ten": self.user.ho_va_ten if self.user else None,
            "vai_tro": self.vai_tro,
        }


class MeetingTaskEvidence(db.Model):
    """Ảnh minh chứng người thực hiện (R) / chịu trách nhiệm (A) gửi kèm công việc."""

    __tablename__ = "meeting_task_evidence"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    task_id = db.Column(db.Integer, db.ForeignKey("meeting_task.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    file_path = db.Column(db.String(500), nullable=False)  # tương đối với UPLOAD_DIR: <meeting>/tasks/<uuid>_<tên>
    ten_file = db.Column(db.String(255), nullable=False)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))

    user = db.relationship("User", lazy="joined")

    def to_dict(self):
        return {
            "id": self.id,
            "user_id": self.user_id,
            "ho_va_ten": self.user.ho_va_ten if self.user else None,
            "ten_file": self.ten_file,
            "url": f"/tasks/{self.task_id}/evidence/{self.id}/file",
            "created_at": to_iso_utc(self.created_at),
        }
