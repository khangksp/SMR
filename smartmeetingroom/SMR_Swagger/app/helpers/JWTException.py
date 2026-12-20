class JWTException(Exception):
    def __init__(self, message, code=401):
        super().__init__(message)
        self.message = message
        self.code = code
