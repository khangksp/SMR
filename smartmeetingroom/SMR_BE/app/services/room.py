import urllib.parse

from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.User import User
from app.models.enums import TrangThaiPhong
from app.models.Room import Room
from app.services.cameraRelay import allowed_camera_hosts
from app.services.user import is_room_admin
from config import Config


def can_manage_rooms(current_user_id):
    try:
        assert_can_manage_rooms(current_user_id)
        return True
    except AppError:
        return False


def assert_can_manage_rooms(current_user_id):
    """Hệ thống không có role toàn cục (vai trò gắn theo từng cuộc họp), nên quyền quản lý phòng
    dựa vào loại tài khoản: chỉ tài khoản nội bộ (email thuộc GOOGLE_ALLOWED_DOMAINS, is_guest=False)
    mới được tạo/sửa/xoá phòng — tài khoản khách chỉ xem. Trước đây mọi người đăng nhập đều sửa/xoá
    được (ghi nhận trong MOBILE_HANDOVER.md mục 13)."""
    user = db.session.get(User, current_user_id)
    if not user or not user.is_active:
        raise AppError(ErrorCode.FORBIDDEN, "Tài khoản không hợp lệ.")
    if user.is_guest:
        raise AppError(ErrorCode.GUEST_NOT_ALLOWED, "Tài khoản khách không được quản lý phòng họp.")
    # Chưa có quản trị viên nào (máy mới cài) thì tài khoản nội bộ nào cũng quản lý được, kẻo không ai vào nổi.
    has_admin = bool(Config.ROOM_ADMIN_EMAILS) or User.query.filter_by(is_admin=True).first() is not None
    if has_admin and not is_room_admin(current_user_id):
        raise AppError(ErrorCode.FORBIDDEN, "Chỉ quản trị viên phòng họp mới thực hiện được thao tác này.")


# Các mô hình 3D đã dựng sẵn ở web (SMR_FE/src/features/room3d/rooms/). Thêm phòng mới thì khai
# thêm khoá ở đây VÀ đăng ký cảnh tương ứng bên web, nếu không chọn xong sẽ ra phòng trống.
MO_HINH_3D_CO_SAN = {"a1", "isrc"}


def list_rooms():
    return Room.query.order_by(Room.ten_phong).all()


def _validate(data):
    ten_phong = data.get("ten_phong")
    if not ten_phong or not str(ten_phong).strip():
        raise ValueError("ten_phong là bắt buộc.")

    try:
        suc_chua = int(data.get("suc_chua"))
    except (TypeError, ValueError):
        raise ValueError("suc_chua phải là số nguyên.")
    if suc_chua < 1:
        raise ValueError("suc_chua phải >= 1.")

    vi_tri = data.get("vi_tri")
    if not vi_tri or not str(vi_tri).strip():
        raise ValueError("vi_tri là bắt buộc.")

    trang_thai = data.get("trang_thai") or TrangThaiPhong.SAN_SANG
    if trang_thai not in TrangThaiPhong.ALL:
        raise ValueError("trang_thai không hợp lệ.")

    mo_hinh_3d = (data.get("mo_hinh_3d") or "").strip() or None
    if mo_hinh_3d and mo_hinh_3d not in MO_HINH_3D_CO_SAN:
        raise ValueError(
            f"mo_hinh_3d không hợp lệ. Hiện có: {', '.join(sorted(MO_HINH_3D_CO_SAN))}."
        )

    camera_url = (data.get("camera_url") or "").strip() or None
    if camera_url and not camera_url.startswith(("rtsp://", "http://", "https://")):
        # BE tự kéo luồng (services/cameraRelay.py) nên rtsp:// dùng thẳng được. KHÔNG ghi mật khẩu vào
        # đây — URL này trả ra web; tài khoản camera để trong .env (CAMERA_CREDENTIALS).
        raise ValueError("camera_url phải là rtsp:// hoặc http(s)://.")
    if camera_url and "@" in camera_url.split("//", 1)[1].split("/", 1)[0]:
        raise ValueError("Không ghi tài khoản/mật khẩu camera vào camera_url — khai trong CAMERA_CREDENTIALS ở .env BE.")
    if camera_url and (urllib.parse.urlsplit(camera_url).hostname or "") not in allowed_camera_hosts():
        # BE tự kết nối tới camera_url; không cho trỏ tới địa chỉ tuỳ ý (SSRF / đánh cắp tài khoản camera).
        raise ValueError("Camera này chưa được khai báo ở máy chủ (CAMERA_CREDENTIALS / CAMERA_ALLOWED_HOSTS).")

    return {
        "ten_phong": ten_phong.strip(),
        "suc_chua": suc_chua,
        "vi_tri": vi_tri.strip(),
        "trang_thai": trang_thai,
        "ghi_chu": data.get("ghi_chu"),
        "mo_hinh_3d": mo_hinh_3d,
        "camera_url": camera_url,
    }


