from datetime import datetime, timezone

from .. import db


class SeatingChart(db.Model):
    __tablename__ = "seating_chart"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    meeting_id = db.Column(
        db.Integer, db.ForeignKey("meeting.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    layout = db.Column(db.JSON, nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))

    meeting = db.relationship("Meeting", back_populates="seating_chart")
    assignments = db.relationship(
        "SeatingAssignment", back_populates="seating_chart", cascade="all, delete-orphan"
    )

    def to_dict(self):
        return {
            "id": self.id,
            "meeting_id": self.meeting_id,
            "layout": self.layout,
            "assignments": [a.to_dict() for a in self.assignments],
        }
