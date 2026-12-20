from datetime import timedelta

import pytest

from app.models import db
from app.models.Notification import Notification
from app.models.enums import LoaiThongBao, TrangThaiCuocHop, TrangThaiMoiHop
from app.scheduler.reminder_scheduler import run_reminders
from app.services.document import chair_review, submit_for_chair_review, upload_document
from app.services.documentDeadline import extend_deadlines, utc_now
from app.services.meeting import cancel_meeting, create_meeting, update_meeting
from app.services.meetingParticipant import respond_invite
from app.services.notification import send_meeting_invitations
from tests.helpers import create_user


class FakeFile:
    filename = "to_trinh.pdf"

    def save(self, path):
        with open(path, "wb") as f:
            f.write(b"x")


@pytest.fixture()
def outbox(monkeypatch):
    """Bắt mọi thư thay vì gửi: list các (subject, to, text, html, images)."""
    sent = []

    def fake_send(subject, recipients, body, html=None, images=None):
        for r in recipients:
            sent.append({"subject": subject, "to": r, "text": body, "html": html or "", "images": images or []})
        return True

    import app.services.meetingMail as mm
    import app.services.notification as nt

    monkeypatch.setattr(mm, "send_email_async", fake_send)
    monkeypatch.setattr(nt, "send_email_async", fake_send)
    return sent


def _iso(dt):
    return dt.isoformat() + "Z"


def _setup(start_in=timedelta(days=3)):
    secretary = create_user("thuky@example.com", "Thư Ký")
    chair = create_user("chutri@example.com", "Chủ Trì")
    member = create_user("thanhvien@example.com", "Thành Viên")
    consultant = create_user("thamvan@example.com", "Tham Vấn")
    meeting = create_meeting(
        {
            "tieu_de": "Họp giao ban",
            "thoi_gian_bat_dau": _iso(utc_now().replace(microsecond=0) + start_in),
            "chu_tri_user_id": chair.id,
            "thanh_vien_user_ids": [member.id],
            "don_vi_tham_van_user_ids": [consultant.id],
        },
        secretary.id,
    )
    return meeting, secretary, chair, member, consultant


def _to(outbox, subject_part):
    return sorted(m["to"] for m in outbox if subject_part in m["subject"])


def test_invitation_is_html_with_link_and_role(app, outbox):
    meeting, *_ = _setup()
    send_meeting_invitations(meeting.id)
    invites = [m for m in outbox if m["subject"].startswith("Thư mời họp")]
    assert len(invites) == 4  # mỗi người một thư riêng
    mem = next(m for m in invites if m["to"] == "thanhvien@example.com")
    assert "<table" in mem["html"] and f"/meetings/{meeting.id}" in mem["html"]
    assert "Thành viên" in mem["text"] and "Chủ Trì" in mem["text"]


def test_document_steps_mail_the_right_person(app, outbox):
    meeting, secretary, chair, member, consultant = _setup()
    doc = upload_document(meeting.id, {"tieu_de": "Tờ trình"}, FakeFile(), secretary.id)
    submit_for_chair_review(meeting.id, doc.id, secretary.id)
    assert _to(outbox, "chờ bạn duyệt") == ["chutri@example.com"]

    chair_review(meeting.id, doc.id, chair.id, approved=False, comment="Thiếu số liệu")
    returned = [m for m in outbox if "trả về soạn lại" in m["subject"]]
    assert [m["to"] for m in returned] == ["thuky@example.com"]
    assert "Thiếu số liệu" in returned[0]["text"]

    submit_for_chair_review(meeting.id, doc.id, secretary.id)
    chair_review(meeting.id, doc.id, chair.id, approved=True)
    assert _to(outbox, "Mời góp ý") == ["thamvan@example.com"]
    assert Notification.query.filter_by(user_id=consultant.id, loai=LoaiThongBao.TAI_LIEU).count() == 1


