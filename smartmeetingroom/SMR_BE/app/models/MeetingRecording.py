from datetime import datetime, timezone

from . import db
from ..helpers.DateTimeHelper import to_iso_utc


class MeetingRecording(db.Model):
    __tablename__ = "meeting_recording"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    meeting_id = db.Column(db.Integer, db.ForeignKey("meeting.id", ondelete="CASCADE"), nullable=False)
    file_path = db.Column(db.String(500), nullable=False)
    thoi_luong_giay = db.Column(db.Integer, nullable=True)
    uploaded_by = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    # Lượt phát biểu mà đoạn ghi âm này thuộc về (nếu có). App tự ghi khi Chủ trì cho phát biểu và
    # gửi kèm id lượt đó, nhờ vậy biên bản biết câu nào của lượt nào thay vì một khối văn bản chung.
    # DUY NHẤT: mỗi lượt một bản ghi (cùng người mở app + web thì cả hai cùng tự ghi) — DB đã có sẵn
    # thì chạy scripts/migrate_unique_turn_recording.py.
    speaking_request_id = db.Column(
        db.Integer,
        db.ForeignKey("speaking_request.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
        unique=True,
    )
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    # Kết quả AI Meeting (STT): bản ghi được gửi như 1 "lượt nói" của người ghi (uploaded_by) —
    # xem services/aiMeeting.py. transcript = văn bản STT trả về; stt_record_id = id bên STT.
    stt_status = db.Column(db.String(20), nullable=True)
    transcript = db.Column(db.Text, nullable=True)
    stt_error = db.Column(db.Text, nullable=True)
    stt_record_id = db.Column(db.Integer, nullable=True)
    stt_updated_at = db.Column(db.DateTime, nullable=True)

    uploader = db.relationship("User", foreign_keys=[uploaded_by])

    def to_dict(self):
        return {
            "id": self.id,
            "meeting_id": self.meeting_id,
            "file_path": self.file_path,
            "thoi_luong_giay": self.thoi_luong_giay,
            "uploaded_by": self.uploaded_by,
            "speaking_request_id": self.speaking_request_id,
            "uploader": (
                {"id": self.uploader.id, "ho_va_ten": self.uploader.ho_va_ten} if self.uploader else None
            ),
            "created_at": to_iso_utc(self.created_at),
            "stt_status": self.stt_status,
            "transcript": self.transcript,
            "stt_error": self.stt_error,
            "stt_record_id": self.stt_record_id,
            "stt_updated_at": to_iso_utc(self.stt_updated_at),
        }
