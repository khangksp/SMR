"""Tích hợp AI Meeting (STT) + Chatbot/BCTM — mock HTTP (requests) để test không gọi server thật."""

import io
import json

import pytest

from app.extensions import socketio
from app.helpers import AIMeetingClient
from app.models import db
from app.models.MeetingRecording import MeetingRecording
from app.models.enums import TrangThaiSTT
from tests.helpers import mark_in_progress


class _Resp:
    def __init__(self, status_code=200, text="", content=b"", json_data=None):
        self.status_code = status_code
        self.text = text
        self.content = content
        self._json = json_data
        self.encoding = None

    def json(self):
        return self._json


@pytest.fixture()
def meeting(client, make_user):
    secretary, sec_headers = make_user("thuky_ai@example.com", "Thư Ký AI")
    chair, chair_headers = make_user("chutri_ai@example.com")
    resp = client.post(
        "/api/v1/meetings",
        json={"tieu_de": "Họp AI", "thoi_gian_bat_dau": "2026-08-20T09:00:00", "chu_tri_user_id": chair["id"]},
        headers=sec_headers,
    )
    meeting_id = resp.get_json()["data"]["id"]
    from app.models.Meeting import Meeting

    mark_in_progress(db.session.get(Meeting, meeting_id))
    return {"id": meeting_id, "sec": sec_headers, "chair": chair_headers, "secretary": secretary}


def _run_background_inline(monkeypatch):
    """Chạy background task ngay lập tức (đồng bộ) để test đọc được kết quả."""
    monkeypatch.setattr(socketio, "start_background_task", lambda fn, *a, **kw: fn(*a, **kw))


def test_meeting_exposes_ai_meeting_id_default_and_custom(client, meeting):
    resp = client.get(f"/api/v1/meetings/{meeting['id']}", headers=meeting["sec"])
    assert resp.get_json()["data"]["ai_meeting_id"] == f"SMR-{meeting['id']}"

    # thư ký gắn mã sự kiện CBGV → STT/BCTM dùng mã đó (không được sửa khi đã kết thúc, nên set
    # trực tiếp qua model để test to_dict; luồng PUT test bằng meeting còn chuẩn bị bên dưới)
    from app.models.Meeting import Meeting

    m = db.session.get(Meeting, meeting["id"])
    m.ai_meeting_id = "300"
    db.session.commit()
    resp = client.get(f"/api/v1/meetings/{meeting['id']}", headers=meeting["sec"])
    assert resp.get_json()["data"]["ai_meeting_id"] == "300"


def test_upload_recording_queues_stt_and_stores_transcript(client, meeting, monkeypatch):
    _run_background_inline(monkeypatch)
    calls = {}

    def fake_post(url, data=None, files=None, headers=None, timeout=None):
        calls["url"] = url
        calls["data"] = data
        calls["headers"] = headers
        calls["filename"] = files["file"][0]
        calls["event"] = json.loads(data["su_kien"])
        return _Resp(200, text='   \n {"success": true, "text": "Xin chào cả nhà", "record_id": 77, "num_segments": 2}')

    monkeypatch.setattr(AIMeetingClient.requests, "post", fake_post)
    monkeypatch.setattr(AIMeetingClient.Config, "AI_MEETING_API_KEY", "khoa-thu")

    resp = client.post(
        f"/api/v1/meetings/{meeting['id']}/recordings",
        data={"file": (io.BytesIO(b"\x00" * 100), "ghi-am.m4a"), "thoi_luong_giay": "5"},
        headers=meeting["sec"],
        content_type="multipart/form-data",
    )
    assert resp.status_code == 201
    rec_id = resp.get_json()["data"]["id"]

    rec = db.session.get(MeetingRecording, rec_id)
    assert rec.stt_status == TrangThaiSTT.HOAN_THANH
    assert rec.transcript == "Xin chào cả nhà"
    assert rec.stt_record_id == 77
    assert calls["url"].endswith("/api/meeting/utterance")
    assert calls["headers"] == {"X-API-Key": "khoa-thu"}
    assert calls["data"]["ID_cuoc_hop"] == f"SMR-{meeting['id']}"
    assert calls["data"]["ho_va_ten"] == "Thư Ký AI"  # người ghi = người nói
    assert calls["filename"] == "ghi-am.m4a"
    assert {p["ho_va_ten"] for p in calls["event"]["danh_sach_tham_gia"]} >= {"Thư Ký AI"}

    listed = client.get(f"/api/v1/meetings/{meeting['id']}/recordings", headers=meeting["chair"]).get_json()["data"]
    assert listed[0]["stt_status"] == "HOAN_THANH" and listed[0]["transcript"] == "Xin chào cả nhà"