def test_reschedule_and_cancel_only_after_invitations(app, outbox):
    meeting, secretary, *_ = _setup()
    start = meeting.thoi_gian_bat_dau

    # Còn chuẩn bị tài liệu: người dự chưa biết gì ⇒ đổi giờ không gửi thư
    update_meeting(meeting.id, {"thoi_gian_bat_dau": _iso(start + timedelta(hours=1))}, secretary.id)
    assert not _to(outbox, "Thay đổi lịch họp")

    meeting.trang_thai = TrangThaiCuocHop.DA_LEN_LICH
    db.session.commit()
    update_meeting(meeting.id, {"thoi_gian_bat_dau": _iso(start + timedelta(hours=2))}, secretary.id)
    changed = [m for m in outbox if "Thay đổi lịch họp" in m["subject"]]
    assert len(changed) == 4 and "Giờ bắt đầu (cũ)" in changed[0]["text"]

    cancel_meeting(meeting.id, secretary.id)
    assert len(_to(outbox, "Huỷ cuộc họp")) == 4


def test_reminders_send_once_per_mark(app, outbox):
    meeting, *_ = _setup(start_in=timedelta(minutes=20))
    meeting.trang_thai = TrangThaiCuocHop.DA_LEN_LICH
    meeting.da_nhac = None
    db.session.commit()

    assert run_reminders() == 1
    assert len(_to(outbox, "Nhắc lịch")) == 4
    assert "20 phút" in outbox[0]["subject"] or "19 phút" in outbox[0]["subject"]
    assert sorted(meeting.da_nhac) == ["1440", "30"]
    # Lượt sau không gửi lại
    assert run_reminders() == 0


def test_reminder_skips_people_who_declined(app, outbox):
    meeting, _, _, member, _ = _setup(start_in=timedelta(minutes=20))
    meeting.trang_thai = TrangThaiCuocHop.DA_LEN_LICH
    meeting.da_nhac = None
    db.session.commit()
    respond_invite(meeting.id, member.id, TrangThaiMoiHop.TU_CHOI, "Đi công tác")
    run_reminders()
    assert "thanhvien@example.com" not in _to(outbox, "Nhắc lịch")


def test_invitation_and_reminder_carry_attendance_pass(app, outbox):
    meeting, _, _, member, consultant = _setup(start_in=timedelta(minutes=20))
    send_meeting_invitations(meeting.id)
    invite = next(m for m in outbox if m["subject"].startswith("Thư mời họp") and m["to"] == "thanhvien@example.com")
    assert "cid:the-diem-danh" in invite["html"] and len(invite["images"]) == 1

    # Nhắc lịch gửi lại thẻ — trừ người đã chọn dự trực tuyến (điểm danh trên web/app, không cần thẻ)
    respond_invite(meeting.id, consultant.id, TrangThaiMoiHop.DA_CHAP_NHAN, hinh_thuc_tham_du="TRUC_TUYEN")
    meeting.da_nhac = None
    db.session.commit()
    run_reminders()
    reminders = {m["to"]: m for m in outbox if "Nhắc lịch" in m["subject"]}
    assert len(reminders["thanhvien@example.com"]["images"]) == 1
    assert reminders["thamvan@example.com"]["images"] == []
    assert "cid:" not in reminders["thamvan@example.com"]["html"]


def test_invitation_premarks_reminders(app, outbox):
    # Lên lịch khi chỉ còn 2 giờ: vừa nhận thư mời thì không nhận ngay thư "còn 2 giờ"
    meeting, *_ = _setup(start_in=timedelta(hours=2))
    send_meeting_invitations(meeting.id)
    assert run_reminders() == 0


def test_review_deadline_reminder_and_extension_mail(app, outbox):
    meeting, secretary, chair, *_ = _setup()
    meeting.han_nop_tai_lieu = utc_now() - timedelta(hours=1)
    meeting.han_duyet_tai_lieu = utc_now() + timedelta(minutes=60)
    db.session.commit()
    upload_document_meeting = meeting.id
    # tạo tài liệu trực tiếp (qua hạn nộp nên không tải lên qua service được)
    from app.models.Document.document import Document

    db.session.add(Document(meeting_id=upload_document_meeting, tieu_de="Tờ trình", file_path="x.pdf", uploaded_by=secretary.id))
    db.session.commit()

    assert run_reminders() == 1
    assert _to(outbox, "Sắp hết hạn duyệt") == ["chutri@example.com", "thuky@example.com"]
    assert run_reminders() == 0

    extend_deadlines(
        meeting.id,
        {
            "han_nop_tai_lieu": _iso(utc_now() + timedelta(hours=1)),
            "han_duyet_tai_lieu": _iso(utc_now() + timedelta(hours=2)),
            "ly_do": "Chờ số liệu",
        },
        chair.id,
    )
    assert "thuky@example.com" in _to(outbox, "Gia hạn tài liệu")
    assert "han_duyet" not in (meeting.da_nhac or [])  # được nhắc lại theo hạn mới


