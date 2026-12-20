"""Thẻ điểm danh cá nhân: mã QR riêng gửi kèm thư mời, Thư ký/Chủ trì/Hỗ trợ quét ở cửa phòng."""

import pytest

from app.helpers.QRTokenHelper import create_pass_token, pass_qr_png, verify_pass_token
from app.helpers.errors import AppError
from app.models import db
from app.models.Meeting import Meeting
from app.models.enums import HinhThucThamDu, TrangThaiDiemDanh, TrangThaiMoiHop, VaiTro
from app.services.meetingMail import PASS_CID, invitation_email
from app.services.meetingParticipant import get_participant
from tests.helpers import mark_in_progress


def _setup(client, make_user):
    secretary, sec_h = make_user("thuky_the@example.com", "Thư Ký")
    chair, chair_h = make_user("chutri_the@example.com", "Chủ Trì")
    member, mem_h = make_user("thanhvien_the@example.com", "Thành Viên")
    outsider, out_h = make_user("nguoingoai_the@example.com", "Người Ngoài")
    resp = client.post(
        "/api/v1/meetings",
        json={
            "tieu_de": "Họp quét thẻ",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair["id"],
            "thanh_vien_user_ids": [member["id"]],
        },
        headers=sec_h,
    )
    assert resp.status_code in (200, 201), resp.get_json()
    meeting = db.session.get(Meeting, resp.get_json()["data"]["id"])
    return meeting, (secretary, sec_h), (chair, chair_h), (member, mem_h), (outsider, out_h)


def _scan(client, meeting_id, token, headers):
    return client.post(f"/api/v1/meetings/{meeting_id}/attendance/check-in-pass", json={"token": token}, headers=headers)


def test_pass_token_roundtrip_and_tamper(app):
    token = create_pass_token(7, 42)
    assert token.startswith("SMRP.7.42.")
    assert verify_pass_token(token, 7) == 42
    with pytest.raises(AppError):
        verify_pass_token(token, 8)  # thẻ của cuộc họp khác
    with pytest.raises(AppError):
        verify_pass_token(token.replace(".42.", ".43."), 7)  # sửa người → sai chữ ký
    with pytest.raises(AppError):
        verify_pass_token("7.123.abc", 7)  # chuỗi khác dạng thẻ
    with pytest.raises(AppError):
        verify_pass_token("", 7)
    assert pass_qr_png(7, 42).startswith(b"\x89PNG")


def test_secretary_scans_member_pass(client, make_user):
    meeting, (_, sec_h), _, (member, _), _ = _setup(client, make_user)
    mark_in_progress(meeting)

    resp = _scan(client, meeting.id, create_pass_token(meeting.id, member["id"]), sec_h)
    assert resp.status_code == 200, resp.get_json()
    data = resp.get_json()["data"]
    assert data["user"]["ho_va_ten"] == "Thành Viên"
    assert data["attendance_status"] == TrangThaiDiemDanh.CO_MAT
    assert data["hinh_thuc_tham_du"] == HinhThucThamDu.TRUC_TIEP
    assert data["da_diem_danh_truoc"] is False
    p = get_participant(meeting.id, member["id"])
    assert p.invite_status == TrangThaiMoiHop.DA_CHAP_NHAN and p.checked_in_at is not None

    # Quét lại: báo đã có mặt, không ghi đè giờ đến
    first = p.checked_in_at
    resp = _scan(client, meeting.id, create_pass_token(meeting.id, member["id"]), sec_h)
    assert resp.get_json()["data"]["da_diem_danh_truoc"] is True
    assert get_participant(meeting.id, member["id"]).checked_in_at == first


def test_pass_works_when_attendance_locked(client, make_user):
    meeting, (_, sec_h), _, (member, _), _ = _setup(client, make_user)
    mark_in_progress(meeting)
    meeting.khoa_diem_danh = True
    db.session.commit()
    resp = _scan(client, meeting.id, create_pass_token(meeting.id, member["id"]), sec_h)
    assert resp.status_code == 200, resp.get_json()


