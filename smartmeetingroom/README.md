# Smart Meeting Room (SMR) — Phòng họp thông minh, Trường Đại học Bình Dương

Hệ thống quản lý cuộc họp: lịch họp, thư mời, tài liệu (nộp → duyệt → chốt), điểm danh QR, sơ đồ chỗ ngồi
và **phòng họp 3D** (kèm camera thật), phát biểu/biểu quyết/lấy ý kiến, họp trực tuyến (WebRTC), ghi âm
theo lượt + phụ đề (AI Meeting), biên bản, màn hình TV trong phòng, app di động.

> **Đọc xong mục 1 → 3 là chạy được bản đầy đủ** bằng Docker.
> Mục 4 là cách chạy để phát triển (sửa code), mục 5 là app di động.

| Thư mục | Nội dung |
|---|---|
| `SMR_BE/` | Backend Flask + Flask-SocketIO (Python), MySQL, Redis |
| `SMR_FE/` | Web React + TypeScript + Vite + Ant Design, phòng 3D bằng Three.js |
| `APP_SMR_FE/` | App di động Expo / React Native (Android) |
| `SMR_Swagger/` | Tài liệu API (OpenAPI) |
| `gateway/` | nginx gộp web + API về một cổng khi chạy Docker |
| `db/init/` | Chỗ đặt bản dump MySQL nếu có — Docker tự nạp ở lần chạy đầu |
| `ops/` | Sao lưu CSDL hằng đêm; mã triển khai lên AWS (`ops/aws/README.md`) |
| `docs/` | Sơ đồ thiết kế (use case, tuần tự, trạng thái, ERD), hướng dẫn sử dụng, bảo mật |

---

## 1. Cần cài

- **Docker Desktop** (đã bật). Chỉ cần vậy là chạy được bằng Docker.
- Git.
- (Chỉ khi chạy để phát triển — mục 4) Python 3.10+, Node.js 22+, MySQL 8.0.

## 2. Chuẩn bị (làm một lần)

### 2.1. Tạo các file `.env`

Các file `.env` chứa mật khẩu nên **không có trên git** — tạo từ file mẫu đi kèm:

```bash
cp .env.example .env
cp SMR_BE/.env.example SMR_BE/.env
cp SMR_FE/.env.example SMR_FE/.env            # chỉ cần khi chạy mục 4
cp APP_SMR_FE/.env.example APP_SMR_FE/.env    # chỉ cần khi chạy app (mục 5)
```

(PowerShell: dùng `Copy-Item` thay cho `cp`.)

Sửa các giá trị **bắt buộc**:

| File | Biến | Điền gì |
|---|---|---|
| `.env` | `DB_PASSWORD` | Mật khẩu root cho MySQL trong Docker — tự đặt, ví dụ `smr-secret-123` |
| `SMR_BE/.env` | `SECRET_KEY`, `JWT_SECRET_KEY` | Hai chuỗi ngẫu nhiên **khác nhau**, sinh bằng `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Để trống hoặc `change-me` thì backend **từ chối khởi động** (cố ý — khoá yếu thì ai cũng giả mạo đăng nhập được). |
| `SMR_BE/.env` | `ROOM_ADMIN_EMAILS` | Email được quản lý phòng họp (tạo/sửa phòng, căn camera, token màn TV). Để trống = mọi tài khoản trường đều quản lý được. |
| `SMR_BE/.env` | `MAIL_OUTBOX_DIR` | Không có Gmail để gửi thư → bỏ dấu `#` trước dòng `MAIL_OUTBOX_DIR=mail_outbox` (thư lưu thành file, không gửi). |

Các biến khác để nguyên giá trị mẫu là chạy được. Khi chạy Docker, các biến `DB_*`, `REDIS_*` trong
`SMR_BE/.env` bị `docker-compose.yml` ghi đè — không cần sửa.

### 2.2. Dữ liệu ban đầu

Không phải làm gì: lần chạy đầu Docker tự tạo dữ liệu mặc định (danh sách đơn vị, phòng A1, phòng ISRC với mô
hình 3D và sơ đồ ghế). Chưa có cuộc họp nào — đăng nhập rồi tự tạo.

Muốn nạp lại dữ liệu từ một máy khác (tuỳ chọn):