def create_room(data, current_user_id):
    assert_can_manage_rooms(current_user_id)
    values = _validate(data)
    try:
        room = Room(**values)
        db.session.add(room)
        db.session.commit()
        return room
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi tạo phòng: {str(e)}")


def _get_room(room_id):
    room = Room.query.get(room_id)
    if not room:
        raise ValueError("Không tìm thấy phòng họp.")
    return room


def update_room(room_id, data, current_user_id):
    assert_can_manage_rooms(current_user_id)
    room = _get_room(room_id)
    values = _validate(data)
    try:
        for key, value in values.items():
            setattr(room, key, value)
        db.session.commit()
        return room
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi cập nhật phòng: {str(e)}")


def delete_room(room_id, current_user_id):
    assert_can_manage_rooms(current_user_id)
    room = _get_room(room_id)
    try:
        db.session.delete(room)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi xoá phòng: {str(e)}")


def set_room_seat_layout(room_id, layout, current_user_id):
    assert_can_manage_rooms(current_user_id)
    """Sơ đồ chỗ ngồi MẶC ĐỊNH của phòng — cùng cấu trúc JSON tự do với SeatingChart.layout (xem
    services/seatingChart.py), không validate cấu trúc chi tiết ở tầng BE, để FE tự quyết định."""
    room = _get_room(room_id)
    try:
        room.seat_layout = layout
        db.session.commit()
        return room
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi cập nhật sơ đồ chỗ ngồi của phòng: {str(e)}")


def _vec(value, n, name):
    if not isinstance(value, (list, tuple)) or len(value) != n:
        raise ValueError(f"{name} phải là mảng {n} số.")
    try:
        out = [float(x) for x in value]
    except (TypeError, ValueError):
        raise ValueError(f"{name} phải là mảng {n} số.")
    if any(abs(x) > 1000 for x in out):
        raise ValueError(f"{name} vượt quá phạm vi cho phép.")
    return out


def set_room_camera_calib(room_id, data, current_user_id):
    """Lưu kết quả căn camera (web tự tính từ các cặp điểm, BE chỉ kiểm hình dạng dữ liệu).
    `data` = None/{} → xoá, quay về vị trí ước lượng sẵn trong mô hình."""
    assert_can_manage_rooms(current_user_id)
    room = _get_room(room_id)
    if not data:
        room.camera_calib = None
        db.session.commit()
        return room
    try:
        fov = float(data.get("fov"))
    except (TypeError, ValueError):
        raise ValueError("fov phải là số.")
    if not 10 <= fov <= 150:
        raise ValueError("fov phải trong khoảng 10–150 độ.")
    points = data.get("points") or []
    if not isinstance(points, list) or len(points) > 50:
        raise ValueError("points không hợp lệ.")
    calib = {
        "position": _vec(data.get("position"), 3, "position"),
        "target": _vec(data.get("target"), 3, "target"),
        "up": _vec(data.get("up") or [0, 1, 0], 3, "up"),
        "fov": fov,
        "k1": float(data.get("k1") or 0),
        "k2": float(data.get("k2") or 0),
        "rms_px": float(data.get("rms_px") or 0),
        "points": [
            {"world": _vec(p.get("world"), 3, "world"), "image": _vec(p.get("image"), 2, "image")}
            for p in points
        ],
    }
    if abs(calib["k1"]) > 2 or abs(calib["k2"]) > 2:
        raise ValueError("Hệ số méo ống kính không hợp lệ.")
    room.camera_calib = calib
    db.session.commit()
    return room