def test_only_managing_roles_can_scan(client, make_user):
    meeting, _, (chair, chair_h), (member, mem_h), (_, out_h) = _setup(client, make_user)
    mark_in_progress(meeting)
    token = create_pass_token(meeting.id, member["id"])
    # Thành viên tự quét thẻ của mình (ngồi nhà mở thư) → bị chặn
    assert _scan(client, meeting.id, token, mem_h).status_code == 403
    assert _scan(client, meeting.id, token, out_h).status_code == 403
    assert _scan(client, meeting.id, token, chair_h).status_code == 200


def test_pass_rejected_outside_meeting_or_for_non_participant(client, make_user):
    meeting, (_, sec_h), _, (member, _), (outsider, _) = _setup(client, make_user)
    # Chưa bắt đầu họp
    resp = _scan(client, meeting.id, create_pass_token(meeting.id, member["id"]), sec_h)
    assert resp.status_code >= 400
    mark_in_progress(meeting)
    # Thẻ hợp lệ về chữ ký nhưng người này không có trong cuộc họp
    resp = _scan(client, meeting.id, create_pass_token(meeting.id, outsider["id"]), sec_h)
    assert resp.status_code >= 400
    # Thẻ giả
    assert _scan(client, meeting.id, "SMRP.1.2.giamao", sec_h).status_code >= 400


def test_my_pass_endpoint(client, make_user):
    meeting, (_, sec_h), _, (member, mem_h), (_, out_h) = _setup(client, make_user)
    resp = client.get(f"/api/v1/meetings/{meeting.id}/attendance/my-pass", headers=mem_h)
    assert resp.status_code == 200, resp.get_json()
    data = resp.get_json()["data"]
    assert verify_pass_token(data["token"], meeting.id) == member["id"]
    assert data["png_base64"].startswith("iVBOR")  # PNG
    # Người ngoài cuộc họp không lấy được thẻ
    assert client.get(f"/api/v1/meetings/{meeting.id}/attendance/my-pass", headers=out_h).status_code == 403
    # Thẻ lấy trên web/app quét được y như thẻ trong thư
    mark_in_progress(meeting)
    assert _scan(client, meeting.id, data["token"], sec_h).status_code == 200


def test_invitation_email_carries_personal_pass(client, make_user):
    meeting, _, _, (member, _), _ = _setup(client, make_user)
    p = get_participant(meeting.id, member["id"])
    html, text, images = invitation_email(meeting, p)
    assert f"cid:{PASS_CID}" in html and "Thẻ điểm danh" in html
    assert "Thẻ điểm danh" in text
    assert len(images) == 1 and images[0][0] == PASS_CID and images[0][1].startswith(b"\x89PNG")
    assert VaiTro.THANH_VIEN in p.roles


def _schedule(meeting, start_in_minutes):
    from datetime import datetime, timedelta

    from app.models.enums import TrangThaiCuocHop

    meeting.trang_thai = TrangThaiCuocHop.DA_LEN_LICH
    meeting.thoi_gian_bat_dau = datetime.utcnow().replace(microsecond=0) + timedelta(minutes=start_in_minutes)
    meeting.thoi_gian_ket_thuc = None
    db.session.commit()


def test_pass_opens_30_minutes_before_start(client, make_user):
    meeting, (_, sec_h), _, (member, _), _ = _setup(client, make_user)
    token = create_pass_token(meeting.id, member["id"])
    # Còn 2 tiếng mới họp: chưa mở, báo rõ giờ mở
    _schedule(meeting, 120)
    resp = _scan(client, meeting.id, token, sec_h)
    assert resp.status_code >= 400 and "Chưa tới giờ điểm danh" in resp.get_json()["message"]
    # Còn 20 phút: người đến sớm được quét luôn, không phải chờ Chủ trì bấm Bắt đầu
    _schedule(meeting, 20)
    resp = _scan(client, meeting.id, token, sec_h)
    assert resp.status_code == 200, resp.get_json()
    assert resp.get_json()["data"]["attendance_status"] == TrangThaiDiemDanh.CO_MAT


def test_pass_of_another_meeting_names_it(client, make_user):
    meeting, (_, sec_h), _, (member, _), _ = _setup(client, make_user)
    mark_in_progress(meeting)
    other_token = create_pass_token(meeting.id + 999, member["id"])
    msg = _scan(client, meeting.id, other_token, sec_h).get_json()["message"]
    assert "không phải cuộc họp đang quét" in msg