- **Bản dump MySQL**: đặt file `.sql` vào `db/init/` (ví dụ `db/init/smr_db.sql`) trước lần chạy đầu tiên.
- **Tài liệu + file ghi âm đã tải lên** (không nằm trong dump): chép vào `SMR_BE/uploads/` sao cho có dạng
  `SMR_BE/uploads/<số>/...`. Thiếu thư mục này thì web vẫn chạy, chỉ là mở tài liệu cũ sẽ báo không tìm thấy file.

## 3. Chạy bằng Docker (khuyên dùng)

```bash
docker compose up -d --build
```

- Lần đầu mất khoảng 5–10 phút (tải image, cài thư viện, build web, nạp dump). Các lần sau nhanh hơn nhiều
  nhờ cache.
- Xem tiến trình: `docker compose ps` — đợi `api` chuyển sang `healthy`. Xem log: `docker compose logs -f api`.
- Mở **http://localhost:8080** (đổi cổng: sửa `GATEWAY_PORT` trong `.env`).
- Kiểm tra backend: http://localhost:8080/api/v1/health trả `200`.

Sửa code xong chạy lại đúng lệnh trên — chỉ phần thay đổi được build lại.

| Việc | Lệnh |
|---|---|
| Dừng | `docker compose down` (giữ nguyên dữ liệu) |
| Nạp lại dump từ đầu | `docker compose down -v` (**XOÁ sạch DB trong Docker**) rồi `docker compose up -d --build` |
| Vào MySQL trong Docker | `docker compose exec db mysql -uroot -p smr_db` |

### Đăng nhập

Hệ thống **chỉ đăng nhập bằng Google** (không có tài khoản mật khẩu). Ứng dụng Google OAuth của dự án đang
ở chế độ *Testing* nên **chủ dự án** phải làm trong Google Cloud Console (project "BDU Smart Meeting" →
APIs & Services):

1. *OAuth consent screen → Test users*: thêm email của người sẽ đăng nhập.
2. *Credentials → Web client → Authorized JavaScript origins*: thêm địa chỉ mở web, ví dụ
   `http://localhost:8080`, `http://localhost:5173`, hoặc link tunnel nếu mở ra internet.

Email `@bdu.edu.vn` / `@student.bdu.edu.vn` là tài khoản trường (tạo được cuộc họp, mời người khác); email
khác là tài khoản khách.

## 4. Chạy để phát triển (không Docker)

Cần MySQL 8.0 chạy trên máy, Redis (dùng Docker cho nhanh), Python 3.10+, Node 22+.

**Cơ sở dữ liệu** — tạo DB rồi nạp dump (hoặc bỏ qua dump, chạy các script `seed_*` ở dưới):

```bash
mysql -uroot -p -e "CREATE DATABASE smr_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
# chỉ khi có bản dump:
mysql -uroot -p --default-character-set=utf8mb4 smr_db < db/init/smr_db.sql
```

**Redis**: `docker run -d --name smr-redis -p 6379:6379 --restart unless-stopped redis:7-alpine`

**Backend** (cổng 5000) — trong `SMR_BE/.env` đặt `DB_PASSWORD` theo MySQL của máy, giữ `REDIS_HOST=127.0.0.1`
(dùng `localhost` có thể treo ~20 giây mỗi lần kết nối trên Windows):

```bash
cd SMR_BE
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt      # Linux/macOS: .venv/bin/pip
.venv/Scripts/python scripts/init_db.py             # tạo bảng còn thiếu (an toàn khi chạy lại)
# Không có dump thì nạp dữ liệu mặc định:
.venv/Scripts/python scripts/seed_don_vi.py
.venv/Scripts/python scripts/seed_room_a1.py
.venv/Scripts/python scripts/seed_room_isrc.py
.venv/Scripts/python run.py
```

Backend không tự nạp lại khi sửa code Python — tắt rồi chạy lại `run.py`.
Kiểm thử: `.venv/Scripts/python -m pytest -q` (không cần `.env` thật, test tự đặt cấu hình riêng).
Ghi âm và camera cần `ffmpeg` trong PATH (bản Docker đã cài sẵn).

**Web** (cổng 5173, tự chuyển `/api` và `/socket.io` sang backend 5000):

