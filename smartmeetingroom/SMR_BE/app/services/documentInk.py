"""Nét vẽ tay / tô sáng trên tài liệu PDF (app mobile) — riêng từng người, lưu theo từng trang.

Ghi chú chữ ghim đúng chỗ trên trang vẫn dùng PersonalNote (pos_x/pos_y), file này chỉ lo phần nét vẽ.
"""

import re

from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.Document.document import Document
from app.models.DocumentInk import DocumentInk
from app.services.meetingParticipant import get_participant

TOOLS = ("pen", "highlighter")
MAX_STROKES_PER_PAGE = 400
MAX_POINTS_PER_STROKE = 1500
MAX_POINTS_PER_PAGE = 60000
COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")


def _document(meeting_id, document_id, user_id):
    if not get_participant(meeting_id, user_id):
        raise AppError(ErrorCode.NOT_MEETING_PARTICIPANT, "Bạn không thuộc cuộc họp này.")
    doc = db.session.get(Document, document_id)
    if not doc or doc.meeting_id != meeting_id:
        raise AppError(ErrorCode.NOT_FOUND, "Không tìm thấy tài liệu.")
    return doc


def list_ink(meeting_id, document_id, user_id):
    """Nét vẽ của chính người gọi trên phiên bản HIỆN TẠI của tài liệu."""
    doc = _document(meeting_id, document_id, user_id)
    rows = (
        DocumentInk.query.filter_by(user_id=user_id, document_id=doc.id, version=doc.version)
        .order_by(DocumentInk.page_number)
        .all()
    )
    return [r.to_dict() for r in rows]


def _clean_strokes(raw):
    """Kiểm tra + làm gọn dữ liệu nét vẽ (làm tròn toạ độ 4 số lẻ cho nhẹ). Sai thì ValueError."""
    if not isinstance(raw, list):
        raise ValueError("strokes phải là danh sách.")
    if len(raw) > MAX_STROKES_PER_PAGE:
        raise ValueError(f"Mỗi trang tối đa {MAX_STROKES_PER_PAGE} nét.")
    out, total = [], 0
    for s in raw:
        if not isinstance(s, dict):
            raise ValueError("Nét vẽ không hợp lệ.")
        tool = s.get("tool")
        if tool not in TOOLS:
            raise ValueError("tool phải là 'pen' hoặc 'highlighter'.")
        color = s.get("color") or "#DC2626"
        if not isinstance(color, str) or not COLOR_RE.match(color):
            raise ValueError("color phải dạng #RRGGBB.")
        try:
            width = float(s.get("width", 0.004))
        except (TypeError, ValueError):
            raise ValueError("width không hợp lệ.")
        if not (0 < width <= 0.08):
            raise ValueError("width phải trong khoảng (0, 0.08].")
        points = s.get("points")
        if not isinstance(points, list) or not points:
            raise ValueError("points phải là danh sách điểm.")
        if len(points) > MAX_POINTS_PER_STROKE:
            raise ValueError(f"Mỗi nét tối đa {MAX_POINTS_PER_STROKE} điểm.")
        clean_points = []
        for p in points:
            try:
                x, y = float(p[0]), float(p[1])
            except (TypeError, ValueError, IndexError):
                raise ValueError("Điểm vẽ không hợp lệ.")
            if not (-0.01 <= x <= 1.01 and -0.01 <= y <= 1.01):
                raise ValueError("Toạ độ điểm phải trong khoảng 0..1 (theo trang).")
            clean_points.append([round(min(max(x, 0), 1), 4), round(min(max(y, 0), 1), 4)])
        total += len(clean_points)
        out.append({"tool": tool, "color": color.upper(), "width": round(width, 5), "points": clean_points})
    if total > MAX_POINTS_PER_PAGE:
        raise ValueError("Trang có quá nhiều nét vẽ.")
    return out


def save_page_ink(meeting_id, document_id, page_number, data, user_id):
    """Ghi đè toàn bộ nét của 1 trang (danh sách rỗng = xoá hết nét trang đó)."""
    doc = _document(meeting_id, document_id, user_id)
    if page_number < 1:
        raise ValueError("page_number phải >= 1.")
    strokes = _clean_strokes((data or {}).get("strokes", []))
    row = DocumentInk.query.filter_by(
        user_id=user_id, document_id=doc.id, version=doc.version, page_number=page_number
    ).first()
    try:
        if not strokes:
            if row:
                db.session.delete(row)
            db.session.commit()
            return {"page_number": page_number, "version": doc.version, "strokes": [], "updated_at": None}
        if row:
            row.strokes = strokes
        else:
            row = DocumentInk(
                user_id=user_id, document_id=doc.id, version=doc.version, page_number=page_number, strokes=strokes
            )
            db.session.add(row)
        db.session.commit()
        return row.to_dict()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi lưu nét vẽ: {e}")
