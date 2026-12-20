"""Phân trang dùng chung cho các API list có thể phình to theo thời gian (notifications, meetings).

Tương thích ngược: client KHÔNG gửi `page`/`page_size` → route trả mảng phẳng như trước (web hiện
cần toàn bộ danh sách để lọc/hiển thị lịch tuần phía client). Có gửi → trả envelope:

    {"items": [...], "page": 1, "page_size": 20, "total": 57, "has_next": true}
"""

DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 100


def is_paginated_request(args):
    return "page" in args or "page_size" in args


def parse_pagination(args):
    """Đọc page/page_size từ request.args, ép về khoảng hợp lệ. Raise ValueError nếu không phải số."""
    try:
        page = int(args.get("page", 1))
        page_size = int(args.get("page_size", DEFAULT_PAGE_SIZE))
    except (TypeError, ValueError):
        raise ValueError("page và page_size phải là số nguyên.")
    page = max(1, page)
    page_size = min(MAX_PAGE_SIZE, max(1, page_size))
    return page, page_size


def paginate(query, page, page_size, serialize=lambda item: item.to_dict()):
    """Áp dụng offset/limit lên 1 SQLAlchemy query ĐÃ order_by và trả envelope chuẩn."""
    total = query.order_by(None).count()
    items = query.offset((page - 1) * page_size).limit(page_size).all()
    return {
        "items": [serialize(item) for item in items],
        "page": page,
        "page_size": page_size,
        "total": total,
        "has_next": page * page_size < total,
    }
