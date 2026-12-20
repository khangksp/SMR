import os
import shutil
import uuid

from flask import send_from_directory
from werkzeug.utils import secure_filename

from app.helpers import S3Storage
from app.helpers.errors import AppError, ErrorCode
from config import Config

# Đuôi file cho phép theo loại nội dung (subfolder) — trước đây nhận mọi file (kể cả .exe/.sh).
# Kiểm tra theo đuôi tên file gốc do client gửi; MIME của multipart do client tự khai nên không tin.
_DOC_EXTS = {"pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "odt", "png", "jpg", "jpeg"}
_AUDIO_EXTS = {"mp3", "m4a", "wav", "aac", "ogg", "webm", "mp4", "opus", "3gp", "amr"}
ALLOWED_EXTENSIONS = {
    "documents": _DOC_EXTS,
    "agenda": _DOC_EXTS,
    "feedback": _DOC_EXTS,
    "minutes": _DOC_EXTS,
    "recordings": _AUDIO_EXTS,
    "tasks": {"png", "jpg", "jpeg", "webp", "heic", "heif"},  # ảnh minh chứng công việc
}


def _assert_allowed(filename, subfolder):
    allowed = ALLOWED_EXTENSIONS.get(subfolder)
    if allowed is None:
        return
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in allowed:
        raise AppError(
            ErrorCode.VALIDATION_ERROR,
            f"Loại file .{ext or '?'} không được hỗ trợ. Chỉ chấp nhận: {', '.join(sorted(allowed))}.",
        )


def save_file(meeting_id, file_storage, subfolder="documents"):
    """Lưu 1 werkzeug FileStorage lên đĩa (và lên S3 nếu có khai S3_BUCKET), trả về path tương đối để lưu vào DB.
    Từ chối đuôi file ngoài ALLOWED_EXTENSIONS của subfolder tương ứng."""
    if not file_storage or not file_storage.filename:
        raise ValueError("File không hợp lệ.")

    _assert_allowed(file_storage.filename, subfolder)
    filename = secure_filename(file_storage.filename)
    unique_name = f"{uuid.uuid4().hex}_{filename}"

    relative_dir = os.path.join(str(meeting_id), subfolder)
    absolute_dir = os.path.join(Config.UPLOAD_DIR, relative_dir)
    os.makedirs(absolute_dir, exist_ok=True)

    relative_path = os.path.join(relative_dir, unique_name)
    file_storage.save(os.path.join(Config.UPLOAD_DIR, relative_path))
    _push(relative_path)

    return relative_path.replace("\\", "/")


def _push(relative_path):
    """Đẩy tệp vừa ghi lên S3. Không đẩy được thì bỏ luôn bản trên đĩa và báo lỗi — tránh CSDL trỏ tới tệp sẽ mất."""
    if not S3Storage.enabled():
        return
    path = os.path.join(Config.UPLOAD_DIR, relative_path)
    try:
        S3Storage.upload(path, relative_path)
    except Exception:
        os.remove(path)
        raise


def copy_file(src_relative_path, owner_dir, subfolder="documents", filename=None):
    """Chép một file đã lưu sang chỗ khác (vd. kho tài liệu cá nhân ↔ tài liệu cuộc họp), tên mới có tiền tố
    uuid như save_file. `owner_dir` là thư mục cấp 1 (mã cuộc họp, hoặc "_personal/<user_id>"). Trả path
    tương đối của bản chép."""
    src = get_absolute_path(src_relative_path)
    if not os.path.isfile(src):
        raise ValueError("Không tìm thấy file trên máy chủ.")
    name = secure_filename(filename or display_filename(src_relative_path)) or "tai-lieu"
    _assert_allowed(name, subfolder)
    relative_dir = os.path.join(str(owner_dir), subfolder)
    os.makedirs(os.path.join(Config.UPLOAD_DIR, relative_dir), exist_ok=True)
    relative_path = os.path.join(relative_dir, f"{uuid.uuid4().hex}_{name}")
    shutil.copyfile(src, os.path.join(Config.UPLOAD_DIR, relative_path))
    _push(relative_path)
    return relative_path.replace("\\", "/")


def remove_file(relative_path):
    """Xoá file đã lưu; không còn hoặc đang bị giữ (Windows) thì bỏ qua — bản ghi đã xoá là đủ, file sót lại
    không ai truy cập được nữa. Không bao giờ ra ngoài UPLOAD_DIR."""
    if not relative_path:
        return
    root = os.path.realpath(Config.UPLOAD_DIR)
    path = os.path.realpath(os.path.join(root, relative_path))
    if not path.startswith(root + os.sep):
        return
    try:
        os.remove(path)
    except OSError:
        pass
    if S3Storage.enabled():
        S3Storage.delete(relative_path)


def get_absolute_path(relative_path):
    """Đường dẫn trên đĩa của tệp đã lưu. Có dùng S3 mà đĩa chưa có tệp thì kéo về trước."""
    path = os.path.join(Config.UPLOAD_DIR, relative_path)
    if S3Storage.enabled() and not os.path.isfile(path):
        S3Storage.download(relative_path, path)
    return path


def send_upload(relative_path, **kwargs):
    """Trả tệp đã lưu cho trình duyệt; không còn tệp thì ném NotFound như send_from_directory."""
    get_absolute_path(relative_path)
    return send_from_directory(Config.UPLOAD_DIR, relative_path, **kwargs)


def display_filename(relative_path):
    """Bỏ tiền tố uuid4().hex + '_' (xem save_file()) để trả tên file gốc, dễ đọc hơn khi tải về."""
    name = os.path.basename(relative_path)
    prefix, sep, rest = name.partition("_")
    if sep and len(prefix) == 32 and all(c in "0123456789abcdef" for c in prefix):
        return rest
    return name
