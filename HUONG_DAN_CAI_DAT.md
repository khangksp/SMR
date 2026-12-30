# Hướng dẫn cài đặt Hệ thống phòng họp thông minh (SMR)

Sinh viên thực hiện: Nguyễn Quốc Duy Khang – MSSV 22050006
Giảng viên hướng dẫn: ThS. Dương Anh Tuấn

**Chỉ muốn xem hệ thống chạy ra sao?** Mở tệp `SMR_Quy_trinh_cuoc_hop_v5.mp4` (10 phút), không cần cài gì. Phần AI Meeting bắt đầu từ phút 6:18.

**Muốn tự chạy trên máy tính?** Làm theo 5 bước dưới đây. Chỉ phải cài một phần mềm là Docker Desktop; cơ sở dữ liệu, máy chủ và trang web đều được tự cài bên trong Docker.

## Máy tính cần có

- Windows 10 hoặc 11 bản 64-bit, RAM 8 GB trở lên, còn trống khoảng 15 GB ổ đĩa.
- Internet (lần đầu phải tải nhiều nên mạng càng nhanh càng tốt).
- Trình duyệt Chrome hoặc Edge và một tài khoản Google để đăng nhập.

## Bước 1. Cài Docker Desktop

1. Tải tại https://www.docker.com/products/docker-desktop/ (chọn bản cho Windows) rồi cài như phần mềm bình thường, để nguyên các lựa chọn có sẵn.
2. Khởi động lại máy nếu được yêu cầu.
3. Mở **Docker Desktop**, đợi góc dưới bên trái hiện chữ **Engine running**. Phần hỏi đăng nhập Docker có thể bỏ qua (Skip).

## Bước 2. Lấy mã nguồn

Nếu đã có sẵn thư mục mã nguồn đi kèm thì bỏ qua bước này.

1. Mở https://github.com/khangksp/SMR, bấm nút **Code** màu xanh, chọn **Download ZIP**.
2. Giải nén vào một chỗ dễ tìm, ví dụ ổ `D:`.

## Bước 3. Tạo tệp cấu hình (chỉ làm một lần)

1. Mở thư mục `smartmeetingroom` (bên trong có tệp `docker-compose.yml`).
2. Bấm vào thanh địa chỉ phía trên cửa sổ thư mục, gõ `powershell` rồi nhấn Enter. Một cửa sổ dòng lệnh hiện ra.
3. Chép toàn bộ đoạn dưới đây, bấm chuột phải vào cửa sổ đó để dán, rồi nhấn Enter:

```powershell
if (Test-Path .env) { "Da co tep .env, bo qua buoc nay." } else {
  function Khoa { [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N') }
  $a = [IO.File]::ReadAllText("$PWD\.env.example") -replace '(?m)^DB_PASSWORD=', "DB_PASSWORD=$(Khoa)"
  $b = [IO.File]::ReadAllText("$PWD\SMR_BE\.env.example") -replace '(?m)^SECRET_KEY=', "SECRET_KEY=$(Khoa)"
  $b = $b -replace '(?m)^JWT_SECRET_KEY=', "JWT_SECRET_KEY=$(Khoa)" -replace '(?m)^# MAIL_OUTBOX_DIR=', 'MAIL_OUTBOX_DIR='
  [IO.File]::WriteAllText("$PWD\.env", $a)
  [IO.File]::WriteAllText("$PWD\SMR_BE\.env", $b)
  "Xong. Da tao hai tep .env."
}
```

Thấy dòng `Xong. Da tao hai tep .env.` là được. Đoạn này chép hai tệp cấu hình mẫu và tự đặt mật khẩu ngẫu nhiên cho máy đang cài, vì mật khẩu không được để chung với mã nguồn.

## Bước 4. Chạy hệ thống

1. Vẫn trong cửa sổ đó, gõ lệnh sau rồi nhấn Enter:

   ```powershell
   docker compose up -d --build
   ```