```bash
cd SMR_FE
npm install
npm run dev
```

Mở http://localhost:5173. Bản build tĩnh: `npm run build` rồi `npx vite preview --host 0.0.0.0 --port 5173`.

## 5. App di động (Android)

App là **Expo dev client** — phải build bản cài lên máy một lần, sau đó tải code qua Metro.

1. `APP_SMR_FE/.env`: đặt `EXPO_PUBLIC_API_BASE_URL=http://<IP LAN của máy chạy backend>:5000/api/v1`
   (xem IP bằng `ipconfig`; điện thoại và máy phải cùng mạng). Đổi `.env` thì chạy Metro với `-c`.
2. `cd APP_SMR_FE && npm install`
3. Cắm điện thoại (bật USB debugging) → `npx expo run:android` (cần Android Studio / SDK).
4. Những lần sau: `npx expo start --dev-client` rồi mở app trên điện thoại.

Lưu ý:
- Đăng nhập Google trên Android chỉ chạy khi mã SHA-1 của khoá ký bản build đã khai trong Google Cloud
  Console (chủ dự án làm). Build bằng khoá khác sẽ báo lỗi đăng nhập.
- Cài thêm thư viện rồi gặp crash `NoClassDefFoundError` → kiểm tra `npm ls expo-asset` (đã ghim
  `expo-asset ~12.0.13` trong `overrides` của `package.json`).

## 6. Tính năng cần cấu hình thêm (tuỳ chọn — thiếu vẫn chạy phần còn lại)

| Tính năng | Biến (`SMR_BE/.env` trừ khi ghi khác) | Thiếu thì |
|---|---|---|
| Gửi email thư mời/nhắc lịch | `MAIL_USERNAME`, `MAIL_PASSWORD` (mật khẩu ứng dụng Gmail) | Không gửi thư (bật `MAIL_OUTBOX_DIR` để lưu thư ra file) |
| Họp trực tuyến qua 4G/mạng khác | `VITE_ICE_SERVERS` (máy chủ TURN) trong `.env` gốc và `SMR_FE/.env` | Chỉ ổn khi cùng mạng |
| Phụ đề / AI Meeting | `AI_MEETING_STT_URL`, `AI_CHATBOT_URL` (đã điền sẵn máy chủ trường) | Tắt nếu để trống |
| Camera thật phòng ISRC | `CAMERA_CREDENTIALS`, `CAMERA_ALLOWED_HOSTS` | Không có ô "Camera thật". Camera chỉ truy cập được trong mạng nội bộ ISRC (hoặc VPN vào mạng đó). **Không** đưa tài khoản camera lên git. |
| Thông báo đẩy lên app | `FIREBASE_CREDENTIALS_FILE` | Không có push (app vẫn nhận thông báo khi đang mở) |

## 7. Lỗi thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| Backend thoát ngay, báo khoá yếu | Điền `SECRET_KEY`, `JWT_SECRET_KEY` (mục 2.1) |
| `docker compose` báo `Đặt DB_PASSWORD trong .env` | Thiếu file `.env` ở thư mục gốc hoặc chưa điền `DB_PASSWORD` |
| Nút Google báo `origin_mismatch` / không cho đăng nhập | Địa chỉ web chưa khai trong *Authorized JavaScript origins*, hoặc email chưa nằm trong *Test users* (mục 3) |
| Đã đặt dump vào `db/init` nhưng dữ liệu không hiện | MySQL chỉ nạp khi DB Docker còn trống → `docker compose down -v` rồi `up` lại |
| Dump nạp lỗi ký tự lạ / tiếng Việt hỏng | File dump tạo bằng PowerShell `>` bị lưu UTF-16 — tạo lại bằng `mysqldump ... --result-file=...` |
| Cổng 8080 / 3306 / 5000 đã bị dùng | Đổi `GATEWAY_PORT` trong `.env`, hoặc tắt chương trình đang chiếm cổng |
| Phòng 3D trắng trang lúc mở lần đầu | Tải lại trang (F5); bản build (Docker/preview) ổn định hơn `npm run dev` |
| Mở tài liệu cũ báo không tìm thấy file | Thiếu thư mục `SMR_BE/uploads/` (mục 2.2) |
