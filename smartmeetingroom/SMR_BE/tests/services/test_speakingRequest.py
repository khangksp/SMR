from app.models.enums import TrangThaiPhatBieu
from tests.helpers import create_user, mark_in_progress
from app.services.meeting import create_meeting
from app.services.speakingRequest import cancel, decide, mark_spoken, register


def _register(email):
    return create_user(email)


def test_speaking_request_full_flow(app):
    secretary = _register("thuky_pb@example.com")
    chair = _register("chutri_pb@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp phát biểu",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    mark_in_progress(meeting)

    request_ = register(meeting.id, secretary.id)
    assert request_.trang_thai == TrangThaiPhatBieu.DANG_CHO
    assert request_.thu_tu == 1

    try:
        register(meeting.id, secretary.id)
        assert False, "Không được đăng ký 2 lần khi đang chờ"
    except ValueError:
        pass

    request_ = decide(meeting.id, request_.id, chair.id, approved=True)
    assert request_.trang_thai == TrangThaiPhatBieu.DA_CHAP_NHAN

    request_ = mark_spoken(meeting.id, request_.id, chair.id)
    assert request_.trang_thai == TrangThaiPhatBieu.DA_PHAT_BIEU


def test_speaking_request_cancel_only_by_owner(app):
    secretary = _register("thuky_pb2@example.com")
    chair = _register("chutri_pb2@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp phát biểu 2",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    mark_in_progress(meeting)

    request_ = register(meeting.id, secretary.id)

    try:
        cancel(meeting.id, request_.id, chair.id)
        assert False, "Chỉ chủ yêu cầu mới được huỷ"
    except ValueError:
        pass

    request_ = cancel(meeting.id, request_.id, secretary.id)
    assert request_.trang_thai == TrangThaiPhatBieu.DA_HUY


def _meeting_with_two(app):
    """Cuộc họp đang diễn ra, có Thư ký/Chủ trì và 1 thành viên."""
    from tests.helpers import create_user, mark_in_progress
    from app.models.enums import VaiTro
    from app.services.meeting import create_meeting
    from app.services.meetingParticipant import add_participant

    chair = create_user("chair_turn@example.com", "Chu Tri")
    member = create_user("member_turn@example.com", "Thanh Vien")
    meeting = create_meeting(
        {
            "tieu_de": "Họp ghi âm theo lượt",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        chair.id,
    )
    add_participant(meeting.id, {"user_id": member.id, "role": VaiTro.THANH_VIEN}, chair.id)
    mark_in_progress(meeting)
    return chair, member, meeting


def test_recording_can_be_tied_to_own_speaking_turn(app):
    """Bản ghi gắn được vào đúng lượt phát biểu của chính mình."""
    import io

    from werkzeug.datastructures import FileStorage

    from app.services.meetingRecording import list_recordings_of_request, upload_recording
    from app.services.speakingRequest import decide, register

    chair, member, meeting = _meeting_with_two(app)
    req = register(meeting.id, member.id)
    decide(meeting.id, req.id, chair.id, approved=True)

    rec = upload_recording(
        meeting.id,
        {"thoi_luong_giay": "12", "speaking_request_id": str(req.id)},
        FileStorage(stream=io.BytesIO(b"audio"), filename="turn.m4a"),
        member.id,
    )
    assert rec.speaking_request_id == req.id
    assert rec.uploaded_by == member.id  # tên người nói lấy từ đây khi gửi STT

    items = list_recordings_of_request(meeting.id, req.id, chair.id)
    assert [r.id for r in items] == [rec.id]


def test_cannot_tie_recording_to_someone_elses_turn(app):
    """Không được nhét bản ghi vào lượt phát biểu của người khác — nếu không, biên bản AI sẽ ghi
    nhầm tên người nói."""
    import io

    from werkzeug.datastructures import FileStorage

    from app.services.meetingRecording import upload_recording
    from app.services.speakingRequest import decide, register

    chair, member, meeting = _meeting_with_two(app)
    req = register(meeting.id, member.id)
    decide(meeting.id, req.id, chair.id, approved=True)

    try:
        upload_recording(
            meeting.id,
            {"speaking_request_id": str(req.id)},
            FileStorage(stream=io.BytesIO(b"audio"), filename="turn.m4a"),
            chair.id,  # chủ trì cố gắn vào lượt của thành viên
        )
        assert False, "Không được gắn bản ghi vào lượt của người khác"
    except ValueError:
        pass


def test_recording_without_turn_still_works(app):
    """Ghi âm tự do (không gắn lượt) vẫn hoạt động như cũ."""
    import io

    from werkzeug.datastructures import FileStorage

    from app.services.meetingRecording import upload_recording

    chair, _member, meeting = _meeting_with_two(app)
    rec = upload_recording(
        meeting.id, {}, FileStorage(stream=io.BytesIO(b"audio"), filename="free.m4a"), chair.id
    )
    assert rec.speaking_request_id is None


def test_same_turn_uploaded_twice_keeps_one_recording(app):
    """Cùng một người mở app + web (hoặc 2 trình duyệt) thì lượt phát biểu bị tải lên 2 lần — chỉ
    giữ bản đầu, bản sau trả lại đúng bản đầu, không tạo dòng mới."""
    import io

    from werkzeug.datastructures import FileStorage

    from app.models.MeetingRecording import MeetingRecording
    from app.services.meetingRecording import upload_recording
    from app.services.speakingRequest import decide, register

    chair, member, meeting = _meeting_with_two(app)
    req = register(meeting.id, member.id)
    decide(meeting.id, req.id, chair.id, approved=True)

    def up(name):
        return upload_recording(
            meeting.id,
            {"thoi_luong_giay": "8", "speaking_request_id": str(req.id)},
            FileStorage(stream=io.BytesIO(b"audio"), filename=name),
            member.id,
        )

    first = up("phat-bieu.webm")
    second = up("phat-bieu.m4a")
    assert second.id == first.id
    assert getattr(second, "reused_existing", False)
    assert MeetingRecording.query.filter_by(speaking_request_id=req.id).count() == 1


def test_approved_speakers_take_turns_in_approval_order(app):
    """Duyệt nhiều người: người duyệt TRƯỚC nói trước (kể cả khi đăng ký sau), người duyệt sau chờ và
    biết đang chờ ai; người đang nói xong thì người kế tiếp lên lượt."""
    from app.services.speakingRequest import queue_dicts

    secretary = _register("tk_turn@example.com")
    chair = _register("ct_turn@example.com")
    a = create_user("a_turn@example.com", "Người A")
    b = create_user("b_turn@example.com", "Người B")
    meeting = create_meeting(
        {
            "tieu_de": "Họp nhiều người phát biểu",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
            "thanh_vien_user_ids": [a.id, b.id],
        },
        secretary.id,
    )
    mark_in_progress(meeting)
    ra = register(meeting.id, a.id)  # A đăng ký trước
    rb = register(meeting.id, b.id)

    # Chủ trì duyệt B trước rồi mới duyệt A (cùng một giây)
    decide(meeting.id, rb.id, chair.id, approved=True)
    decide(meeting.id, ra.id, chair.id, approved=True)
    by_user = {d["user_id"]: d for d in queue_dicts(meeting.id)}
    assert by_user[b.id]["luot"] == 1 and by_user[b.id]["dang_phat_bieu"] is True
    assert by_user[a.id]["luot"] == 2 and by_user[a.id]["dang_phat_bieu"] is False
    assert by_user[a.id]["cho_nguoi"] == "Người B"

    # B nói xong → A lên lượt
    mark_spoken(meeting.id, rb.id, chair.id)
    by_user = {d["user_id"]: d for d in queue_dicts(meeting.id)}
    assert by_user[b.id]["luot"] is None
    assert by_user[a.id]["luot"] == 1 and by_user[a.id]["dang_phat_bieu"] is True
    assert by_user[a.id]["cho_nguoi"] is None
