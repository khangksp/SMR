import logging


def setup_logger():
    """Cấu hình logger dùng chung 1 lần, gọi trong create_app()."""
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    return logging.getLogger("smr_be")
