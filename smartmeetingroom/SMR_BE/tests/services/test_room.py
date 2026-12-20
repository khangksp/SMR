from app.models.enums import TrangThaiPhong
from app.services.room import create_room, delete_room, list_rooms, set_room_seat_layout, update_room
from tests.helpers import create_user


def _staff():
    """Tài khoản nội bộ (is_guest=False) — được quản lý phòng."""
    return create_user("staff_room@bdu.edu.vn").id


def test_room_crud_flow(app):
    uid = _staff()
    room = create_room({"ten_phong": "Phòng họp A1", "suc_chua": 20, "vi_tri": "Tầng 2 - Toà A"}, uid)
    assert room.trang_thai == TrangThaiPhong.SAN_SANG

    create_room({
            "ten_phong": "Phòng họp A2",
            "suc_chua": 12,
            "vi_tri": "Tầng 2 - Toà A",
            "trang_thai": TrangThaiPhong.BAO_TRI,
            "ghi_chu": "Đang sửa máy chiếu",
        }, uid)

    rooms = list_rooms()
    assert len(rooms) == 2

    updated = update_room(room.id, {"ten_phong": "Phòng họp A1", "suc_chua": 25, "vi_tri": "Tầng 3"}, uid)
    assert updated.suc_chua == 25
    assert updated.vi_tri == "Tầng 3"

    delete_room(room.id, uid)
    assert len(list_rooms()) == 1


def test_room_requires_valid_fields(app):
    uid = _staff()
    try:
        create_room({"suc_chua": 10, "vi_tri": "Tầng 2"}, uid)
        assert False, "Thiếu ten_phong phải bị từ chối"
    except ValueError:
        pass

    try:
        create_room({"ten_phong": "Phòng X", "suc_chua": 0, "vi_tri": "Tầng 2"}, uid)
        assert False, "suc_chua < 1 phải bị từ chối"
    except ValueError:
        pass

    try:
        create_room({"ten_phong": "Phòng X", "suc_chua": 10, "vi_tri": "Tầng 2", "trang_thai": "KHONG_HOP_LE"}, uid)
        assert False, "trang_thai không hợp lệ phải bị từ chối"
    except ValueError:
        pass


def test_room_seat_layout_persists(app):
    uid = _staff()
    room = create_room({"ten_phong": "Phòng họp B1", "suc_chua": 10, "vi_tri": "Tầng 1"}, uid)
    assert room.seat_layout is None

    layout = {"seats": [{"id": "s1", "label": "A1", "side": "top"}]}
    updated = set_room_seat_layout(room.id, layout, uid)
    assert updated.seat_layout == layout

    # Đọc lại từ DB (không phải object Python cũ) để chắc chắn đã lưu thật.
    rooms = list_rooms()
    reloaded = next(r for r in rooms if r.id == room.id)
    assert reloaded.seat_layout == layout


def test_guest_cannot_manage_rooms(app):
    """Tài khoản khách (ngoài domain trường) chỉ xem phòng, không tạo/sửa/xoá được."""
    uid = _staff()
    guest = create_user("guest_room@gmail.com", is_guest=True).id
    room = create_room({"ten_phong": "Phòng họp G1", "suc_chua": 10, "vi_tri": "Tầng 1"}, uid)
    for fn in (
        lambda: create_room({"ten_phong": "Phòng G2", "suc_chua": 10, "vi_tri": "Tầng 1"}, guest),
        lambda: update_room(room.id, {"ten_phong": "X", "suc_chua": 10, "vi_tri": "Tầng 1"}, guest),
        lambda: set_room_seat_layout(room.id, {"seats": []}, guest),
        lambda: delete_room(room.id, guest),
    ):
        try:
            fn()
            assert False, "Khách phải bị từ chối"
        except ValueError as e:
            assert getattr(e, "code", None) == "GUEST_NOT_ALLOWED"
    assert len(list_rooms()) == 1
