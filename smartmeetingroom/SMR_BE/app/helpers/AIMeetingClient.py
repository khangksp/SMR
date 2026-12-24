"""HTTP client tới 2 dịch vụ trong hệ sinh thái CĐS của trường (CHỈ tiêu thụ API sẵn có):

- AI Meeting = STT_pipeline (FastAPI, GPU): `POST /api/meeting/utterance` nhận 1 lượt nói kèm tên
  người nói (không diarization vì đã biết ai nói), `GET /api/meeting/{id}/export?format=txt|docx`
  ghép transcript cả cuộc họp / sinh biên bản .docx.
- Chatbot/BCTM = chatbotGV (Django): `GET /api/meeting-minutes/by-event/{id}/` tự kéo biên bản từ
  STT về, cắt đoạn, gợi ý người; BCTM chốt RACI → `raci_data` (giao việc). SMR chỉ ĐỌC kết quả.

Mọi hàm ném AIMeetingError (có http_status) khi dịch vụ lỗi/không tới được; caller quyết định
hiển thị gì. Chỉ export_transcript tự gọi lại, và chỉ khi cổng bên AI Meeting hết giờ chờ (504)."""

import json
import time

import requests

from app.helpers.logger import setup_logger
from config import Config

logger = setup_logger()


class AIMeetingError(Exception):
    def __init__(self, message, http_status=502):
        super().__init__(message)
        self.http_status = http_status


def _unreachable(service, exc):
    """Lỗi kết nối: chi tiết của requests chứa nguyên host/URL của dịch vụ nội bộ — chỉ ghi log, còn
    thông báo trả ra cho người dùng (và lưu vào bản ghi) thì chung chung để không lộ địa chỉ."""
    logger.warning(f"Không gọi được {service}: {exc}")
    return AIMeetingError(f"Không kết nối được {service}. Vui lòng thử lại sau.", 502)


def _bad_status(service, resp):
    logger.warning(f"{service} trả lỗi {resp.status_code}: {(resp.text or '').strip()[:200]}")
    return AIMeetingError(f"{service} đang gặp sự cố (mã {resp.status_code}). Vui lòng thử lại sau.", 502)


def is_enabled():
    return bool(Config.AI_MEETING_STT_URL)


def _key_headers():
    """Khoá gọi AI Meeting; để trống thì không gửi (AI Meeting chưa bật kiểm tra khoá)."""
    return {"X-API-Key": Config.AI_MEETING_API_KEY} if Config.AI_MEETING_API_KEY else {}


def _check_enabled():
    if not is_enabled():
        raise AIMeetingError("Tích hợp AI Meeting đang tắt.", 503)


def _parse_json_with_heartbeat(text):
    """STT stream khoảng trắng "nhịp tim" trước JSON để giữ kết nối qua proxy → strip rồi parse."""
    return json.loads((text or "").strip())


# ---------------------------------------------------------------- AI Meeting (STT)
def send_utterance(ai_meeting_id, file_path, filename, ho_va_ten, chuc_danh=None, mime="audio/mp4", event=None):
    """Gửi 1 file ghi âm như 1 lượt nói của `ho_va_ten`. Trả về dict {text, record_id, num_segments}.
    `event` (người dự, nơi họp, giờ họp) để AI Meeting ghi đúng tên người và soạn dần biên bản trong lúc họp."""
    _check_enabled()
    url = f"{Config.AI_MEETING_STT_URL}/api/meeting/utterance"
    data = {"ID_cuoc_hop": str(ai_meeting_id), "ho_va_ten": ho_va_ten, "ten_file": filename}
    if chuc_danh:
        data["chuc_danh"] = chuc_danh
    if event:
        data["su_kien"] = json.dumps(event, ensure_ascii=False)
    try:
        with open(file_path, "rb") as fh:
            resp = requests.post(
                url,
                data=data,
                files={"file": (filename, fh, mime)},
                headers=_key_headers(),
                timeout=(20, Config.AI_STT_TIMEOUT),
            )
    except requests.exceptions.Timeout:
        raise AIMeetingError(f"AI Meeting phản hồi quá lâu (>{Config.AI_STT_TIMEOUT}s).", 504)
    except requests.exceptions.RequestException as e:
        raise _unreachable("AI Meeting", e)
    if resp.status_code != 200:
        raise _bad_status("AI Meeting", resp)
    try:
        body = _parse_json_with_heartbeat(resp.text)
    except ValueError:
        raise AIMeetingError("AI Meeting trả dữ liệu không phải JSON.", 502)
    if not body.get("success"):
        raise AIMeetingError(body.get("error") or "AI Meeting xử lý lượt nói thất bại.", 502)
    return {
        "text": body.get("text") or "",
        "record_id": body.get("record_id"),
        "num_segments": body.get("num_segments"),
    }


