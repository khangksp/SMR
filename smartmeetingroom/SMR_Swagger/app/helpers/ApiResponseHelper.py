from flask import jsonify


class ApiResponseHelper:
    @staticmethod
    def success(data=None, status_code=200):
        """
        Phản hồi khi thành công.
        Trả về tuple (Response, status_code) để Flask set đúng HTTP status.
        """
        return jsonify({
            "status": "success",
            "data": data,
            "status_code": status_code
        }), status_code

    @staticmethod
    def error(message="An error occurred", status_code=400):
        """
        Phản hồi khi có lỗi.
        Trả về tuple (Response, status_code) để Flask set đúng HTTP status.
        """
        return jsonify({
            "status": "error",
            "message": message,
            "status_code": status_code
        }), status_code


apiHelper = ApiResponseHelper()