def test_poll_created_mails_voters_unit_heads_and_followers(app, outbox):
    from app.models.DonVi import DonVi
    from app.models.Notification import Notification as N
    from app.services.meetingMail import notify_poll_created
    from app.services.opinionPoll import create_poll

    boss = create_user("hieutruong@example.com", "Hiệu Trưởng")
    gv = create_user("giangvien@example.com", "Giảng Viên")
    truong_khoa = create_user("truongkhoa@example.com", "Trưởng Khoa")
    theo_doi = create_user("thuky.truong@example.com", "Thư Ký Trường")
    khoa = DonVi(ten_don_vi="Khoa CNTT", truong_don_vi_user_id=truong_khoa.id)
    khong_truong = DonVi(ten_don_vi="Phòng chưa có trưởng")
    db.session.add_all([khoa, khong_truong])
    db.session.commit()

    poll = create_poll(
        {
            "tieu_de": "Chốt lịch nghỉ lễ",
            "cac_lua_chon": ["Đồng ý", "Không đồng ý"],
            "nguoi_cho_y_kien_ids": [gv.id],
            "don_vi_cho_y_kien_ids": [khoa.id, khong_truong.id],
            "nguoi_theo_doi_ids": [theo_doi.id],
        },
        boss.id,
    )
    assert notify_poll_created(poll) == 3
    assert _to(outbox, "Xin ý kiến") == ["giangvien@example.com", "truongkhoa@example.com"]
    assert _to(outbox, "Theo dõi lấy ý kiến") == ["thuky.truong@example.com"]
    head_mail = next(m for m in outbox if m["to"] == "truongkhoa@example.com")
    assert "Khoa CNTT" in head_mail["text"] and f"/opinion-polls/{poll.id}" in head_mail["html"]
    assert N.query.filter_by(user_id=gv.id, loai=LoaiThongBao.LAY_Y_KIEN).count() == 1
    assert N.query.filter_by(user_id=gv.id, loai=LoaiThongBao.LAY_Y_KIEN).first().du_lieu == {"type": "LAY_Y_KIEN", "poll_id": poll.id}


@pytest.fixture()
def pushes(monkeypatch):
    """Bắt mọi push thay vì gửi FCM: list các (user_ids đã sắp xếp, tiêu đề, nội dung, data)."""
    import app.services.push as push

    sent = []
    monkeypatch.setattr(push, "push_to_users", lambda ids, title, body, data=None: sent.append((sorted(ids), title, body, data)))
    return sent


def test_bell_notices_are_pushed_to_the_same_people(app, outbox, pushes):
    """Mọi thông báo trong chuông của cuộc họp đều đẩy xuống điện thoại đúng những người nhận chuông."""
    meeting, secretary, chair, member, consultant = _setup(start_in=timedelta(minutes=20))
    meeting.trang_thai = TrangThaiCuocHop.DA_LEN_LICH
    meeting.da_nhac = None
    db.session.commit()
    respond_invite(meeting.id, member.id, TrangThaiMoiHop.TU_CHOI, "Đi công tác")

    run_reminders()
    (ids, title, body, data), = [p for p in pushes if p[1] == "Nhắc lịch họp"]
    assert ids == sorted([secretary.id, chair.id, consultant.id])  # người đã từ chối không bị nhắc
    assert 'tới cuộc họp "Họp giao ban"' in body
    assert data == {"type": LoaiThongBao.NHAC_LICH, "meeting_id": meeting.id}

    cancel_meeting(meeting.id, secretary.id)
    assert [p[0] for p in pushes if p[1] == "Cuộc họp bị huỷ"] == [sorted([secretary.id, chair.id, member.id, consultant.id])]


