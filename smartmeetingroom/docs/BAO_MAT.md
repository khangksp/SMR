# Bảo mật — đối chiếu với quy tắc (cập nhật 07/12/2026)

Tệp này đi theo 6 nhóm quy tắc trong `quytacbaomat.md`. Mỗi dòng ghi một trong ba trạng thái: **Đã làm** (có trong mã
nguồn và đã có test), **Khi triển khai** (cần làm trên máy chủ thật, mã nguồn đã sẵn), **Chưa làm** (kèm lý do).

## Quản lý trên trang quản trị

Việc hằng ngày làm trên web: xem ai đang làm gì, chặn / gỡ chặn IP, sao lưu. Ngưỡng tự chặn, IP miễn chặn, người
nhận thư cảnh báo và giới hạn tần suất của nginx **cố định trong cấu hình máy chủ** (`SMR_BE/.env`, mục `SECURITY_*`;
giới hạn tần suất ghi trong `SMR_BE/app/services/opsSettings.py`) — ít khi phải đổi nên không đưa lên trang.

| Trang | Làm được gì |
|---|---|
| Quản trị → Bảo mật → Hoạt động | Ai đang trực tuyến, đang ở trang / cuộc họp nào, từ IP nào. Dòng thời gian trộn thao tác của người dùng với dấu hiệu tấn công (gộp theo IP) và các lần tự chặn. Dòng cần lưu ý (tự chặn IP, dò quét, thao tác nhạy cảm của quản trị viên khác) tô vàng tới khi bấm Đã xem. Mỗi IP có nút Chặn (chọn 1 giờ / 1 ngày / 7 ngày / 30 ngày) hoặc Gỡ chặn ngay trên dòng; bấm vào IP để xem mọi hoạt động của IP đó. Tự cập nhật mỗi 15 giây. |
| Quản trị → Bảo mật → Đang chặn | Danh sách IP đang bị chặn (tự động hoặc quản trị viên chặn), chặn tay một IP, gỡ chặn. |
| Quản trị → Sao lưu → Bản sao lưu | Bật/tắt tự sao lưu, giờ sao lưu, số ngày giữ bản sao lưu và nhật ký máy chủ web; sao lưu ngay; tải bản sao lưu; xoá; khôi phục (gõ lại tên để xác nhận, hệ thống tự sao lưu dữ liệu hiện tại trước khi nạp). |
| Quản trị → Sao lưu → Nhật ký máy chủ web | Xem các dòng cuối, lọc theo IP / đường dẫn, tải cả tệp. |
| Quản trị → Nhật ký hệ thống | Mọi thao tác trên, kể cả các lần hệ thống tự chặn IP (nhóm Bảo mật), kèm ai làm, lúc nào, từ IP nào (có nút Chặn cạnh IP); xuất Excel. |

Cách các phần nối với nhau: lịch sao lưu lưu trong bảng `system_setting` (khoá `security`; giá trị bảo mật cũ còn sót
trong khoá này bị bỏ qua). Lúc khởi động và mỗi 5 phút, backend ghi các tệp cấu hình nhỏ cho nginx (giới hạn tần suất,
IP miễn chặn lấy từ cấu hình) vào volume `gateway_dynamic`; `gateway/smr/start.sh` thấy đổi thì kiểm tra (`nginx -t`)
rồi nạp lại — cấu hình lỗi thì nginx giữ cấu hình cũ. Với sao lưu, backend ghi yêu cầu vào thư mục sao lưu,
`ops/backup.sh` xem mỗi 10 giây rồi làm.

Chỉ còn ba việc làm ngoài trang: đặt khoá bí mật và địa chỉ trang trong `.env` lúc triển khai; chọn thư mục sao lưu
(`BACKUP_DIR`) và chứng chỉ https; gỡ chặn khẩn cấp khi chính quản trị viên bị chặn
(`docker compose exec api python scripts/unban_ip.py --all`).

## 1. Lớp máy chủ web (nginx — thư mục `gateway/`)

