from datetime import timezone


def to_iso_utc(dt):
    """Toàn bộ datetime lưu trong DB đều là naive nhưng theo quy ước LUÔN là giờ UTC (xem
    created_at ở các model dùng datetime.now(timezone.utc)). isoformat() mặc định không kèm
    offset, khiến client (dayjs...) hiểu nhầm thành giờ local — hàm này gắn rõ '+00:00' để API
    trả về không mơ hồ, đúng chuẩn ISO 8601."""
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc).isoformat()
