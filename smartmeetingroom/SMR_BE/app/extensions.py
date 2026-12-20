from apscheduler.schedulers.background import BackgroundScheduler
from flask_mail import Mail
from flask_socketio import SocketIO
import redis

from config import Config

# Các extension instance dùng chung, khởi tạo 1 lần, init_app() trong create_app()
mail = Mail()

socketio = SocketIO()

redis_client = redis.Redis(
    host=Config.REDIS_HOST,
    port=Config.REDIS_PORT,
    db=Config.REDIS_DB,
    decode_responses=True,
)

# 1 BackgroundScheduler dùng chung cho toàn app: vừa nhận job định kỳ (mỗi file trong
# app/scheduler/ tự add_job lúc start), vừa nhận job one-shot tạo runtime (vd tự đóng phiên
# biểu quyết hết giờ) — tránh chạy nhiều BackgroundScheduler song song trong cùng 1 process.
scheduler = BackgroundScheduler()
