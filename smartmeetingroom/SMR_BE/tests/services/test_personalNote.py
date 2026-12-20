from tests.helpers import create_user
from app.services.document import upload_document
from app.services.meeting import create_meeting
from app.services.personalNote import create_note, delete_note, update_note


class FakeFile:
    def __init__(self, filename="tai_lieu.pdf", content=b"fake content"):
        self.filename = filename
        self._content = content

    def save(self, path):
        with open(path, "wb") as f:
            f.write(self._content)


def _register(email):
    return create_user(email)


def test_note_only_owner_can_update_or_delete(app):
    secretary = _register("thuky_note@example.com")
    chair = _register("chutri_note@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp ghi chú",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )

    note = create_note(meeting.id, {"noi_dung": "Ghi chú riêng"}, secretary.id)
    assert note.noi_dung == "Ghi chú riêng"

    try:
        update_note(note.id, {"noi_dung": "Sửa trộm"}, chair.id)
        assert False, "Chủ trì không sở hữu ghi chú này, không được sửa"
    except ValueError:
        pass

    updated = update_note(note.id, {"noi_dung": "Đã sửa"}, secretary.id)
    assert updated.noi_dung == "Đã sửa"

    try:
        delete_note(note.id, chair.id)
        assert False, "Chủ trì không được xoá ghi chú của người khác"
    except ValueError:
        pass

    delete_note(note.id, secretary.id)


def test_note_pinned_to_document_position(app):
    secretary = _register("thuky_pin@example.com")
    chair = _register("chutri_pin@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp ghi chú ghim",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    document = upload_document(meeting.id, {"tieu_de": "Tờ trình"}, FakeFile(), secretary.id)

    note = create_note(
        meeting.id,
        {
            "noi_dung": "Sai chính tả ở đây",
            "document_id": document.id,
            "page_number": 2,
            "pos_x": 0.5,
            "pos_y": 0.25,
        },
        secretary.id,
    )
    assert note.page_number == 2
    assert note.pos_x == 0.5
    assert note.pos_y == 0.25


def test_note_pin_requires_document_id(app):
    secretary = _register("thuky_pin2@example.com")
    chair = _register("chutri_pin2@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp ghi chú ghim thiếu tài liệu",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )

    try:
        create_note(
            meeting.id,
            {"noi_dung": "Ghim mà không có tài liệu", "page_number": 1, "pos_x": 0.1, "pos_y": 0.1},
            secretary.id,
        )
        assert False, "Ghi chú ghim vị trí phải bắt buộc có document_id"
    except ValueError:
        pass


def test_note_pin_rejects_out_of_range_position(app):
    secretary = _register("thuky_pin3@example.com")
    chair = _register("chutri_pin3@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp ghi chú ghim sai toạ độ",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    document = upload_document(meeting.id, {"tieu_de": "Tờ trình"}, FakeFile(), secretary.id)

    try:
        create_note(
            meeting.id,
            {
                "noi_dung": "Toạ độ sai",
                "document_id": document.id,
                "page_number": 1,
                "pos_x": 1.5,
                "pos_y": 0.1,
            },
            secretary.id,
        )
        assert False, "pos_x ngoài khoảng 0..1 phải bị từ chối"
    except ValueError:
        pass


def test_note_highlight_rectangle(app):
    secretary = _register("thuky_hl@example.com")
    chair = _register("chutri_hl@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp ghi chú tô vàng",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    document = upload_document(meeting.id, {"tieu_de": "Tờ trình"}, FakeFile(), secretary.id)

    note = create_note(
        meeting.id,
        {
            "noi_dung": "Đoạn này sai",
            "document_id": document.id,
            "page_number": 1,
            "pos_x": 0.2,
            "pos_y": 0.3,
            "width": 0.4,
            "height": 0.05,
        },
        secretary.id,
    )
    assert note.width == 0.4
    assert note.height == 0.05


def test_note_highlight_requires_width_and_height_together(app):
    secretary = _register("thuky_hl2@example.com")
    chair = _register("chutri_hl2@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp ghi chú tô vàng thiếu height",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    document = upload_document(meeting.id, {"tieu_de": "Tờ trình"}, FakeFile(), secretary.id)

    try:
        create_note(
            meeting.id,
            {
                "noi_dung": "Thiếu height",
                "document_id": document.id,
                "page_number": 1,
                "pos_x": 0.2,
                "pos_y": 0.3,
                "width": 0.4,
            },
            secretary.id,
        )
        assert False, "width không đi kèm height phải bị từ chối"
    except ValueError:
        pass


def test_note_pin_page_only_without_position(app):
    """Mobile nhập số trang tay (không kéo-ghim trên PDF) — chỉ page_number, không toạ độ."""
    secretary = _register("thuky_pin_page@example.com")
    chair = _register("chutri_pin_page@example.com")
    meeting = create_meeting(
        {
            "tieu_de": "Họp ghi chú theo trang",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair.id,
        },
        secretary.id,
    )
    document = upload_document(meeting.id, {"tieu_de": "Tờ trình"}, FakeFile(), secretary.id)

    note = create_note(
        meeting.id,
        {"noi_dung": "Xem lại trang 3", "document_id": document.id, "page_number": 3},
        secretary.id,
    )
    assert note.page_number == 3
    assert note.pos_x is None and note.pos_y is None

    # chỉ trang vẫn phải có document_id
    try:
        create_note(meeting.id, {"noi_dung": "Trang không tài liệu", "page_number": 3}, secretary.id)
        assert False, "page_number phải gắn với document_id"
    except ValueError:
        pass

    # pos_x mà thiếu pos_y -> lỗi
    try:
        create_note(
            meeting.id,
            {"noi_dung": "Thiếu pos_y", "document_id": document.id, "page_number": 3, "pos_x": 0.2},
            secretary.id,
        )
        assert False, "pos_x, pos_y phải đi cùng nhau"
    except ValueError:
        pass
