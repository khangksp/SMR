from datetime import datetime, timezone

from .. import db
from ..enums import TrangThaiPhienBieuQuyet
from ...helpers.DateTimeHelper import to_iso_utc


class VotingSession(db.Model):
    __tablename__ = "voting_session"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    meeting_id = db.Column(db.Integer, db.ForeignKey("meeting.id", ondelete="CASCADE"), nullable=False)
    tieu_de = db.Column(db.String(500), nullable=False)
    cac_lua_chon = db.Column(db.JSON, nullable=False)
    trang_thai = db.Column(db.String(30), nullable=False, default=TrangThaiPhienBieuQuyet.DANG_DIEN_RA)
    thoi_luong_giay = db.Column(db.Integer, nullable=False, default=60)
    started_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    ended_at = db.Column(db.DateTime, nullable=True)
    created_by = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="SET NULL"), nullable=True)

    votes = db.relationship("Vote", back_populates="voting_session", cascade="all, delete-orphan")

    def to_dict(self, include_votes=False):
        data = {
            "id": self.id,
            "meeting_id": self.meeting_id,
            "tieu_de": self.tieu_de,
            "cac_lua_chon": self.cac_lua_chon,
            "trang_thai": self.trang_thai,
            "thoi_luong_giay": self.thoi_luong_giay,
            "started_at": to_iso_utc(self.started_at),
            "ended_at": to_iso_utc(self.ended_at),
            "created_by": self.created_by,
        }
        if include_votes:
            data["votes"] = [v.to_dict() for v in self.votes]
        return data
