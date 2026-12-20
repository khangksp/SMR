"""Kho tài liệu cá nhân.

Mỗi người có một kho riêng, chỉ chính họ xem được — quản trị viên cũng không (không có API nào cho người khác
đọc, nhật ký hệ thống cũng không ghi tên file). Dùng để:
- giữ sẵn tài liệu hay dùng (quy chế, mẫu biểu, báo cáo định kỳ...) rồi Thư ký đưa vào cuộc họp khi cần
  (documents.attach_personal_document — file được CHÉP sang cuộc họp, xoá ở kho không ảnh hưởng cuộc họp);
- lưu tài liệu của một cuộc họp về kho để đọc lại sau, kể cả khi đã không còn trong cuộc họp đó.

File ở UPLOAD_DIR/_personal/<user_id>/documents/. Giới hạn tổng dung lượng mỗi người: PERSONAL_DOCS_QUOTA_MB.
"""

import os
from datetime import datetime, timezone

from sqlalchemy import func, or_

from app.helpers.FileStorageHelper import copy_file, display_filename, remove_file, save_file
from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.Meeting import Meeting
from app.models.PersonalDocument import PersonalDocument
from config import Config

TITLE_MAX = 300
IMAGE_EXTS = {"png", "jpg", "jpeg"}


def _owner_dir(user_id):
    return f"_personal/{int(user_id)}"


def quota_bytes():
    return max(1, Config.PERSONAL_DOCS_QUOTA_MB) * 1024 * 1024


def used_bytes(user_id):
    return int(
        db.session.query(func.coalesce(func.sum(PersonalDocument.kich_thuoc), 0))
        .filter(PersonalDocument.user_id == user_id)
        .scalar()
        or 0
    )


def _size(relative_path):
    try:
        return os.path.getsize(os.path.join(Config.UPLOAD_DIR, relative_path))
    except OSError:
        return 0


def _clean_title(value, fallback):
    title = " ".join(str(value or "").split())[:TITLE_MAX]
    return title or fallback[:TITLE_MAX]


def _stem(filename):
    return os.path.splitext(filename)[0].replace("_", " ").strip() or filename


def _store(user_id, file_path, ten_file, tieu_de, nguon_meeting_id=None):
    """Ghi bản ghi cho một file đã nằm trong kho; vượt hạn mức thì xoá file vừa chép và báo lỗi."""
    size = _size(file_path)
    if used_bytes(user_id) + size > quota_bytes():
        remove_file(file_path)
        raise AppError(
            ErrorCode.VALIDATION_ERROR,
            f"Kho tài liệu của bạn đã gần đầy (tối đa {Config.PERSONAL_DOCS_QUOTA_MB} MB). Xoá bớt tài liệu cũ rồi thử lại.",
        )
    doc = PersonalDocument(
        user_id=user_id,
        tieu_de=tieu_de,
        ten_file=ten_file[:255],
        file_path=file_path,
        kich_thuoc=size,
        nguon_meeting_id=nguon_meeting_id,
    )
    try:
        db.session.add(doc)
        db.session.commit()
    except Exception:
        db.session.rollback()
        remove_file(file_path)
        raise
    return doc


def _serialize(docs):
    """to_dict + tên cuộc họp nguồn (nếu lưu về từ cuộc họp)."""
    ids = {d.nguon_meeting_id for d in docs if d.nguon_meeting_id}
    titles = dict(db.session.query(Meeting.id, Meeting.tieu_de).filter(Meeting.id.in_(ids)).all()) if ids else {}
    out = []
    for d in docs:
        row = d.to_dict()
        if d.nguon_meeting_id:
            row["nguon_meeting_title"] = titles.get(d.nguon_meeting_id)
        out.append(row)
    return out


def list_docs(user_id, q=None):
    query = PersonalDocument.query.filter_by(user_id=user_id)
    q = (q or "").strip()
    if q:
        like = f"%{q}%"
        query = query.filter(or_(PersonalDocument.tieu_de.ilike(like), PersonalDocument.ten_file.ilike(like)))
    docs = query.order_by(PersonalDocument.created_at.desc(), PersonalDocument.id.desc()).all()
    return {"items": _serialize(docs), "da_dung": used_bytes(user_id), "gioi_han": quota_bytes()}


def get_doc(user_id, doc_id):
    doc = PersonalDocument.query.filter_by(id=doc_id, user_id=user_id).first()
    if not doc:  # của người khác cũng báo "không tìm thấy", không lộ là có tồn tại
        raise AppError(ErrorCode.NOT_FOUND, "Không tìm thấy tài liệu trong kho của bạn.")
    return doc


def upload(user_id, form, file_storage):
    if not file_storage or not file_storage.filename:
        raise ValueError("Chưa chọn file.")
    file_path = save_file(_owner_dir(user_id), file_storage, subfolder="documents")
    # Tên hiển thị / tải về giữ nguyên tên gốc (có dấu tiếng Việt); file trên đĩa dùng tên đã lọc (save_file)
    original = os.path.basename(str(file_storage.filename).replace("\\", "/")).strip()
    ten_file = original[:255] if "." in original else display_filename(file_path)
    doc = _store(user_id, file_path, ten_file, _clean_title(form.get("tieu_de"), _stem(ten_file)))
    return _serialize([doc])[0]


def rename(user_id, doc_id, data):
    doc = get_doc(user_id, doc_id)
    title = " ".join(str((data or {}).get("tieu_de") or "").split())
    if not title:
        raise ValueError("Tên tài liệu không được để trống.")
    if len(title) > TITLE_MAX:
        raise ValueError(f"Tên tài liệu tối đa {TITLE_MAX} ký tự.")
    doc.tieu_de = title
    doc.updated_at = datetime.now(timezone.utc)
    db.session.commit()
    return _serialize([doc])[0]


def delete(user_id, doc_id):
    doc = get_doc(user_id, doc_id)
    path, cache = doc.file_path, preview_cache_name(doc)
    db.session.delete(doc)
    db.session.commit()
    remove_file(path)
    remove_file(f"_preview/{cache}.pdf")
    return {"id": doc_id}


def preview_cache_name(doc):
    return f"personal_{doc.id}"


def is_image(doc):
    return doc.ten_file.rsplit(".", 1)[-1].lower() in IMAGE_EXTS if "." in doc.ten_file else False


def save_from_meeting(user_id, data):
    """Lưu một tài liệu cuộc họp (bản hiện hành) về kho — ai xem/tải được tài liệu đó thì lưu được."""
    from app.services.document import get_document_for_user  # import muộn: tránh vòng import

    data = data or {}
    try:
        meeting_id, document_id = int(data.get("meeting_id")), int(data.get("document_id"))
    except (TypeError, ValueError):
        raise ValueError("Thiếu meeting_id / document_id.")
    document = get_document_for_user(meeting_id, document_id, user_id)
    ten_file = display_filename(document.file_path)
    file_path = copy_file(document.file_path, _owner_dir(user_id), "documents", ten_file)
    doc = _store(
        user_id,
        file_path,
        ten_file,
        _clean_title(document.tieu_de, _stem(ten_file)),
        nguon_meeting_id=meeting_id,
    )
    return _serialize([doc])[0]