| Quy tắc | Trạng thái | Cách làm |
|---|---|---|
| Giới hạn số yêu cầu theo IP, chặt hơn ở đăng nhập | Đã làm | Mặc định: API 200/giây (dồn 1500), trang web 200/giây (dồn 1500), đăng nhập / gia hạn phiên / đăng xuất / mời người dùng 60/phút (dồn 150), 1000 kết nối mỗi IP (cả phòng họp 45 người chung một wifi là chung một IP). Vượt → 429. Đổi trong `opsSettings.py` (mục "Giới hạn tần suất"). Hệ thống chỉ đăng nhập bằng Google nên không có đăng ký, quên mật khẩu, đổi mật khẩu. |
| Miễn giới hạn cho IP dùng chung của trường | Khi triển khai | Thêm IP Internet của trường vào `SECURITY_WHITELIST` trong `SMR_BE/.env` (áp cho cả nginx lẫn backend). `gateway/smr/whitelist.conf` chỉ giữ IP cố định của máy chủ và mạng Docker. |
| http → https, HSTS, ẩn phiên bản | Đã làm (https: khi triển khai) | `server_tokens off`. HSTS tự gửi khi trang chạy bằng https. Bản https: `gateway/nginx.https.conf.example` (chuyển 80 → 443). |
| Header bảo mật + CSP | Đã làm | `gateway/smr/security_headers.conf`: X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy (micro/camera/chia sẻ màn hình chỉ cho trang mình), CSP (chỉ mã của trang + nút đăng nhập Google). |
| Khai báo lại header trong từng khối con | Đã làm | Mọi `location` trong `gateway/smr/locations.conf` đều `include security_headers.conf`. |
| Ngoài vùng API chỉ nhận GET/HEAD | Đã làm | `location /` trả 405 cho phương thức khác. |
| Đường dẫn dò quét trả 404 và báo backend | Đã làm | `gateway/smr/traps.conf`: tệp ẩn (`/.env`, `/.git`…), tệp sao lưu/cấu hình (`*.bak`, `*.sql`, `*.php`…), công cụ quản trị CSDL, CMS không dùng (`/phpmyadmin`, `/wp-admin`…) → chuyển sang `POST /api/v1/security/trap` để ghi điểm IP, trả 404. |

## 2. Lớp ứng dụng (backend — `SMR_BE/app/services/security.py`)

| Quy tắc | Trạng thái | Cách làm |
|---|---|---|
| Tự phát hiện tấn công, tự chặn IP lâu | Đã làm | Ba loại dấu hiệu: chuỗi tấn công trong đường dẫn/query hoặc công cụ dò quét (User-Agent), chạm đường dẫn bẫy, nhiều lỗi 4xx khi chưa đăng nhập. Đủ ngưỡng → chặn 7 ngày: mọi API trả 403 `IP_BANNED`, không mở được kết nối realtime. Không xét nội dung người dùng gõ (biên bản, ghi chú) để tránh chặn nhầm. |
| Ngưỡng nằm ngoài mã nguồn, giữ kín | Đã làm | `SECURITY_*` trong `SMR_BE/.env` (không nằm trong Git). Trên máy chủ thật nên chỉnh theo lưu lượng thật và không ghi ra tài liệu công khai. |
| Bộ đếm dùng chung giữa các tiến trình | Đã làm | Đếm và danh sách chặn nằm trong Redis. Giới hạn tần suất cũ (đăng nhập, tạo cuộc họp, mời người…) cũng chuyển sang Redis. |
| Trang quản trị xem/gỡ IP bị chặn + lệnh gỡ khẩn cấp | Đã làm | Web: Quản trị → Bảo mật (Hoạt động: chặn / gỡ chặn ngay trên dòng; Đang chặn: danh sách + chặn tay). Lệnh: `docker compose exec api python scripts/unban_ip.py --all` (hoặc `--list`, hoặc một IP). Tắt hẳn: `SECURITY_ENABLED=false` trong `SMR_BE/.env`. IP nội bộ (LAN) mặc định không bị tự chặn. |
| Thư báo ngay khi tự chặn; thư tóm tắt chỉ khi đáng chú ý | Đã làm | Gửi tới `SECURITY_ALERT_EMAILS` (để trống = không gửi), mặc định tối đa 6 thư/giờ. Thư tóm tắt mặc định 7 giờ sáng, chỉ gửi khi có IP bị chặn hoặc ≥ 50 dấu hiệu trong 24 giờ. Đổi lịch sao lưu và khôi phục CSDL luôn báo, không tính vào giới hạn mỗi giờ. |
| Nhật ký hoạt động, xuất bảng tính | Đã làm | Quản trị → Nhật ký hệ thống → nút **Xuất Excel** (theo đúng bộ lọc đang xem, tối đa 50.000 dòng). |

IP thật của người dùng: nginx ghi đè `X-Real-IP`; backend chỉ tin header này khi yêu cầu đến từ mạng nội bộ (chính
gateway). Header tự khai như `X-Forwarded-For`, `CF-Connecting-IP` không còn được tin.