2. Lần đầu mất khoảng 5–10 phút, mạng chậm thì lâu hơn. Những lần sau chỉ vài giây.
3. Khi lệnh chạy xong, đợi thêm khoảng 1 phút rồi mở **http://localhost:8080**. Thấy trang đăng nhập là đã cài xong.

Hệ thống tự tạo sẵn danh sách đơn vị và hai phòng họp A1, ISRC. Chưa có cuộc họp nào, đăng nhập rồi tự tạo.

## Bước 5. Đăng nhập

Hệ thống chỉ đăng nhập bằng tài khoản Google.

- **Email trường** (`@bdu.edu.vn`, `@student.bdu.edu.vn`): dùng được đầy đủ, tạo được cuộc họp.
- **Gmail cá nhân**: vào được nhưng chỉ là tài khoản khách, không tạo được cuộc họp. Muốn dùng đầy đủ thì mở tệp `SMR_BE\.env` bằng Notepad, sửa dòng `GOOGLE_ALLOWED_DOMAINS` thành:

  ```
  GOOGLE_ALLOWED_DOMAINS=bdu.edu.vn,student.bdu.edu.vn,gmail.com
  ```

- **Muốn vào trang quản trị**: cũng trong tệp đó, điền email của mình vào dòng `ROOM_ADMIN_EMAILS=`.

Sửa xong, lưu tệp, chạy lại `docker compose up -d`, đợi 1 phút rồi đăng xuất và đăng nhập lại.

> Google báo tài khoản chưa được phép (lỗi `access_denied`) thì gửi email đó cho sinh viên để thêm vào danh sách được đăng nhập.

## Chạy thử nhanh

Nên có hai tài khoản Google, mỗi tài khoản một trình duyệt (ví dụ Chrome và Edge) để thấy thay đổi hiện ngay ở máy kia.

1. Vào **Cuộc họp**, chọn **Tạo cuộc họp**: nhập tiêu đề, giờ, chọn phòng A1, thêm người dự.
2. Ở thẻ **Tài liệu**, tải một tệp lên và gửi duyệt. Chủ trì bấm **Chốt** thì thư mời được tạo.
3. Bấm **Bắt đầu cuộc họp**, mở thẻ **Trong cuộc họp** để thấy phòng 3D.
4. Thử phát biểu và biểu quyết, rồi kết thúc cuộc họp.
5. Mở thẻ **Biên bản** để soạn, duyệt và giao việc.

Theo cách cài này thư mời không gửi đi thật mà được lưu thành tệp, để khỏi gửi nhầm cho người khác. Hướng dẫn chi tiết cho từng vai trò nằm trong thư mục `smartmeetingroom\docs\user-guides`.

## Tắt, mở lại, gỡ bỏ

Các lệnh này gõ trong cửa sổ PowerShell mở từ thư mục `smartmeetingroom`.

| Việc | Lệnh |
| --- | --- |
| Tắt, giữ nguyên dữ liệu | `docker compose down` |
| Mở lại | `docker compose up -d` |
| Xem hệ thống đang chạy hay không | `docker compose ps` |
| Gỡ bỏ, **xóa hết dữ liệu** | `docker compose down -v` |

## Khi gặp lỗi

