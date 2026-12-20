"""Kho tệp Amazon S3 — chỉ dùng khi khai S3_BUCKET (bản chạy trên AWS). Để trống thì tệp nằm hẳn trên đĩa như cũ.

Cách làm: đĩa của máy chủ (UPLOAD_DIR) chỉ là chỗ để tạm, S3 là nơi giữ tệp lâu dài.
- Lưu: ghi xuống đĩa rồi đẩy lên S3. Đẩy không được thì coi như lưu hỏng, báo lỗi cho người dùng.
- Đọc: đĩa có sẵn thì dùng ngay, chưa có (máy chủ vừa được thay bản mới) thì kéo từ S3 về một lần.
- Xoá: xoá cả hai nơi.
shortcut: đĩa tạm không tự dọn, đầy 20 GB (mức mặc định của Fargate) là không lưu được nữa cho tới lần triển khai sau;
khi dùng lâu dài thì thêm việc dọn tệp lâu không mở.
Khoá trên S3 chính là đường dẫn tương đối đang lưu trong CSDL, nên không phải đổi dữ liệu.

Quyền truy cập lấy từ vai trò IAM gắn cho máy chủ, không có khoá nào nằm trong mã nguồn hay .env."""

import mimetypes
import os
import uuid

from app.helpers.logger import setup_logger
from config import Config

logger = setup_logger()
_client = None


def enabled():
    return bool(Config.S3_BUCKET)


def client():
    global _client
    if _client is None:
        import boto3  # import muộn: bản chạy trên đĩa không cần tới

        _client = boto3.client("s3", region_name=Config.S3_REGION or None)
    return _client


def key_of(relative_path):
    return relative_path.replace("\\", "/").lstrip("/")


def upload(absolute_path, relative_path):
    mime = mimetypes.guess_type(relative_path)[0] or "application/octet-stream"
    client().upload_file(absolute_path, Config.S3_BUCKET, key_of(relative_path), ExtraArgs={"ContentType": mime})


def download(relative_path, absolute_path):
    """Kéo tệp về đĩa. Trên S3 cũng không có thì thôi, nơi gọi tự báo không tìm thấy tệp."""
    os.makedirs(os.path.dirname(absolute_path), exist_ok=True)
    tmp = f"{absolute_path}.{uuid.uuid4().hex}.part"  # hai người mở cùng lúc không ghi đè nửa chừng lên nhau
    try:
        client().download_file(Config.S3_BUCKET, key_of(relative_path), tmp)
        os.replace(tmp, absolute_path)
    except Exception as e:
        if os.path.exists(tmp):
            os.remove(tmp)
        code = str(getattr(e, "response", {}).get("Error", {}).get("Code", ""))
        if code not in ("404", "NoSuchKey", "NotFound"):
            logger.error(f"S3: không tải được {relative_path}: {e}")
            raise


def delete(relative_path):
    """Bản ghi trong CSDL đã xoá rồi nên lỗi ở đây chỉ ghi nhật ký, không chặn người dùng."""
    try:
        client().delete_object(Bucket=Config.S3_BUCKET, Key=key_of(relative_path))
    except Exception as e:
        logger.error(f"S3: không xoá được {relative_path}: {e}")


def usage():
    """(tổng dung lượng byte, số tệp) đang có trên S3."""
    used = files = 0
    for page in client().get_paginator("list_objects_v2").paginate(Bucket=Config.S3_BUCKET):
        for obj in page.get("Contents", []):
            used += obj["Size"]
            files += 1
    return used, files