## 3. Tài khoản và đăng nhập

| Quy tắc | Trạng thái | Cách làm |
|---|---|---|
| Cookie phiên HttpOnly + Secure + SameSite; không lưu token trong localStorage | Đã làm | Web: token nằm trong cookie HttpOnly, SameSite=Strict, Secure tự bật khi chạy https; các yêu cầu ghi phải kèm mã CSRF. Phiên cũ trong localStorage tự chuyển sang cookie một lần rồi xoá. App điện thoại vẫn dùng token lưu trong SecureStore (kho mã hoá của máy), không dùng cookie. |
| Token truy cập sống ngắn | Đã làm | 30 phút, tự gia hạn; mỗi lần gia hạn thu hồi token gia hạn cũ. Khoá tài khoản → token đang dùng mất hiệu lực ngay. |
| Mật khẩu mạnh, băm bcrypt/argon2 | Không áp dụng | Hệ thống không có mật khẩu — chỉ đăng nhập bằng Google. |
| OTP qua email khi đăng ký/đổi email/đổi mật khẩu | Không áp dụng | Không có đăng ký, đổi email hay mật khẩu trong hệ thống (Google xác minh email). |
| CAPTCHA ở đăng nhập | Không áp dụng | Google đã có lớp chống máy; phía mình có giới hạn tần suất đăng nhập ở cả nginx và backend. |
| Xác thực 2 bước cho quản trị | Chưa làm | Có thể bật ngay ở phía Google (tài khoản quản trị bật xác minh 2 bước). Nếu cần bước thứ hai riêng của hệ thống (mã TOTP) thì làm thêm. |
| Thao tác nhạy cảm ghi nhật ký và cảnh báo | Đã làm | Cấp/gỡ quyền quản trị, khoá/mở khoá tài khoản, chặn/gỡ chặn IP, xuất nhật ký hệ thống: ghi nhật ký + thư cảnh báo. Xuất danh sách điểm danh, xuất biên bản: ghi nhật ký. Hệ thống không cho đổi email người dùng. |

## 4. Dữ liệu và tệp

| Quy tắc | Trạng thái | Cách làm |
|---|---|---|
| Xoá = ẩn, có thùng rác | Chưa làm | Hiện xoá là xoá hẳn (có hỏi lại trước khi xoá, và ghi nhật ký). Làm thùng rác cần thêm cột đánh dấu cho từng bảng chính — việc lớn, nên làm riêng. |
| Kiểm tra loại/kích thước/mã độc; lưu ngoài thư mục web; phục vụ qua backend có kiểm quyền | Một phần | Đã có: danh sách đuôi tệp cho phép theo từng loại, giới hạn 200 MB/tệp, hạn mức kho cá nhân; tệp lưu ở `UPLOAD_DIR` (ngoài thư mục web), chỉ tải được qua API sau khi kiểm quyền. Chưa có: quét mã độc (cần thêm ClamAV), kiểm tra nội dung thật của tệp ngoài đuôi tên. |
| Kho tệp đám mây khoá chia sẻ công khai | Không áp dụng | Không dùng kho đám mây; tệp nằm trên máy chủ. |
| Dữ liệu cá nhân nhạy cảm chỉ vai trò cao nhất xem, có ghi nhật ký | Một phần | Trang Truy cập, Nhật ký hệ thống, Bảo mật chỉ quản trị viên xem. Xuất dữ liệu hàng loạt được ghi nhật ký. |

## 5. Vận hành

