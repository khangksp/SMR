from flask import Flask, send_from_directory, jsonify
from flask_cors import CORS
from flask_swagger_ui import get_swaggerui_blueprint
import logging

from config import Config
from app.helpers.JWTException import JWTException

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)


def create_app():
    app = Flask(__name__)
    CORS(app)

    # --- Swagger UI ---
    # APP_URL_PREFIX trống ở development, có giá trị (vd "/app_xxx") khi đứng sau reverse proxy ở production
    swagger_path = f"{Config.APP_URL_PREFIX}/api/v1/swagger"
    static_path = f"{Config.APP_URL_PREFIX}/static/swagger.yaml"

    @app.route(f"{Config.APP_URL_PREFIX}/static/<path:filename>")
    def serve_static(filename):
        return send_from_directory("static", filename)

    app.register_blueprint(
        get_swaggerui_blueprint(
            swagger_path,
            static_path,
            config={"app_name": Config.SERVICE_NAME}
        ),
        url_prefix=swagger_path
    )

    # --- Đăng ký routes nghiệp vụ ---
    from app.routes.example_routes import example_bp
    app.register_blueprint(example_bp, url_prefix="/api/v1")

    # --- Error handlers dùng chung ---
    @app.errorhandler(JWTException)
    def handle_jwt_error(e):
        return jsonify({"status": "error", "message": e.message, "status_code": e.code}), e.code

    @app.errorhandler(404)
    def handle_not_found(e):
        return jsonify({"status": "error", "message": "Not Found", "status_code": 404}), 404

    @app.errorhandler(Exception)
    def handle_exception(e):
        logging.exception("Unhandled exception")
        return jsonify({"status": "error", "message": "Internal server error", "status_code": 500}), 500

    return app