def test_minutes_review_push_titles(app, outbox, pushes):
    from app.services.meetingMail import notify_minutes_returned, notify_minutes_submitted

    meeting, secretary, chair, *_ = _setup()
    notify_minutes_submitted(meeting, secretary.id)
    notify_minutes_returned(meeting, chair.id, open_notes=2)
    assert [(p[0], p[1]) for p in pushes] == [
        ([chair.id], "Biên bản chờ bạn duyệt"),
        ([secretary.id], "Biên bản được trả lại để chỉnh sửa"),
    ]
    assert "kèm 2 ghi chú cần sửa" in pushes[1][2] and pushes[1][3]["type"] == LoaiThongBao.BIEN_BAN_DUYET


def test_poll_created_is_pushed(app, outbox, pushes):
    from app.services.meetingMail import notify_poll_created
    from app.services.opinionPoll import create_poll

    boss = create_user("hieutruong@example.com", "Hiệu Trưởng")
    gv = create_user("giangvien@example.com", "Giảng Viên")
    theo_doi = create_user("thuky.truong@example.com", "Thư Ký Trường")
    poll = create_poll(
        {"tieu_de": "Chốt lịch nghỉ lễ", "cac_lua_chon": ["Đồng ý", "Không đồng ý"],
         "nguoi_cho_y_kien_ids": [gv.id], "nguoi_theo_doi_ids": [theo_doi.id]},
        boss.id,
    )
    notify_poll_created(poll)
    data = {"type": LoaiThongBao.LAY_Y_KIEN, "poll_id": poll.id}
    assert pushes == [
        ([gv.id], "Xin ý kiến của bạn", 'Hiệu Trưởng xin ý kiến về "Chốt lịch nghỉ lễ".', data),
        ([theo_doi.id], "Lấy ý kiến", 'Bạn được theo dõi nội dung "Chốt lịch nghỉ lễ".', data),
    ]


# ---------------------------------------------------------------- thư "đã điểm danh"
def test_check_in_mail_sent_once_when_marked_present(app, outbox):
    """Chuyển sang Có mặt thì người đó nhận thư (giờ điểm danh, cách điểm danh); bấm lại không gửi thêm;
    báo vắng không gửi thư điểm danh."""
    from app.models.MeetingParticipant import MeetingParticipant
    from app.services.attendance import bulk_set_attendance, set_attendance_for_participant
    from tests.helpers import mark_in_progress

    meeting, secretary, chair, member, consultant = _setup(start_in=timedelta(minutes=-5))
    mark_in_progress(meeting)
    p_member = MeetingParticipant.query.filter_by(meeting_id=meeting.id, user_id=member.id).first()
    p_cons = MeetingParticipant.query.filter_by(meeting_id=meeting.id, user_id=consultant.id).first()

    set_attendance_for_participant(meeting.id, p_member.id, secretary.id, "CO_MAT")
    mails = [m for m in outbox if m["subject"].startswith("Đã điểm danh")]
    assert [m["to"] for m in mails] == ["thanhvien@example.com"]
    assert "Thư Ký điểm danh hộ" in mails[0]["text"]
    assert "Giờ điểm danh" in mails[0]["text"]

    # điểm danh lại người đã có mặt + báo vắng người khác: không thêm thư điểm danh nào
    set_attendance_for_participant(meeting.id, p_member.id, secretary.id, "CO_MAT")
    set_attendance_for_participant(meeting.id, p_cons.id, secretary.id, "VANG_MAT")
    assert len([m for m in outbox if m["subject"].startswith("Đã điểm danh")]) == 1

    # hàng loạt: chỉ người mới có mặt nhận thư
    bulk_set_attendance(meeting.id, [p_member.id, p_cons.id], secretary.id, "CO_MAT")
    assert sorted(m["to"] for m in outbox if m["subject"].startswith("Đã điểm danh")) == [
        "thamvan@example.com",
        "thanhvien@example.com",
    ]
