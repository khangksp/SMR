from datetime import datetime, timezone

from .. import db
from ...helpers.DateTimeHelper import to_iso_utc


class Vote(db.Model):
    __tablename__ = "vote"
    __table_args__ = (
        db.UniqueConstraint("voting_session_id", "user_id", name="uq_vote_session_user"),
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    voting_session_id = db.Column(
        db.Integer, db.ForeignKey("voting_session.id", ondelete="CASCADE"), nullable=False
    )
    user_id = db.Column(db.Integer, db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False)
    lua_chon = db.Column(db.String(255), nullable=False)
    voted_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))

    voting_session = db.relationship("VotingSession", back_populates="votes")

    def to_dict(self):
        return {
            "id": self.id,
            "voting_session_id": self.voting_session_id,
            "user_id": self.user_id,
            "lua_chon": self.lua_chon,
            "voted_at": to_iso_utc(self.voted_at),
        }