def test_room_availability(client, make_user):
    _, sec_h = make_user("thuky_phong@example.com", "Thư Ký")
    guest, guest_h = make_user("khach_phong@gmail.com", "Khách", is_guest=True)
    room = client.post("/api/v1/rooms", json={"ten_phong": "Phòng thử bận", "suc_chua": 8, "vi_tri": "Tầng 1"}, headers=sec_h).get_json()["data"]
    chair, _ = make_user("chutri_phong@example.com", "Chủ Trì")
    created = client.post(
        "/api/v1/meetings",
        json={"tieu_de": "Họp chiếm phòng", "thoi_gian_bat_dau": "2026-12-01T02:00:00Z",
              "thoi_gian_ket_thuc": "2026-12-01T03:00:00Z", "chu_tri_user_id": chair["id"], "room_id": room["id"]},
        headers=sec_h,
    )
    assert created.status_code in (200, 201), created.get_json()
    url = "/api/v1/rooms/availability?start=2026-12-01T02:30:00Z&end=2026-12-01T04:00:00Z"
    busy = client.get(url, headers=sec_h).get_json()["data"]["busy"]
    assert busy[str(room["id"])]["tieu_de"] == "Họp chiếm phòng"
    # Khung sau giờ kết thúc → trống
    free = client.get("/api/v1/rooms/availability?start=2026-12-01T03:00:00Z", headers=sec_h).get_json()["data"]["busy"]
    assert str(room["id"]) not in free
    # Sửa chính cuộc họp đó thì không tự báo bận với chính nó
    mid = created.get_json()["data"]["id"]
    excl = client.get(url + f"&exclude_meeting_id={mid}", headers=sec_h).get_json()["data"]["busy"]
    assert str(room["id"]) not in excl
    assert client.get(url, headers=guest_h).status_code == 403
    assert client.get("/api/v1/rooms/availability", headers=sec_h).status_code == 400


# ---------------------------------------------------------------- Thư ký bắt đầu họp, tự điểm danh, giờ đến


def _invite(meeting):
    meeting.trang_thai = "DA_LEN_LICH"
    db.session.commit()


def _auto(client, meeting_id, headers):
    resp = client.post(f"/api/v1/meetings/{meeting_id}/attendance/auto-online", headers=headers)
    assert resp.status_code == 200, resp.get_json()
    return resp.get_json()["data"]["result"]


def test_secretary_can_start_and_end_but_member_cannot(client, make_user):
    meeting, (_, sec_h), _, (_, mem_h), _ = _setup(client, make_user)
    _invite(meeting)
    assert client.post(f"/api/v1/meetings/{meeting.id}/start", headers=mem_h).status_code == 403
    resp = client.post(f"/api/v1/meetings/{meeting.id}/start", headers=sec_h)
    assert resp.status_code == 200, resp.get_json()
    assert resp.get_json()["data"]["bat_dau_thuc_te"]
    assert client.post(f"/api/v1/meetings/{meeting.id}/end", headers=mem_h).status_code == 403
    assert client.post(f"/api/v1/meetings/{meeting.id}/end", headers=sec_h).status_code == 200


def test_auto_online_for_online_and_undecided_people_only(client, make_user):
    meeting, (_, sec_h), _, (member, mem_h), (_, out_h) = _setup(client, make_user)
    p = get_participant(meeting.id, member["id"])
    # Chưa bắt đầu họp: mở link không tính gì cả
    assert _auto(client, meeting.id, mem_h) == "not_live"
    mark_in_progress(meeting)
    # Người ngoài cuộc họp bị chặn
    assert client.post(f"/api/v1/meetings/{meeting.id}/attendance/auto-online", headers=out_h).status_code == 403
    # Thư ký đang chưa phản hồi nhưng là người điều hành: không tự tính là dự từ xa
    assert _auto(client, meeting.id, sec_h) == "in_person"
    # Chưa phản hồi thư mời → tính dự trực tuyến và đã nhận lời
    assert p.invite_status == TrangThaiMoiHop.CHO_PHAN_HOI
    assert _auto(client, meeting.id, mem_h) == "checked_in"
    db.session.refresh(p)
    assert p.attendance_status == TrangThaiDiemDanh.CO_MAT
    assert p.hinh_thuc_tham_du == HinhThucThamDu.TRUC_TUYEN
    assert p.invite_status == TrangThaiMoiHop.DA_CHAP_NHAN
    first_time = p.checked_in_at
    # Mở lại không đổi giờ đến
    assert _auto(client, meeting.id, mem_h) == "already"
    db.session.refresh(p)
    assert p.checked_in_at == first_time
    # Thẻ được quét tại phòng → chuyển về tại phòng, vẫn giữ giờ đến đầu tiên
    assert _scan(client, meeting.id, create_pass_token(meeting.id, member["id"]), sec_h).status_code == 200
    db.session.refresh(p)
    assert p.hinh_thuc_tham_du == HinhThucThamDu.TRUC_TIEP
    assert p.checked_in_at == first_time