| Quy tắc | Trạng thái | Cách làm |
|---|---|---|
| Sao lưu CSDL hằng đêm ra nơi khác; sao lưu mã trước khi triển khai | Đã làm (nơi lưu: khi triển khai) | Dịch vụ `backup` trong `docker-compose.yml` (`ops/backup.sh`): mặc định 2 giờ sáng mỗi ngày, giữ 14 ngày; đổi, sao lưu ngay, tải về, khôi phục ở Quản trị → Sao lưu. Đặt `BACKUP_DIR` tới ổ khác / ổ mạng. Mã nguồn: đẩy lên Git (gắn tag phiên bản) trước mỗi lần triển khai. Tệp tải lên (`SMR_BE/uploads`) cần sao chép riêng. |
| Giữ nhật ký máy chủ web nhiều tháng | Đã làm | `logs/gateway/access-YYYY-MM.log` (một tệp mỗi tháng), mặc định giữ 400 ngày. Truy cập bẫy ghi riêng ở `trap.log`. Xem, lọc, tải ở Quản trị → Sao lưu → Nhật ký máy chủ web. |
| Môi trường thử tách riêng, chặn gửi thư thật | Đã làm | `docker-compose.staging.yml`: CSDL/tệp riêng, cổng 8090, thư ghi ra tệp thay vì gửi, tắt thông báo đẩy, không sao lưu. Hệ thống không có thanh toán. |
| Cập nhật thư viện, kiểm tra lỗ hổng | Định kỳ | Chạy `npm audit` (SMR_FE, APP_SMR_FE) và `pip-audit -r SMR_BE/requirements.txt`; thử trên staging trước. Kết quả lần kiểm tra 07/12 ghi ở cuối tệp. |
| Không đưa tệp chứa khoá bí mật vào mã nguồn / bản sao lưu công khai | Đã làm | `.env`, `SMR_BE/secrets/`, `google-services.json`, chứng chỉ, `logs/`, `backups/` đã nằm trong `.gitignore`. Kho mã không kèm bản dump dữ liệu thật; `db/init/` chỉ có hướng dẫn. |
| Xoá tệp dữ liệu cá nhân tạm sau khi dùng | Đã làm | Tệp xuất (Excel, Word, PDF) tạo trong bộ nhớ, hoặc trong thư mục tạm tự xoá ngay khi chuyển xong (bản PDF). Bản sao lưu cũ tự xoá theo số ngày giữ đã chọn (mặc định 14). |

## 6. Hạ tầng

| Quy tắc | Trạng thái | Cách làm |
|---|---|---|
| Chỉ mở cổng cần thiết; CSDL, Redis chỉ nghe nội bộ | Đã làm | Docker chỉ mở cổng của gateway; MySQL và Redis không mở ra ngoài. Trên máy chủ: tường lửa chỉ mở 80/443 (và cổng quản trị SSH giới hạn IP). |
| Dịch vụ chống DDoS trước tên miền | Khi triển khai | Đặt tên miền sau Cloudflare (proxy hoặc Tunnel). Khi dùng proxy đám mây cam, thêm dải IP Cloudflare vào `gateway/smr/real_ip.conf`. |
| Làm việc với quản trị hạ tầng về đăng nhập máy chủ, giám sát hệ điều hành | Khi triển khai | Đề nghị: đăng nhập SSH bằng khoá (tắt mật khẩu), fail2ban, cập nhật hệ điều hành tự động, giám sát dung lượng ổ đĩa và RAM. |

## Việc cần làm khi đưa lên máy chủ thật

1. Đặt `WEB_BASE_URL=https://<tên miền>` và `CORS_ORIGINS=https://<tên miền>` (không để `*`).
2. Dùng `gateway/nginx.https.conf.example` (hoặc đặt Cloudflare Tunnel phía trước), mở cổng 443.
3. Trong `SMR_BE/.env`: thêm IP Internet của trường vào `SECURITY_WHITELIST`; điền `SECURITY_ALERT_EMAILS`; chỉnh
   ngưỡng `SECURITY_*` theo lưu lượng thật; khởi động lại `api`.
4. Trỏ `BACKUP_DIR` sang ổ khác; trên trang Quản trị → Sao lưu bấm Sao lưu ngay, rồi thử khôi phục trên staging.

## Kết quả kiểm tra lỗ hổng thư viện (07/12/2026)

**Web (`SMR_FE`, `npm audit --omit=dev`)**: 8 mục. Có bản sửa không đổi phiên bản lớn cho `axios`, `react-router`,
`react-router-dom`, `follow-redirects`, `cross-spawn` — chạy `npm audit fix` (không `--force`), build lại, thử trên
staging. Mục `ws` (qua `socket.io-client`) chỉ dùng khi chạy trên Node, trình duyệt dùng WebSocket có sẵn nên không
ảnh hưởng web; "bản sửa" npm đề xuất là hạ `socket.io-client` xuống 4.2 — không làm.

**App (`APP_SMR_FE`)**: 42 mục, phần lớn nằm trong công cụ build (Metro, Babel, Jest, Expo CLI), không đóng gói vào
app. Sửa triệt để cần nâng Expo SDK — làm riêng khi nâng cấp app, thử kỹ trước khi phát hành.

**Backend (`pip-audit`)**: chưa chạy được trong lần này. Lệnh:
`pip install pip-audit` rồi `pip-audit -r SMR_BE/requirements.txt`.
