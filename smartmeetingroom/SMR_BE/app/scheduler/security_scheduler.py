"""Thư tóm tắt bảo mật hằng ngày (services/security.daily_digest) — chỉ gửi khi có điều đáng chú ý.
Kèm một việc nhỏ mỗi 5 phút: ghi lại cấu hình cho gateway / dịch vụ sao lưu (chỉ ghi khi khác) — gateway hay thư mục
sao lưu bị dựng lại thì tự về đúng cấu hình.

Giờ gửi theo SECURITY_DIGEST_HOUR, nên job chạy đầu mỗi giờ và tự xem đã tới giờ chưa; mỗi ngày chỉ gửi một lần (đánh
dấu trong Redis, dùng chung mọi tiến trình).
"""

from datetime import datetime, timedelta, timezone

from app.helpers.logger import setup_logger

logger = setup_logger()


def run_digest_if_due(now=None):
    """Trả về True nếu vừa gửi thư tóm tắt."""
    from app.services import security

    now = now or datetime.now(timezone.utc)
    vn = now + timedelta(hours=7)
    cfg = security.settings()
    if not cfg["enabled"] or not cfg["digest_enabled"] or vn.hour != cfg["digest_hour"]:
        return False
    mark = f"digest:{vn:%Y-%m-%d}"
    if security.store().incr(mark, 2 * 24 * 3600) > 1:
        return False
    return security.daily_digest(now)


def _job(app):
    with app.app_context():
        try:
            if run_digest_if_due():
                logger.info("Đã gửi thư tóm tắt bảo mật.")
        except Exception:
            logger.exception("Lỗi khi gửi thư tóm tắt bảo mật.")


def _sync_job(app):
    from app.services.opsFiles import sync_all

    with app.app_context():
        try:
            for err in sync_all():
                logger.warning(err)
        except Exception:
            logger.exception("Lỗi khi ghi cài đặt cho gateway / sao lưu.")


def start_security_scheduler(app, scheduler):
    scheduler.add_job(
        func=lambda: _sync_job(app),
        trigger="interval",
        minutes=5,
        id="ops_settings_sync",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    scheduler.add_job(
        func=lambda: _job(app),
        trigger="cron",
        minute=1,
        timezone="UTC",
        id="security_digest",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
