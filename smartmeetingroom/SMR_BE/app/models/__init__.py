from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()

# Import & re-export toàn bộ model tại đây.
# Mọi model mới BẮT BUỘC phải thêm 1 dòng import ở đây, nếu không SQLAlchemy sẽ không
# nhận diện được bảng đó (migration/relationship có thể lỗi).

from .DonVi import DonVi
from .User import User
from .Meeting import Meeting
from .MeetingDeadlineLog import MeetingDeadlineLog
from .MeetingParticipant import MeetingParticipant
from .AgendaItem import AgendaItem
from .Document.document import Document
from .Document.document_feedback import DocumentFeedback
from .Document.document_version import DocumentVersion
from .Document.document_review_log import DocumentReviewLog
from .SeatingChart.seating_chart import SeatingChart
from .SeatingChart.seating_assignment import SeatingAssignment
from .Notification import Notification
from .PersonalNote import PersonalNote
from .DocumentInk import DocumentInk
from .SpeakingRequest import SpeakingRequest
from .ScreenShareSession import ScreenShareSession
from .MicState import MicState
from .MeetingRecording import MeetingRecording
from .Voting.voting_session import VotingSession
from .Voting.vote import Vote
from .MeetingMinutes import MeetingMinutes
from .MeetingTask import MeetingTask, MeetingTaskAssignee, MeetingTaskEvidence
from .MinutesComment import MinutesComment
from .Opinion import Opinion
from .Room import Room
from .SupportRequest import SupportRequest
from .RevokedToken import RevokedToken
from .DeviceToken import DeviceToken
from .WebPushSubscription import WebPushSubscription
from .OpinionPoll.opinion_poll import OpinionPoll
from .OpinionPoll.opinion_poll_target import OpinionPollTarget
from .OpinionPoll.opinion_poll_vote import OpinionPollVote
from .AuditLog import AuditLog
from .SystemSetting import SystemSetting
from .PersonalDocument import PersonalDocument
from .AccessLog import AccessSession, LoginLog, PageView
