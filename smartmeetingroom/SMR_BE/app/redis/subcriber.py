import json
import threading

from app.extensions import redis_client
from app.helpers.logger import setup_logger

logger = setup_logger()


def _listen(app):
    pubsub = redis_client.pubsub()
    pubsub.subscribe(app.config["REDIS_CHANNEL"])

    for message in pubsub.listen():
        if message["type"] != "message":
            continue
        try:
            data = json.loads(message["data"])
            with app.app_context():
                # TODO: xử lý đồng bộ dữ liệu 2 chiều tại đây
                logger.info(f"Nhận message Redis: {data}")
        except Exception as e:
            logger.error(f"Lỗi xử lý message Redis: {e}")


def start_redis_thread(app):
    thread = threading.Thread(target=_listen, args=(app,), daemon=True)
    thread.start()
