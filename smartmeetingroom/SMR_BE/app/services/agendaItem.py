from app.helpers.FileStorageHelper import save_file
from app.models import db
from app.models.AgendaItem import AgendaItem
from app.models.enums import VaiTro
from app.services.meeting import get_meeting_by_id
from app.services.meetingParticipant import assert_participant, assert_role, get_participant


def list_items(meeting_id):
    return (
        AgendaItem.query.filter_by(meeting_id=meeting_id)
        .order_by(AgendaItem.thu_tu, AgendaItem.id)
        .all()
    )


def list_items_for_user(meeting_id, current_user_id):
    assert_participant(meeting_id, current_user_id)
    return list_items(meeting_id)


def _parse_int(raw, field_name):
    if raw in (None, ""):
        return None
    try:
        return int(raw)
    except (TypeError, ValueError):
        raise ValueError(f"{field_name} phải là số nguyên.")


def _validate_presenter(meeting_id, nguoi_trinh_bay_user_id):
    """Người trình bày phải là 1 người tham dự của CHÍNH cuộc họp này — tránh gán nhầm 1 người
    hoàn toàn không liên quan tới cuộc họp làm người trình bày."""
    if nguoi_trinh_bay_user_id is None:
        return
    if not get_participant(meeting_id, nguoi_trinh_bay_user_id):
        raise ValueError("Người trình bày phải là người tham dự của cuộc họp này.")


def add_item(meeting_id, data, file_storage, current_user_id):
    get_meeting_by_id(meeting_id)
    assert_role(meeting_id, current_user_id, [VaiTro.THU_KY])

    tieu_de = data.get("tieu_de")
    if not tieu_de:
        raise ValueError("tieu_de là bắt buộc.")

    nguoi_trinh_bay_user_id = _parse_int(data.get("nguoi_trinh_bay_user_id"), "nguoi_trinh_bay_user_id")
    _validate_presenter(meeting_id, nguoi_trinh_bay_user_id)

    file_path = save_file(meeting_id, file_storage, subfolder="agenda") if file_storage else None

    try:
        item = AgendaItem(
            meeting_id=meeting_id,
            thu_tu=_parse_int(data.get("thu_tu"), "thu_tu") or 0,
            tieu_de=tieu_de,
            mo_ta=data.get("mo_ta") or None,
            thoi_luong_phut=_parse_int(data.get("thoi_luong_phut"), "thoi_luong_phut"),
            nguoi_trinh_bay_user_id=nguoi_trinh_bay_user_id,
            file_path=file_path,
        )
        db.session.add(item)
        db.session.commit()
        return item
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi thêm chương trình họp: {str(e)}")


def update_item(meeting_id, item_id, data, file_storage, current_user_id):
    assert_role(meeting_id, current_user_id, [VaiTro.THU_KY])

    item = AgendaItem.query.filter_by(id=item_id, meeting_id=meeting_id).first()
    if not item:
        raise ValueError("Không tìm thấy mục chương trình họp.")

    if "nguoi_trinh_bay_user_id" in data:
        nguoi_trinh_bay_user_id = _parse_int(
            data.get("nguoi_trinh_bay_user_id"), "nguoi_trinh_bay_user_id"
        )
        _validate_presenter(meeting_id, nguoi_trinh_bay_user_id)
    else:
        nguoi_trinh_bay_user_id = item.nguoi_trinh_bay_user_id

    try:
        if "thu_tu" in data:
            item.thu_tu = _parse_int(data["thu_tu"], "thu_tu")
        if "tieu_de" in data:
            item.tieu_de = data["tieu_de"]
        if "mo_ta" in data:
            item.mo_ta = data["mo_ta"] or None
        if "thoi_luong_phut" in data:
            item.thoi_luong_phut = _parse_int(data["thoi_luong_phut"], "thoi_luong_phut")
        if "nguoi_trinh_bay_user_id" in data:
            item.nguoi_trinh_bay_user_id = nguoi_trinh_bay_user_id
        if file_storage:
            item.file_path = save_file(meeting_id, file_storage, subfolder="agenda")

        db.session.commit()
        return item
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi cập nhật chương trình họp: {str(e)}")


def get_item_for_user(meeting_id, item_id, current_user_id):
    assert_participant(meeting_id, current_user_id)
    item = AgendaItem.query.filter_by(id=item_id, meeting_id=meeting_id).first()
    if not item:
        raise ValueError("Không tìm thấy mục chương trình họp.")
    return item


def delete_item(meeting_id, item_id, current_user_id):
    assert_role(meeting_id, current_user_id, [VaiTro.THU_KY])

    item = AgendaItem.query.filter_by(id=item_id, meeting_id=meeting_id).first()
    if not item:
        raise ValueError("Không tìm thấy mục chương trình họp.")

    try:
        db.session.delete(item)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi xoá chương trình họp: {str(e)}")