def test_stt_failure_marks_recording_and_retranscribe_works(client, meeting, monkeypatch):
    _run_background_inline(monkeypatch)
    attempts = {"n": 0}

    def fake_post(url, data=None, files=None, headers=None, timeout=None):
        attempts["n"] += 1
        if attempts["n"] == 1:
            return _Resp(503, text="Máy chủ STT chưa sẵn sàng")
        return _Resp(200, text='{"success": true, "text": "Lần hai OK", "record_id": 1}')

    monkeypatch.setattr(AIMeetingClient.requests, "post", fake_post)
    resp = client.post(
        f"/api/v1/meetings/{meeting['id']}/recordings",
        data={"file": (io.BytesIO(b"\x00" * 10), "a.mp3")},
        headers=meeting["sec"],
        content_type="multipart/form-data",
    )
    rec_id = resp.get_json()["data"]["id"]
    rec = db.session.get(MeetingRecording, rec_id)
    assert rec.stt_status == TrangThaiSTT.LOI and "503" in rec.stt_error

    resp = client.post(f"/api/v1/meetings/{meeting['id']}/recordings/{rec_id}/transcribe", headers=meeting["chair"])
    assert resp.status_code == 202
    db.session.refresh(rec)
    assert rec.stt_status == TrangThaiSTT.HOAN_THANH and rec.transcript == "Lần hai OK"


def test_recording_without_speech_is_error_not_done(client, meeting, monkeypatch):
    _run_background_inline(monkeypatch)
    monkeypatch.setattr(
        AIMeetingClient.requests, "post", lambda *a, **k: _Resp(200, text='{"success": true, "text": " ", "record_id": 9}')
    )
    resp = client.post(
        f"/api/v1/meetings/{meeting['id']}/recordings",
        data={"file": (io.BytesIO(b"\x00" * 10), "im-lang.m4a")},
        headers=meeting["sec"],
        content_type="multipart/form-data",
    )
    rec = db.session.get(MeetingRecording, resp.get_json()["data"]["id"])
    assert rec.stt_status == TrangThaiSTT.LOI and "Không nghe ra lời nói" in rec.stt_error


def test_upload_when_integration_disabled_marks_tat(client, meeting, monkeypatch):
    monkeypatch.setattr(AIMeetingClient.Config, "AI_MEETING_STT_URL", "")
    resp = client.post(
        f"/api/v1/meetings/{meeting['id']}/recordings",
        data={"file": (io.BytesIO(b"\x00" * 10), "a.wav")},
        headers=meeting["sec"],
        content_type="multipart/form-data",
    )
    assert resp.status_code == 201
    assert resp.get_json()["data"]["stt_status"] == "TAT"


def test_ai_minutes_draft_fills_transcript_and_docx(client, meeting, monkeypatch):
    def fake_get(url, params=None, headers=None, timeout=None, json=None):
        assert [p["ho_va_ten"] for p in json["danh_sach_tham_gia"]][1] == "Thư Ký AI"  # đủ người dự, chủ trì đứng đầu
        assert json["ngay_dien_ra"] and json["thu_ky"] == "Thư Ký AI" and json["chu_tri"] and len(json["danh_sach_tham_gia"]) == 2
        if url.endswith("/export") and params["format"] == "txt":
            return _Resp(200, text="[Thư Ký AI]: Nội dung họp...")
        if url.endswith("/export") and params["format"] == "docx":
            return _Resp(200, content=b"PK\x03\x04docx")
        return _Resp(404, text="not found")

    monkeypatch.setattr(AIMeetingClient.requests, "post", fake_get)

    # thành viên thường không được tạo
    resp = client.post(f"/api/v1/meetings/{meeting['id']}/ai/minutes-draft", headers=meeting["chair"])
    assert resp.status_code == 403

    resp = client.post(f"/api/v1/meetings/{meeting['id']}/ai/minutes-draft", headers=meeting["sec"])
    assert resp.status_code == 200, resp.get_json()
    data = resp.get_json()["data"]
    assert data["noi_dung_chinh"].startswith("[Thư Ký AI]")
    assert data["file_path"].endswith(".docx")
    assert data["ai_docx_error"] is None

    # gửi duyệt rồi thì không ghi đè được nữa
    client.post(f"/api/v1/meetings/{meeting['id']}/minutes/submit", headers=meeting["sec"])
    resp = client.post(f"/api/v1/meetings/{meeting['id']}/ai/minutes-draft", headers=meeting["sec"])
    assert resp.status_code == 400 and resp.get_json()["code"] == "INVALID_STATE"