def get_meeting_summary(ai_meeting_id):
    """Thông tin cuộc họp bên STT (số lượt nói, người nói...) — None nếu STT chưa có gì."""
    _check_enabled()
    try:
        resp = requests.get(f"{Config.AI_MEETING_STT_URL}/api/meetings", headers=_key_headers(), timeout=30)
    except requests.exceptions.RequestException as e:
        raise _unreachable("AI Meeting", e)
    if resp.status_code != 200:
        raise _bad_status("AI Meeting", resp)
    for m in resp.json().get("meetings") or []:
        if str(m.get("id_cuoc_hop")) == str(ai_meeting_id):
            return m
    return None


def export_transcript(ai_meeting_id, fmt="txt", repair=True, event=None):
    """Transcript cả cuộc họp: fmt=txt → str; fmt=docx → bytes biên bản (có thể mất vài phút).
    `event`: xem send_utterance; gửi bằng POST, AI Meeting bản cũ chưa nhận (405) thì gọi GET như trước.
    404 bên STT (chưa có lượt nói nào) → AIMeetingError 404."""
    _check_enabled()
    url = f"{Config.AI_MEETING_STT_URL}/api/meeting/{ai_meeting_id}/export"
    deadline = time.monotonic() + Config.AI_STT_TIMEOUT
    try:
        while True:
            options = {
                "params": {"format": fmt, "repair": "true" if repair else "false"},
                "headers": _key_headers(),
                "timeout": (20, Config.AI_STT_TIMEOUT),
            }
            resp = requests.post(url, json=event, **options) if event else requests.get(url, **options)
            if resp.status_code == 405 and event:
                event = None
                continue
            # 504: cổng trước AI Meeting hết giờ chờ nhưng bên trong vẫn soạn tiếp và nhớ phần đã xong → gọi lại là lấy được.
            if resp.status_code != 504 or time.monotonic() > deadline:
                break
            time.sleep(2)
    except requests.exceptions.Timeout:
        raise AIMeetingError(f"AI Meeting phản hồi quá lâu (>{Config.AI_STT_TIMEOUT}s).", 504)
    except requests.exceptions.RequestException as e:
        raise _unreachable("AI Meeting", e)
    if resp.status_code == 404:
        raise AIMeetingError("AI Meeting chưa có lượt nói nào cho cuộc họp này.", 404)
    if resp.status_code != 200:
        raise _bad_status("AI Meeting", resp)
    if fmt == "docx":
        return resp.content
    resp.encoding = "utf-8"
    return resp.text


# ---------------------------------------------------------------- Chatbot / BCTM
def get_bctm_minutes(ai_meeting_id):
    """Biên bản đã cắt đoạn + RACI (nếu BCTM đã chốt) theo mã sự kiện. Lần đầu gọi, chatbot tự kéo
    biên bản .docx từ STT về nên có thể chậm ~1–2 phút. 404 → STT chưa có nội dung."""
    _check_enabled()
    url = f"{Config.AI_CHATBOT_URL}/api/meeting-minutes/by-event/{ai_meeting_id}/"
    try:
        resp = requests.get(url, timeout=(20, Config.AI_STT_TIMEOUT))
    except requests.exceptions.Timeout:
        raise AIMeetingError("Chatbot/BCTM phản hồi quá lâu.", 504)
    except requests.exceptions.RequestException as e:
        raise _unreachable("Chatbot/BCTM", e)
    if resp.status_code == 404:
        raise AIMeetingError("BCTM chưa có biên bản cho cuộc họp này (AI Meeting chưa có lượt nói).", 404)
    if resp.status_code != 200:
        raise _bad_status("Chatbot/BCTM", resp)
    return resp.json()
