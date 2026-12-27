import pytest

from app.models.enums import TrangThaiTaiLieu, VaiTro
from tests.helpers import create_user
from app.services.document import (
    chair_force_finalize,
    chair_review,
    final_approve,
    revise_document,
    submit_feedback,
    submit_for_chair_review,
    upload_document,
)
from app.services.meeting import create_meeting
from app.services.meetingParticipant import add_participant


class FakeFile:
    def __init__(self, filename="tai_lieu.pdf", content=b"fake content"):
        self.filename = filename
        self._content = content

    def save(self, path):
        with open(path, "wb") as f:
            f.write(self._content)


def _register(email):
    return create_user(email)


def test_document_full_workflow(app):
    secretary = _register("thuky@example.com")
    chair = _register("chutri@example.com")
    consultant = _register("thamvan@example.com")

    meeting = create_meeting(
        {
            "tieu_de": "Họp có tài liệu",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )

    add_participant(
        meeting.id, {"user_id": consultant.id, "role": VaiTro.DON_VI_THAM_VAN}, secretary.id
    )

    document = upload_document(meeting.id, {"tieu_de": "Tờ trình"}, FakeFile(), secretary.id)
    assert document.trang_thai == TrangThaiTaiLieu.DANG_SOAN

    document = submit_for_chair_review(meeting.id, document.id, secretary.id)
    assert document.trang_thai == TrangThaiTaiLieu.CHO_CHU_TRI_DUYET

    document = chair_review(meeting.id, document.id, chair.id, approved=True)
    assert document.trang_thai == TrangThaiTaiLieu.DANG_THAM_VAN

    submit_feedback(meeting.id, document.id, {"noi_dung": "Góp ý"}, None, consultant.id)
    assert document.trang_thai == TrangThaiTaiLieu.DA_NHAN_GOP_Y

    document = revise_document(meeting.id, document.id, {}, None, secretary.id)
    assert document.trang_thai == TrangThaiTaiLieu.CHO_DUYET_CUOI

    document = final_approve(meeting.id, document.id, chair.id)
    assert document.trang_thai == TrangThaiTaiLieu.DA_CHOT


def test_chair_review_rejects_back_to_draft(app):
    secretary = _register("thuky2@example.com")
    chair = _register("chutri2@example.com")

    meeting = create_meeting(
        {
            "tieu_de": "Họp bị từ chối tài liệu",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )

    document = upload_document(meeting.id, {"tieu_de": "Tờ trình"}, FakeFile(), secretary.id)
    document = submit_for_chair_review(meeting.id, document.id, secretary.id)

    # Trả về mà không nói lý do thì Thư ký không biết sửa gì (gặp thật 19/10) ⇒ bắt buộc có lý do
    with pytest.raises(ValueError):
        chair_review(meeting.id, document.id, chair.id, approved=False, comment="  ")

    document = chair_review(meeting.id, document.id, chair.id, approved=False, comment="Thiếu số liệu quý 3")
    assert document.trang_thai == TrangThaiTaiLieu.DANG_SOAN
    assert document.chair_comment == "Thiếu số liệu quý 3"

    # Thư ký gửi lại kèm lời nhắn; cả chuỗi trao đổi hiện ra cho mọi người trong cuộc họp
    document = submit_for_chair_review(meeting.id, document.id, secretary.id, ghi_chu="Đã bổ sung bảng số liệu")
    log = document.to_dict()["lich_su_duyet"]
    assert [(e["hanh_dong"], e["noi_dung"]) for e in log] == [
        ("GUI_DUYET", None),
        ("TRA_VE", "Thiếu số liệu quý 3"),
        ("GUI_DUYET", "Đã bổ sung bảng số liệu"),
    ]
    assert log[1]["nguoi_thuc_hien"] == chair.ho_va_ten


def test_revise_with_new_file_preserves_old_version_history(app):
    secretary = _register("thuky4@example.com")
    chair = _register("chutri4@example.com")
    consultant = _register("thamvan4@example.com")

    meeting = create_meeting(
        {
            "tieu_de": "Họp có tài liệu revise",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    add_participant(
        meeting.id, {"user_id": consultant.id, "role": VaiTro.DON_VI_THAM_VAN}, secretary.id
    )

    document = upload_document(
        meeting.id, {"tieu_de": "Tờ trình"}, FakeFile("v1.pdf", b"noi dung v1"), secretary.id
    )
    original_file_path = document.file_path
    document = submit_for_chair_review(meeting.id, document.id, secretary.id)
    document = chair_review(meeting.id, document.id, chair.id, approved=True)
    submit_feedback(meeting.id, document.id, {"noi_dung": "Góp ý"}, None, consultant.id)

    document = revise_document(
        meeting.id, document.id, {}, FakeFile("v2.pdf", b"noi dung v2"), secretary.id
    )

    assert document.version == 2
    assert document.file_path != original_file_path
    assert document.uploaded_by == secretary.id

    versions = document.to_dict()["previous_versions"]
    assert len(versions) == 1
    assert versions[0]["version"] == 1
    assert versions[0]["file_path"] == original_file_path


def test_chair_can_skip_consultation_to_finalize_directly(app):
    secretary = _register("thuky5@example.com")
    chair = _register("chutri5@example.com")

    meeting = create_meeting(
        {
            "tieu_de": "Họp chủ trì bỏ qua tham vấn",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )

    document = upload_document(meeting.id, {"tieu_de": "Tờ trình"}, FakeFile(), secretary.id)
    document = submit_for_chair_review(meeting.id, document.id, secretary.id)

    document = chair_review(meeting.id, document.id, chair.id, approved=True, skip_consultation=True)
    assert document.trang_thai == TrangThaiTaiLieu.DA_CHOT


def test_chair_force_finalize_from_consultation_stage(app):
    secretary = _register("thuky6@example.com")
    chair = _register("chutri6@example.com")
    consultant = _register("thamvan6@example.com")

    meeting = create_meeting(
        {
            "tieu_de": "Họp chủ trì chốt ngay giữa chừng",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    add_participant(
        meeting.id, {"user_id": consultant.id, "role": VaiTro.DON_VI_THAM_VAN}, secretary.id
    )

    document = upload_document(meeting.id, {"tieu_de": "Tờ trình"}, FakeFile(), secretary.id)
    document = submit_for_chair_review(meeting.id, document.id, secretary.id)
    document = chair_review(meeting.id, document.id, chair.id, approved=True)
    assert document.trang_thai == TrangThaiTaiLieu.DANG_THAM_VAN

    # Chủ trì đổi ý, không cần chờ đơn vị tham vấn phản hồi nữa — chốt ngay.
    document = chair_force_finalize(meeting.id, document.id, chair.id)
    assert document.trang_thai == TrangThaiTaiLieu.DA_CHOT


def test_chair_force_finalize_rejects_wrong_stage(app):
    secretary = _register("thuky7@example.com")
    chair = _register("chutri7@example.com")

    meeting = create_meeting(
        {
            "tieu_de": "Họp chốt ngay sai giai đoạn",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    document = upload_document(meeting.id, {"tieu_de": "Tờ trình"}, FakeFile(), secretary.id)

    try:
        chair_force_finalize(meeting.id, document.id, chair.id)
        assert False, "Tài liệu còn đang soạn (DANG_SOAN) chưa thể chốt ngay"
    except ValueError:
        pass


def test_wrong_role_cannot_submit_for_review(app):
    secretary = _register("thuky3@example.com")
    chair = _register("chutri3@example.com")

    meeting = create_meeting(
        {
            "tieu_de": "Họp phân quyền",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )

    document = upload_document(meeting.id, {"tieu_de": "Tờ trình"}, FakeFile(), secretary.id)

    try:
        submit_for_chair_review(meeting.id, document.id, chair.id)
        assert False, "Chủ trì không được phép gửi tài liệu duyệt"
    except ValueError:
        pass


def test_finalize_during_meeting_keeps_it_running(app):
    """Duyệt thêm tài liệu lúc đang họp không được kéo cuộc họp về Đã lên lịch hay gửi lại thư mời."""
    from app.models.Notification import Notification
    from app.models.enums import LoaiThongBao, TrangThaiCuocHop
    from tests.helpers import mark_in_progress

    secretary = _register("thuky_danghop@example.com")
    chair = _register("chutri_danghop@example.com")
    meeting = create_meeting(
        {"tieu_de": "Đang họp", "thoi_gian_bat_dau": "2026-08-20T09:00:00", "chu_tri_user_id": chair.id},
        secretary.id,
    )
    mark_in_progress(meeting)

    document = upload_document(meeting.id, {"tieu_de": "Phát sinh"}, FakeFile(), secretary.id)
    submit_for_chair_review(meeting.id, document.id, secretary.id)
    document = chair_review(meeting.id, document.id, chair.id, approved=True, skip_consultation=True)

    assert document.trang_thai == TrangThaiTaiLieu.DA_CHOT
    assert meeting.trang_thai == TrangThaiCuocHop.DANG_DIEN_RA
    assert Notification.query.filter_by(meeting_id=meeting.id, loai=LoaiThongBao.THU_MOI).count() == 0