def test_export_asks_again_when_ai_gateway_times_out(monkeypatch):
    replies = [_Resp(504, text="gateway"), _Resp(504, text="gateway"), _Resp(200, text="[An]: xin chào")]
    monkeypatch.setattr(AIMeetingClient.requests, "get", lambda *a, **k: replies.pop(0))
    monkeypatch.setattr(AIMeetingClient.time, "sleep", lambda _s: None)
    assert AIMeetingClient.export_transcript("SMR-1") == "[An]: xin chào" and not replies


def test_export_falls_back_to_get_on_older_ai_meeting(monkeypatch):
    monkeypatch.setattr(AIMeetingClient.requests, "post", lambda *a, **k: _Resp(405, text="Method Not Allowed"))
    monkeypatch.setattr(AIMeetingClient.requests, "get", lambda *a, **k: _Resp(200, text="[An]: xin chào"))
    assert AIMeetingClient.export_transcript("SMR-1", event={"dia_diem": "A1"}) == "[An]: xin chào"


def test_minutes_are_prepared_once_meeting_ended_and_all_recordings_are_text(client, meeting, monkeypatch):
    _run_background_inline(monkeypatch)
    asked = []

    def fake_post(url, data=None, json=None, **kw):
        if url.endswith("/utterance"):
            return _Resp(200, text='{"success": true, "text": "Xin chào", "record_id": 1}')
        asked.append((kw["params"]["format"], json["danh_sach_tham_gia"]))
        return _Resp(200, content=b"PK docx")

    monkeypatch.setattr(AIMeetingClient.requests, "post", fake_post)

    def upload():
        return client.post(
            f"/api/v1/meetings/{meeting['id']}/recordings",
            data={"file": (io.BytesIO(b"\x00" * 10), "a.m4a")},
            headers=meeting["sec"],
            content_type="multipart/form-data",
        ).get_json()["data"]["id"]

    rec_id = upload()
    assert not asked  # đang họp thì chưa soạn
    rec = db.session.get(MeetingRecording, rec_id)
    rec.stt_status = TrangThaiSTT.DANG_XU_LY
    db.session.commit()
    assert client.post(f"/api/v1/meetings/{meeting['id']}/end", headers=meeting["sec"]).status_code == 200
    assert not asked  # còn bản ghi chưa thành chữ
    rec.stt_status = TrangThaiSTT.LOI
    db.session.commit()
    client.post(f"/api/v1/meetings/{meeting['id']}/recordings/{rec_id}/transcribe", headers=meeting["sec"])
    assert [f for f, _ in asked] == ["docx"] and len(asked[0][1]) == 2


def test_ai_minutes_draft_when_stt_has_nothing_returns_404(client, meeting, monkeypatch):
    monkeypatch.setattr(AIMeetingClient.requests, "post", lambda *a, **k: _Resp(404, text="x"))
    resp = client.post(f"/api/v1/meetings/{meeting['id']}/ai/minutes-draft", headers=meeting["sec"])
    assert resp.status_code == 404


def test_bctm_tasks_normalized(client, meeting, monkeypatch):
    payload = {
        "id": 5, "event_id": f"SMR-{meeting['id']}", "file_name": "Bien_ban.docx", "presiding_member": "A",
        "meeting_date": "29/07/2026", "source": "ai_meeting", "da_chot_raci": True, "raci_result_id": 9,
        "participant_count": 3, "block_count": 2, "updated_at": "29/07/2026 08:10",
        "blocks": [
            {"id": "b1", "section": "III", "text": "Giao Khang làm X", "assignees": [{"ho_va_ten": "Khang"}], "trong_ket_luan": True},
            {"id": "b2", "section": "I", "text": "Mở đầu", "assignees": []},
        ],
        "raci_data": [
            {"id": 1, "cong_viec": "Làm X", "trich_dan": "Giao Khang làm X", "thoi_han": "30/09/2026", "da_giao": False,
             "R": {"ho_va_ten": "Khang", "chuc_vu": "NV", "ma_tai_khoan": "1"}, "A": {"ho_va_ten": ""}, "C": {}, "I": None}
        ],
    }
    monkeypatch.setattr(AIMeetingClient.requests, "get", lambda url, headers=None, timeout=None: _Resp(200, json_data=payload))

    resp = client.get(f"/api/v1/meetings/{meeting['id']}/ai/tasks", headers=meeting["chair"])
    assert resp.status_code == 200
    data = resp.get_json()["data"]
    assert data["da_chot_raci"] is True and data["bctm_minutes_id"] == 5
    assert len(data["tasks"]) == 1
    t = data["tasks"][0]
    assert t["cong_viec"] == "Làm X" and t["R"]["ho_va_ten"] == "Khang" and t["A"] is None and t["I"] is None
    assert [b["id"] for b in data["assigned_blocks"]] == ["b1"]


