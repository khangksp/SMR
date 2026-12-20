from dotenv import load_dotenv
import os

load_dotenv()


class Config:
    ENVIRONMENT = os.getenv("ENVIRONMENT", "development")

    # JWT public key dùng để service tự verify token khi được gọi trực tiếp (không qua Gateway)
    JWT_PUBLIC_KEY_PATH = os.getenv("JWT_PUBLIC_KEY_PATH", "secrets/public.pem")

    # Tên hiển thị trên Swagger UI
    SERVICE_NAME = os.getenv("SERVICE_NAME", "BDU Smart Meeting Room API (SMR_BE)")

    # Prefix khi service đứng sau reverse proxy ở production, vd: "/app_cbgv_xxx"
    # Để trống ("") khi chạy dev / chạy trực tiếp
    APP_URL_PREFIX = os.getenv("APP_URL_PREFIX", "")
