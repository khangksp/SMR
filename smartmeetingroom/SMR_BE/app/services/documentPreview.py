"""Xem tài liệu cuộc họp NGAY TRONG phiên họp (dạng sách lật trang ở màn Trong cuộc họp) + ai đang đọc.

- Xem trước: PDF gửi thẳng; tài liệu văn bản (.doc/.docx/.odt/.rtf) được chuyển sang PDF một lần bằng
  LibreOffice (cùng cách xuất biên bản, xem minutesExport.docx_to_pdf) rồi lưu sẵn theo phiên bản tài liệu,
  lần sau mở ngay. Định dạng khác (bảng tính, trình chiếu, ảnh...) thì báo để người dùng tải về.
- Ai đang đọc: giữ TRONG BỘ NHỚ (máy chủ chạy 1 tiến trình), mỗi người tự hết hạn sau READ_TTL giây nếu
  trình duyệt không báo lại — tắt trình duyệt giữa chừng thì nhân vật 3D không cầm sách mãi.
"""

import os
import threading
import time

from app.helpers.FileStorageHelper import get_absolute_path
from app.helpers.errors import AppError, ErrorCode
from app.services.meetingParticipant import assert_participant
from config import Config

PREVIEWABLE_TEXT = {".doc", ".docx", ".odt", ".rtf"}
READ_TTL = 90  # giây — trình duyệt báo lại mỗi ~40 giây khi còn mở sách

_convert_locks: dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()


def _ext(path):
    return os.path.splitext(path or "")[1].lower()


def can_preview(file_path):
    return _ext(file_path) == ".pdf" or _ext(file_path) in PREVIEWABLE_TEXT


def pdf_for_file(relative_path, cache_name):
    """Đường dẫn tuyệt đối tới bản PDF để xem của một file đã lưu: PDF gửi thẳng; Word/ODT/RTF chuyển một
    lần rồi lưu sẵn ở UPLOAD_DIR/_preview/<cache_name>.pdf (đổi nội dung file thì phải đổi cache_name)."""
    src = get_absolute_path(relative_path)
    if not os.path.exists(src):
        raise ValueError("Không tìm thấy file trên máy chủ.")
    ext = _ext(relative_path)
    if ext == ".pdf":
        return src
    if ext not in PREVIEWABLE_TEXT:
        raise AppError(
            ErrorCode.VALIDATION_ERROR,
            "Định dạng này chưa xem trực tiếp được — hãy tải về để xem.",
        )

    cache_dir = os.path.join(Config.UPLOAD_DIR, "_preview")
    os.makedirs(cache_dir, exist_ok=True)
    out = os.path.join(cache_dir, f"{cache_name}.pdf")
    if os.path.exists(out):
        return out
    with _locks_guard:
        lock = _convert_locks.setdefault(out, threading.Lock())
    with lock:  # hai người mở cùng lúc thì chỉ chuyển một lần
        if os.path.exists(out):
            return out
        from app.services.minutesExport import docx_to_pdf  # import muộn: chỉ cần khi chuyển

        with open(src, "rb") as f:
            pdf = docx_to_pdf(f.read(), src_ext=ext)
        tmp = out + ".part"
        with open(tmp, "wb") as f:
            f.write(pdf)
        os.replace(tmp, out)
    return out


def preview_pdf_path(document):
    """Bản PDF để xem của tài liệu cuộc họp (PDF gốc hoặc bản đã chuyển, lưu sẵn theo phiên bản)."""
    return pdf_for_file(document.file_path, f"{document.id}_v{document.version}")


# ---------------------------------------------------------------- ai đang đọc tài liệu

READ_MODES = ("doc", "peek")  # doc = đang cầm đọc; peek = hạ tài liệu xuống nhìn quanh phòng

# meeting_id -> {user_id: {"document_id", "mode", "trang", "exp"}}; document_id 0 = tờ "Chương trình họp"
_readers: dict[int, dict[int, dict]] = {}
_readers_guard = threading.Lock()


def _prune(meeting_id, now=None):
    now = now or time.time()
    room = _readers.get(meeting_id, {})
    for uid in [u for u, r in room.items() if r["exp"] < now]:
        room.pop(uid, None)
    return room


def _public(room):
    return [
        {"user_id": uid, "document_id": r["document_id"], "mode": r["mode"], "trang": r["trang"]}
        for uid, r in sorted(room.items())
    ]


def list_readers(meeting_id):
    with _readers_guard:
        return _public(_prune(meeting_id))


def set_reading(meeting_id, user_id, document_id, reading=None, mode="doc", trang=1):
    """Đặt / bỏ trạng thái "đang cầm tài liệu" của một người: tài liệu nào (0 = chương trình họp), đang đọc
    hay đang hạ xuống nhìn quanh (`mode`), đang ở trang mấy (nhân vật 3D lật tới / lật lui theo). `reading`
    None thì suy ra từ `document_id` (API cũ). Trả (danh sách người đang cầm tài liệu, có đổi không)."""
    assert_participant(meeting_id, user_id)
    active = (document_id is not None) if reading is None else bool(reading)
    mode = mode if mode in READ_MODES else "doc"
    try:
        trang = max(1, int(trang or 1))
    except (TypeError, ValueError):
        trang = 1
    with _readers_guard:
        room = _prune(meeting_id)
        before = {u: (r["document_id"], r["mode"], r["trang"]) for u, r in room.items()}
        if active:
            room[user_id] = {
                "document_id": int(document_id or 0),
                "mode": mode,
                "trang": trang,
                "exp": time.time() + READ_TTL,
            }
            _readers[meeting_id] = room
        else:
            room.pop(user_id, None)
        after = {u: (r["document_id"], r["mode"], r["trang"]) for u, r in room.items()}
    return list_readers(meeting_id), before != after