def test_ai_status_reports_counts_and_stt_summary(client, meeting, monkeypatch):
    summary = {"total": 1, "meetings": [{"id_cuoc_hop": f"SMR-{meeting['id']}", "so_luot_noi": 3, "nguoi_noi": ["A"]}]}
    monkeypatch.setattr(AIMeetingClient.requests, "get", lambda url, headers=None, timeout=None: _Resp(200, json_data=summary))
    resp = client.get(f"/api/v1/meetings/{meeting['id']}/ai/status", headers=meeting["chair"])
    assert resp.status_code == 200
    data = resp.get_json()["data"]
    assert data["enabled"] is True and data["stt_meeting"]["so_luot_noi"] == 3


def test_ai_tab_endpoints_are_for_chair_and_secretary_only(client, make_user, monkeypatch):
    """Thành viên thường không xem được trạng thái/transcript/nhiệm vụ AI (tab AI Meeting chỉ dành cho
    Chủ trì + Thư ký)."""
    monkeypatch.setattr(AIMeetingClient.requests, "get", lambda url, **kw: _Resp(200, json_data={"meetings": []}, text="x"))
    member, member_h = make_user("thanhvien_ai@example.com")
    chair, chair_h = make_user("chutri_ai2@example.com")
    secretary, sec_h = make_user("thuky_ai2@example.com")
    resp = client.post(
        "/api/v1/meetings",
        json={
            "tieu_de": "Họp AI 2",
            "thoi_gian_bat_dau": "2026-08-20T09:00:00",
            "chu_tri_user_id": chair["id"],
            "thu_ky_user_ids": [secretary["id"]],
        },
        headers=member_h,  # người tạo lùi về Thành viên khi đã chỉ định Thư ký
    )
    meeting_id = resp.get_json()["data"]["id"]

    for path in ("status", "transcript", "tasks"):
        url = f"/api/v1/meetings/{meeting_id}/ai/{path}"
        assert client.get(url, headers=member_h).status_code == 403, path
        assert client.get(url, headers=chair_h).status_code != 403, path
        assert client.get(url, headers=sec_h).status_code != 403, path


def test_ai_status_and_errors_do_not_leak_service_address(client, meeting, monkeypatch):
    # status không còn trả địa chỉ STT/chatbot
    monkeypatch.setattr(AIMeetingClient.requests, "get", lambda url, headers=None, timeout=None: _Resp(200, json_data={"meetings": []}))
    data = client.get(f"/api/v1/meetings/{meeting['id']}/ai/status", headers=meeting["chair"]).get_json()["data"]
    assert "stt_url" not in data and "chatbot_url" not in data

    # lỗi kết nối của requests chứa nguyên host → không được lọt ra thông báo trả về
    def boom(url, **kw):
        raise AIMeetingClient.requests.exceptions.ConnectionError(
            "HTTPConnectionPool(host='stt.noibo.example', port=443): Max retries exceeded with url: /api/meetings"
        )

    monkeypatch.setattr(AIMeetingClient.requests, "get", boom)
    data = client.get(f"/api/v1/meetings/{meeting['id']}/ai/status", headers=meeting["chair"]).get_json()["data"]
    assert data["stt_error"] and "noibo" not in data["stt_error"] and "http" not in data["stt_error"].lower()
    resp = client.get(f"/api/v1/meetings/{meeting['id']}/ai/transcript", headers=meeting["chair"])
    assert resp.status_code == 502 and "noibo" not in resp.get_data(as_text=True)
