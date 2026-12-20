from flask_jwt_extended import get_jwt_identity


def get_current_user_id():
    """JWT identity được lưu dạng string (str(user.id)) — helper dùng chung để lấy lại int."""
    identity = get_jwt_identity()
    return int(identity) if identity is not None else None