def test_auto_online_respects_in_person_absence_and_lock(client, make_user):
    meeting, _, _, (member, mem_h), _ = _setup(client, make_user)
    mark_in_progress(meeting)
    p = get_participant(meeting.id, member["id"])
    # Đã nhận dự tại phòng: ngồi nhà mở link không được tính có mặt
    p.invite_status = TrangThaiMoiHop.DA_CHAP_NHAN
    db.session.commit()
    assert _auto(client, meeting.id, mem_h) == "in_person"
    # Đã chọn trực tuyến nhưng điểm danh đang khoá
    p.hinh_thuc_tham_du = HinhThucThamDu.TRUC_TUYEN
    meeting.khoa_diem_danh = True
    db.session.commit()
    assert _auto(client, meeting.id, mem_h) == "locked"
    meeting.khoa_diem_danh = False
    # Đã báo vắng: không tự chuyển thành có mặt
    p.attendance_status = TrangThaiDiemDanh.VANG_MAT
    db.session.commit()
    assert _auto(client, meeting.id, mem_h) == "not_attending"
    p.attendance_status = TrangThaiDiemDanh.CHUA_DIEM_DANH
    db.session.commit()
    assert _auto(client, meeting.id, mem_h) == "checked_in"


def test_arrival_early_on_time_late(client, make_user):
    from datetime import datetime, timedelta

    meeting, _, _, (member, _), _ = _setup(client, make_user)
    p = get_participant(meeting.id, member["id"])
    start = datetime(2026, 8, 20, 9, 0)
    meeting.thoi_gian_bat_dau = start
    meeting.bat_dau_thuc_te = start
    p.attendance_status = TrangThaiDiemDanh.CO_MAT

    def at(minutes):
        p.checked_in_at = start + timedelta(minutes=minutes)
        db.session.commit()
        return p.arrival()

    assert at(-12) == ("SOM", 12)
    assert at(0) == ("DUNG_GIO", 0)
    assert at(5) == ("DUNG_GIO", 0)  # trong 5 phút du di
    assert at(12) == ("TRE", 12)
    # Họp bắt đầu muộn 15 phút: đến lúc 09:12 vẫn đúng giờ, đến 09:30 trễ 15 phút tính từ lúc bắt đầu thật
    meeting.bat_dau_thuc_te = start + timedelta(minutes=15)
    assert at(12) == ("DUNG_GIO", 0)
    assert at(30) == ("TRE", 15)
    # Cuộc họp cũ đã kết thúc không có lúc bắt đầu thật: không kết luận
    meeting.bat_dau_thuc_te = None
    meeting.trang_thai = "DA_KET_THUC"
    assert at(30) == (None, None)
    # Chưa có mặt thì không có giờ đến
    p.attendance_status = TrangThaiDiemDanh.VANG_MAT
    assert p.arrival() == (None, None)


def test_scanning_pass_of_another_meeting_names_it_without_showing_id(client, make_user):
    meeting, (_, sec_h), _, (member, _), _ = _setup(client, make_user)
    mark_in_progress(meeting)
    other = client.post(
        "/api/v1/meetings",
        json={"tieu_de": "Họp khác", "thoi_gian_bat_dau": "2026-08-21T09:00:00", "chu_tri_user_id": member["id"]},
        headers=sec_h,
    ).get_json()["data"]
    resp = _scan(client, meeting.id, create_pass_token(other["id"], member["id"]), sec_h)
    assert resp.status_code >= 400
    message = resp.get_json()["message"]
    assert '"Họp khác"' in message
    assert "#" not in message
