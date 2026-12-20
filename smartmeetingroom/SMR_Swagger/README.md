# flask-service-template

Template rút gọn từ `API_GATEWAY`, dùng để dựng nhanh một service mới (odp/system-style)
đứng sau `cbgv-api-gateway`.

## Cấu trúc

```
app/
  __init__.py          # App factory: CORS, Swagger UI (dev/prod), error handlers, đăng ký blueprint
  helpers/
    ApiResponseHelper.py  # response chuẩn {status, data|message, status_code} - trả đúng HTTP status
    JWTException.py       # exception 401/403 dùng chung
    AuthHelper.py          # đọc payload JWT do Gateway forward qua header X-JWT-Payload
  routes/
    example_routes.py      # blueprint ví dụ: 1 route public + 1 route cần xác thực
  static/
    swagger.yaml            # OpenAPI skeleton, copy khối path mẫu khi thêm endpoint
config.py               # đọc .env: ENVIRONMENT, JWT_PUBLIC_KEY_PATH, SERVICE_NAME, APP_URL_PREFIX
run.py
requirements.txt
Dockerfile
docker-compose.yaml
.env.example
```

## Cách dùng khi tạo service mới

1. Copy thư mục này, đổi tên (`docker-compose.yaml` -> tên container, `run.py` -> port).
2. Viết route nghiệp vụ trong `app/routes/`, đăng ký blueprint trong `app/__init__.py`.
3. Viết Swagger cho từng route (copy khối mẫu trong `swagger.yaml`).
4. Đăng ký service với Gateway:
   - Thêm prefix vào `ROUTES` trong `API_GATEWAY/app/gateway.py`, vd:
     ```python
     "/newservice": "http://cbgv-newservice:3043/api/v1"
     ```
   - Nếu route cần xác thực, thêm vào `ROUTES_REQUIRE_AUTH` để Gateway verify JWT
     và forward `X-JWT-Payload` — route trong service này dùng `get_current_user()`
     để đọc lại, KHÔNG tự verify chữ ký JWT.
5. Copy `public.pem` vào `secrets/` nếu service cần tự verify token khi bị gọi trực tiếp
   (không bắt buộc nếu chỉ nhận traffic qua Gateway).

## Ghi chú review từ `API_GATEWAY` gốc

Những điểm đã sửa/khác so với bản gốc khi đưa vào template:

- **`ApiResponseHelper.error/success` gốc trả về `dict` thuần** — khi `return apiHelper.error(...)`
  trực tiếp từ route, Flask jsonify dict đó nhưng **status code HTTP luôn là 200**, bất kể
  `status_code` trong body là 401/404/500. Client phải tự đọc field `status_code` trong JSON
  thay vì dựa vào HTTP status. Template đã sửa: `success/error` trả về tuple
  `(response, status_code)` để Flask set đúng status.
- **`JWTHelper.py` (flask_jwt_extended) trong Gateway gốc không thực sự được dùng** — Gateway
  verify JWT thủ công bằng `PyJWT` trong `gateway.py`, còn `setup_jwt()`/`JWTManager` chỉ đăng ký
  callback nhưng không có route nào dùng `@jwt_required`. Vì service phía sau Gateway chỉ cần đọc
  `X-JWT-Payload` đã được verify sẵn, template thay bằng `AuthHelper.get_current_user()` cho đúng
  luồng thực tế; giữ `JWTException` vì vẫn dùng để trả lỗi 401 nhất quán.
- **`ROUTES` trong `gateway.py` chỉ định nghĩa cho `development`/`production`** — nếu
  `ENVIRONMENT` là giá trị khác (vd để trống, gõ sai), `ROUTES` sẽ không tồn tại và app crash ngay
  lúc import. Khi copy `config.py` sang service mới, nên giữ default rõ ràng và validate
  `ENVIRONMENT` nếu môi trường có thể có giá trị khác dev/prod.
- **`swagger.yaml` gốc không dùng `components/schemas` dùng chung** — toàn bộ ~14k dòng định nghĩa
  response inline lặp lại nhiều lần (vd khối `{status, data, status_code}` xuất hiện ở hầu hết
  endpoint). Nếu service mới có nhiều endpoint, nên định nghĩa sẵn trong `components/schemas`
  (`SuccessResponse`, `ErrorResponse`) rồi `$ref` tới, để đỡ lặp và dễ sửa đồng loạt.