| Hiện tượng | Cách xử lý |
| --- | --- |
| Báo `failed to connect to the docker API` | Docker Desktop chưa mở. Mở lên, đợi hiện **Engine running** rồi chạy lại lệnh |
| Docker Desktop báo thiếu WSL hoặc Virtualization | Mở PowerShell bằng quyền quản trị, chạy `wsl --install` rồi khởi động lại máy. Vẫn báo thì phải bật Virtualization trong BIOS |
| Báo `Đặt DB_PASSWORD trong .env` | Chưa làm bước 3, hoặc mở PowerShell nhầm thư mục |
| Báo `port is already allocated` | Cổng 8080 đang có phần mềm khác dùng. Mở tệp `.env`, sửa `GATEWAY_PORT=8080` thành `8081` rồi chạy lại. Đổi cổng thì Google sẽ không cho đăng nhập tới khi sinh viên khai thêm địa chỉ mới, nên tốt nhất là tắt phần mềm kia |
| Mở trang thấy lỗi `502` | Máy chủ đang khởi động, đợi 1–2 phút rồi tải lại trang |
| Google báo `origin_mismatch` | Mở đúng địa chỉ `http://localhost:8080`, không dùng địa chỉ IP |
| Phòng 3D chạy chậm | Đợi vài giây để hệ thống tự hạ chất lượng hình. Vẫn chậm thì đóng bớt phần mềm khác và bật **Tăng tốc phần cứng** trong phần cài đặt của trình duyệt |

Nếu vẫn không chạy, gõ `docker compose logs api` rồi gửi phần chữ hiện ra cho sinh viên.

## Phần dành cho người biết lập trình

Những phần sau không bắt buộc, thiếu thì các chức năng còn lại vẫn chạy.

**Các chức năng cần dịch vụ bên ngoài.** Điền vào `SMR_BE\.env` rồi chạy `docker compose up -d`. Riêng biến `VITE_ICE_SERVERS` nằm ở tệp `.env` bên ngoài và phải chạy thêm `--build`.

| Chức năng | Biến cần điền | Không điền thì |
| --- | --- | --- |
| Gửi thư mời thật qua Gmail | `MAIL_USERNAME`, `MAIL_PASSWORD`, và xóa dòng `MAIL_OUTBOX_DIR` | Thư lưu thành tệp |
| Họp từ xa khi hai máy khác mạng | `VITE_ICE_SERVERS` (máy chủ TURN) | Chỉ chắc chắn nghe được khi cùng mạng |
| AI Meeting | `AI_MEETING_STT_URL`, `AI_CHATBOT_URL` (đã điền sẵn, cần Internet) | Không có văn bản và dự thảo |
| Camera phòng ISRC | `CAMERA_CREDENTIALS`, `CAMERA_ALLOWED_HOSTS` | Không có hình camera thật |
| Thông báo tới điện thoại | `FIREBASE_CREDENTIALS_FILE` | Chỉ nhận thông báo khi đang mở ứng dụng |

**Thông báo đẩy bảo mật về máy quản trị viên.** Không cần điền gì: máy chủ tự tạo khoá lần đầu. Quản trị viên vào Quản trị → Bảo mật, bấm **Bật trên máy này** (Edge hoặc Chrome trên máy tính, Chrome trên Android), rồi bấm **Gửi thử**. Trang phải mở bằng `https://` (hoặc `localhost`). Máy chủ cần ra được Internet tới dịch vụ đẩy của trình duyệt (`*.notify.windows.com`, `fcm.googleapis.com`, `*.push.services.mozilla.com`). Đổi mức gom tin bằng `SECURITY_PUSH_BATCH_SECONDS` (mặc định 120 giây) và `SECURITY_PUSH_MAX_PER_HOUR` (mặc định 20).

**Ứng dụng Android.** Cần Node.js 22 và Android Studio.

1. Trong thư mục `APP_SMR_FE`, chép `.env.example` thành `.env`, sửa `EXPO_PUBLIC_API_BASE_URL` thành `http://<IP máy tính>:8080/api/v1` (xem IP bằng lệnh `ipconfig`; điện thoại và máy tính phải chung mạng).
2. Chạy `npm install`.
3. Cắm điện thoại đã bật gỡ lỗi USB, chạy `npx expo run:android`.

Đăng nhập Google trên Android chỉ được khi mã SHA-1 của bản cài đã khai trong Google Cloud Console.

**Chạy từng phần để sửa mã** (không dùng Docker): xem mục 4 trong `smartmeetingroom\README.md`.

**Đưa lên AWS**: xem `smartmeetingroom\ops\aws\README.md`.
