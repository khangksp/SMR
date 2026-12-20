# API Docs – BDU Smart Meeting Room (SMR_BE)

> Tài liệu API cho đội FE. Backend Flask, base URL mặc định `http://localhost:5000` (đổi theo `PORT`
> trong `.env` của môi trường bạn đang trỏ tới). Tất cả route REST có prefix `/api/v1`.

## 1. Chuẩn chung

### 1.0. Ngày giờ

Mọi field datetime trong response đều là chuỗi ISO 8601 **có offset UTC rõ ràng**
(vd `2026-08-20T02:00:00+00:00`), không phải giờ local server. Khi gửi datetime lên (tạo cuộc họp...),
gửi ISO 8601 kèm offset hoặc `Z` — `dayjs(value).toISOString()` phía FE là chuẩn xác.

### 1.1. Response envelope

Mọi response REST đều có dạng:

```jsonc
// Thành công
{ "status": "success", "data": <any>, "status_code": 200 }

// Lỗi do input/nghiệp vụ (400) hoặc không tìm thấy (404)
{ "status": "error", "message": "Lý do lỗi bằng tiếng Việt", "status_code": 400 }

// Lỗi hệ thống
{ "status": "error", "message": "...", "status_code": 500 }
```

Luôn đọc `status` để biết thành công hay lỗi, `data`/`message` tương ứng. HTTP status code trả về
khớp với `status_code` trong body.

### 1.2. Xác thực (JWT)

- `POST /api/v1/auth/google` không cần token (đây là bước lấy token).
- **Toàn bộ route còn lại** yêu cầu header:
  ```
  Authorization: Bearer <access_token>
  ```
  `access_token` lấy từ response của `/auth/login`. Token không có refresh token — hết hạn theo
  `JWT_ACCESS_TOKEN_EXPIRES` (mặc định 3600s), hết hạn thì gọi lại `/auth/login`.

### 1.3. Vai trò (theo từng cuộc họp, KHÔNG phải role cố định trên tài khoản)

Một tài khoản có thể là **Thư ký** ở cuộc họp này nhưng là **Thành viên** ở cuộc họp khác. Vai trò
được xác định qua bản ghi `MeetingParticipant` của (meeting_id, user_id):

| Mã | Vai trò |
|---|---|
| `CHU_TRI` | Chủ trì |
| `THU_KY` | Thư ký |
| `DON_VI_THAM_VAN` | Đơn vị tham vấn |
| `THANH_VIEN` | Thành viên |

Nhiều endpoint bên dưới ghi chú **"Quyền: X"** — nghĩa là user gọi API phải có `role = X` trong
chính cuộc họp đó (`meeting_id` trên URL), nếu không sẽ nhận lỗi 400 `"Bạn không có quyền thực hiện
thao tác này trong cuộc họp."`.

Các endpoint ghi **"Quyền: participant"** (đa số route `GET`) không yêu cầu 1 role cụ thể, nhưng
**vẫn yêu cầu user là participant của đúng cuộc họp đó** (có mặt trong `MeetingParticipant`, vai
trò gì cũng được, kể cả `invite_status = CHO_PHAN_HOI`) — không phải "bất kỳ ai đã đăng nhập trong
trường". Gọi với `meeting_id` của 1 cuộc họp mình không tham gia sẽ nhận lỗi 400 (một số route trả
404 để không lộ luôn việc cuộc họp đó có tồn tại hay không) `"Bạn không thuộc cuộc họp này."`.

### 1.4. Upload file

Các endpoint upload (tài liệu, góp ý tham vấn, ghi âm) nhận `multipart/form-data`, field file tên
là **`file`**, các field text khác gửi kèm trong cùng form (không phải JSON).

---

## 2. Auth

**Đăng nhập DUY NHẤT qua Google** — không còn đăng ký/đăng nhập bằng email-password. FE lấy Google
ID token qua Google Identity Services (vd `@react-oauth/google`), gửi thẳng token đó cho BE để xác
thực + đổi lấy JWT nội bộ.

| Method | Path | Quyền | Body | Trả về |
|---|---|---|---|---|
| POST | `/api/v1/auth/google` | - | `{ id_token }` (Google ID token) | `200 { access_token, user }` |
| GET | `/api/v1/auth/me` | đăng nhập | - | `200` User |
| PATCH | `/api/v1/auth/me` | đăng nhập | `{ don_vi_id }` (tự gán đơn vị — `null` để bỏ gán, `don_vi_id` không tồn tại trả `400`) | `200` User |

BE xác thực `id_token` bằng thư viện `google-auth` (kiểm tra chữ ký, `aud` khớp `GOOGLE_CLIENT_ID`,
`email_verified = true`) — token không hợp lệ trả `400`. **Không chặn theo domain**: bất kỳ email
Google đã xác minh nào cũng đăng nhập được. Email không thuộc `GOOGLE_ALLOWED_DOMAINS` (mặc định
`bdu.edu.vn, student.bdu.edu.vn`) được đánh dấu `is_guest = true` — tài khoản khách chỉ tham dự
được cuộc họp khi có lời mời (`MeetingParticipant`), không tự tạo cuộc họp và không được gán vai
trò `CHU_TRI`/`THU_KY`/`DON_VI_THAM_VAN`/`HO_TRO_DIEU_HANH` (xem `services/meeting.py::_ensure_role`
và `services/meetingParticipant.py::add_participant`/`set_assist_role`). User được **tự động tạo**
ở lần đăng nhập Google đầu tiên (không có bước đăng ký riêng); các lần sau cập nhật lại `ho_va_ten`
nếu đổi trên Google và đồng bộ lại `is_guest` theo `GOOGLE_ALLOWED_DOMAINS` hiện tại.

**User object:**
```jsonc
{ "id": 1, "email": "a@bdu.edu.vn", "ho_va_ten": "...", "so_dien_thoai": null,
  "don_vi_id": null, "don_vi": null,
  "is_active": true, "is_guest": false, "created_at": "2026-08-10T02:53:56" }
```
`don_vi_id`/`don_vi` thay cho chuỗi `don_vi` tự do trước đây — trỏ vào danh mục `DonVi` (mục 3.2),
`don_vi` là object lồng `{ id, ten_don_vi, created_at }` hoặc `null` nếu chưa gán.

## 3. Health check

`GET /api/v1/health` → `200 { "status": "ok" }` (không cần token).

## 3.1. Tìm người dùng (`/api/v1/users`)

Phục vụ các UI chọn người (chủ trì/thành viên khi tạo cuộc họp, thêm người tham dự, gán chỗ ngồi...).

| Method | Path | Quyền | Query/Body | Trả về |
|---|---|---|---|---|
| GET | `` | đăng nhập | `search?` (lọc theo tên/email, chứa chuỗi), `don_vi_id?` (lọc theo đơn vị — "chọn cả đơn vị" khi thêm thành viên), `limit?` (mặc định 20, tối đa 50 — 200 nếu có `don_vi_id`) | `200` mảng `User` |
| POST | `/invite` | đăng nhập | `{ email }` | `200` User (có sẵn hoặc vừa tạo) |

`GET` trả về mảng `User` (mục 2), chỉ gồm user `is_active = true`.

`POST /invite` — mời 1 email CHƯA từng đăng nhập vào hệ thống: tạo sẵn 1 User (`is_guest` xác định
theo domain giống hệt lúc đăng nhập Google, `ho_va_ten` tạm = email) để có thể thêm ngay vào cuộc
họp (`MeetingParticipant`) trước khi người đó đăng nhập lần đầu. Khi họ đăng nhập Google bằng đúng
email này (mục 2), `login_with_google()` nhận diện user đã tồn tại theo email — không tạo trùng —
nên thấy ngay các cuộc họp đã được mời từ trước. Nếu email đã có tài khoản, trả về user hiện có
(không tạo lại, không đổi tên). Email sai định dạng trả `400`.

## 3.2. Danh mục đơn vị (`/api/v1/don-vi`)

Danh mục cố định (Phòng Tổng hợp, Viện AIDTI, Ban giám hiệu, nạp sẵn qua `scripts/seed_don_vi.py`)
— User tự gán vào 1 đơn vị trong danh mục này qua `PATCH /api/v1/auth/me` (mục 2), không tự thêm
đơn vị mới qua API (chưa có route CRUD).

| Method | Path | Quyền | Trả về |
|---|---|---|---|
| GET | `` | đăng nhập | `200` mảng `{ id, ten_don_vi, created_at }`, sắp theo tên |

---

## 4. Meeting (`/api/v1/meetings`)

| Method | Path | Quyền | Body |
|---|---|---|---|
| POST | `` | đăng nhập | `{ tieu_de, thoi_gian_bat_dau, thoi_gian_ket_thuc?, dia_diem?, loai_cuoc_hop?, chu_tri_user_id, thu_ky_user_ids?, thanh_vien_user_ids?, don_vi_tham_van_user_ids? }` |
| GET | `` | đăng nhập | Danh sách cuộc họp mà user đang tham dự |
| GET | `/<meeting_id>` | participant | - |
| PUT | `/<meeting_id>` | `THU_KY` | `{ tieu_de?, thoi_gian_bat_dau?, thoi_gian_ket_thuc?, dia_diem? }` |
| DELETE | `/<meeting_id>` | `THU_KY` hoặc `CHU_TRI` | Huỷ cuộc họp (`trang_thai = DA_HUY`) |

Ghi chú khi **tạo cuộc họp**: `thoi_gian_bat_dau`/`thoi_gian_ket_thuc` dùng ISO 8601
(`2026-08-20T09:00:00`). `chu_tri_user_id` tự động thành `CHU_TRI`;
`thanh_vien_user_ids`/`don_vi_tham_van_user_ids` là mảng `user_id` (optional).

`thu_ky_user_ids` (optional) **bổ nhiệm Thư ký ngay lúc lập cuộc họp**: bỏ trống → người tạo là
`THU_KY` như trước; truyền danh sách → những người đó là `THU_KY`, còn người tạo lùi về
`THANH_VIEN` (vẫn nằm trong danh sách tham dự — danh sách cuộc họp lọc theo participant chứ không
theo `created_by`, bỏ hẳn ra là họ mất luôn cuộc họp vừa lập khỏi màn hình của mình).

`loai_cuoc_hop` mặc định `KHONG_BIEU_QUYET`. Người giữ `THU_KY` mà đồng thời là `chu_tri_user_id`
sẽ có **cả 2 vai trò** `THU_KY` và `CHU_TRI` (xem mục 5) — không bị mất vai trò nào.

**Meeting object:**
```jsonc
{ "id": 1, "tieu_de": "...", "thoi_gian_bat_dau": "2026-08-20T09:00:00",
  "thoi_gian_ket_thuc": null, "dia_diem": null,
  "loai_cuoc_hop": "CO_BIEU_QUYET | KHONG_BIEU_QUYET",
  "trang_thai": "DANG_CHUAN_BI_TAI_LIEU|DA_LEN_LICH|DANG_DIEN_RA|DA_KET_THUC|DA_HUY",
  "created_by": 1, "created_at": "..." }
```

## 5. Người tham dự (`/api/v1/meetings/<meeting_id>/participants`)

**Một người có thể giữ NHIỀU vai trò cùng lúc trong 1 cuộc họp** (vd tự tổ chức họp nhỏ: vừa
`THU_KY` vừa `CHU_TRI`) — mỗi user chỉ có **1 dòng participant duy nhất** trong 1 cuộc họp, trường
`roles` là **mảng**, không phải chuỗi đơn. Quyền hạn theo mục 1.3 kiểm tra: chỉ cần user có **1
trong các role được yêu cầu** nằm trong `roles` của họ là đủ.

`HO_TRO_DIEU_HANH` không phải 1 trong 4 vai trò cố định của spec — là quyền **tạm thời** Chủ trì
gán thêm cho 1 người tham dự (xem endpoint `PUT /<participant_id>/assist-role` bên dưới), hiện chỉ
dùng để được phép xem/xử lý "Yêu cầu hỗ trợ" (mục 22) như Chủ trì/Thư ký.

| Method | Path | Quyền | Body |
|---|---|---|---|
| GET | `` | participant | - |
| POST | `` | `THU_KY` hoặc `CHU_TRI` | `{ user_id, role }` — thêm 1 role vào user (nếu user đã có mặt, role mới được **cộng thêm** vào `roles` hiện có, không ghi đè) |
| POST | `/respond` | đăng nhập (chính mình) | `{ status: "DA_CHAP_NHAN" \| "TU_CHOI" }` |
| PUT | `/<participant_id>/assist-role` | `CHU_TRI` | `{ granted: bool }` — gán/bỏ quyền **tạm thời** `HO_TRO_DIEU_HANH` cho 1 người tham dự đang có mặt (không đụng roles khác của họ, không tự gán cho chính Chủ trì) |
| DELETE | `/<participant_id>/roles/<role>` | `THU_KY` hoặc `CHU_TRI` | Bỏ **1 vai trò** của người tham dự, họ **vẫn ở lại** cuộc họp. Bỏ hết vai → lùi về `THANH_VIEN`. Chặn (400 `INVALID_STATE`) nếu đó là người giữ `THU_KY`/`CHU_TRI` **cuối cùng** |
| DELETE | `/<participant_id>` | `THU_KY` | Xoá hẳn user khỏi cuộc họp — chỉ khi `invite_status` còn `CHO_PHAN_HOI` (đã phản hồi lời mời thì giữ lại làm dữ liệu) |

**Chuyển giao `THU_KY`/`CHU_TRI`:** không có endpoint "đổi vai" riêng — bổ nhiệm người kế nhiệm
bằng `POST` (body `{user_id, role}`) rồi bỏ vai của người cũ bằng
`DELETE /<participant_id>/roles/<role>`.
Thứ tự này bắt buộc vì ràng buộc "không được bỏ vai cuối cùng".

**Participant object:**
```jsonc
{ "id": 1, "meeting_id": 1, "user_id": 2, "roles": ["CHU_TRI", "THU_KY"],
  "invite_status": "CHO_PHAN_HOI|DA_CHAP_NHAN|TU_CHOI",
  "attendance_status": "CHUA_DIEM_DANH|CO_MAT|VANG_MAT|UY_QUYEN",
  "delegated_to_user_id": null, "checked_in_at": null, "user": { ...User } }
```

## 6. Chương trình họp (`/api/v1/meetings/<meeting_id>/agenda-items`)

POST/PUT là **multipart/form-data** (không phải JSON) vì có thể kèm file đính kèm.

| Method | Path | Quyền | Body |
|---|---|---|---|
| GET | `` | participant | - |
| POST | `` (multipart) | `THU_KY` | `tieu_de, thu_tu?, mo_ta?, thoi_luong_phut?, nguoi_trinh_bay_user_id?, file?` |
| PUT | `/<item_id>` (multipart) | `THU_KY` | field bất kỳ ở trên (partial update); gửi `file` thì THAY THẾ file cũ; gửi `nguoi_trinh_bay_user_id` rỗng để bỏ chọn |
| DELETE | `/<item_id>` | `THU_KY` | - |
| GET | `/<item_id>/file` | participant | Tải file đính kèm (binary, 404 nếu mục này không có file) |

`nguoi_trinh_bay_user_id` (người trình bày) **phải là 1 participant của chính cuộc họp này** —
400 nếu trỏ tới người ngoài cuộc họp (xem `services/agendaItem.py:_validate_presenter`).

**AgendaItem object:**
```jsonc
{ "id": 1, "meeting_id": 1, "thu_tu": 0, "tieu_de": "...", "mo_ta": null, "thoi_luong_phut": 15,
  "nguoi_trinh_bay_user_id": 3, "nguoi_trinh_bay": { ...User } | null,
  "file_path": "1/agenda/xxx.pptx" | null }
```
`file_path` chỉ mang tính tham khảo — tải qua endpoint `GET .../file` ở trên, không tự ráp URL.

## 7. Tài liệu (`/api/v1/meetings/<meeting_id>/documents`)

Luồng trạng thái tài liệu (mục 4.1.2 tài liệu mô tả):

```
DANG_SOAN --(submit)--> CHO_CHU_TRI_DUYET --(chair-review, approved=true)--> DANG_THAM_VAN
                              |                                                  |
                    (approved=false, về lại DANG_SOAN)                    (feedback)
                                                                                 v
CHO_DUYET_CUOI <--(revise)-- DA_NHAN_GOP_Y
      |
(final-approve) --> DA_CHOT
```

| Method | Path | Quyền | Body |
|---|---|---|---|
| GET | `` | participant | - |
| POST | `` (multipart) | `THU_KY` | `file` + `tieu_de` |
| GET | `/<document_id>` | participant | - |
| GET | `/<document_id>/file` | participant | Tải/xem file gốc của tài liệu (binary, không phải JSON envelope) |
| GET | `/<document_id>/feedback/<feedback_id>/file` | participant | Tải file đính kèm của 1 góp ý (404 nếu góp ý đó không có file) |
| GET | `/<document_id>/versions/<version_id>/file` | participant | Tải file của 1 phiên bản CŨ (xem `previous_versions` trong Document object) |
| POST | `/<document_id>/submit` | `THU_KY` | Gửi Chủ trì duyệt |
| POST | `/<document_id>/chair-review` | `CHU_TRI` | `{ approved: bool, comment? }` |
| POST | `/<document_id>/feedback` (multipart) | `DON_VI_THAM_VAN` | `noi_dung` + `file?` |
| POST | `/<document_id>/revise` (multipart) | `THU_KY` | `tieu_de?` + `file?` (có file mới thì `version` +1, file cũ được lưu vào `previous_versions`, không mất) |
| POST | `/<document_id>/final-approve` | `CHU_TRI` | Chốt tài liệu |

⚠️ Khi **final-approve** khiến TOÀN BỘ tài liệu của cuộc họp đạt `DA_CHOT`, hệ thống **tự động**:
gửi thư mời (email + `Notification`) cho mọi người tham dự, và chuyển `Meeting.trang_thai` sang
`DA_LEN_LICH`. FE không cần gọi thêm API nào cho bước này.

**Document object:**
```jsonc
{ "id": 1, "meeting_id": 1, "tieu_de": "...", "file_path": "1/documents/xxx.pdf",
  "version": 2, "trang_thai": "DANG_SOAN", "chair_comment": null, "uploaded_by": 1,
  "feedbacks": [ { "id": 1, "document_id": 1, "don_vi_tham_van_id": 3, "noi_dung": "...",
    "file_path": "1/feedback/yyy.pdf", "created_at": "..." } ],
  "previous_versions": [ { "id": 1, "document_id": 1, "version": 1, "tieu_de": "...",
    "file_path": "1/documents/v1.pdf", "uploaded_by": 1, "created_at": "..." } ],
  "created_at": "...", "updated_at": "..." }
```
`file_path` là đường dẫn tương đối trong `UPLOAD_DIR` trên server, chỉ mang tính tham khảo — FE
**không tự ráp URL từ `file_path`**, luôn gọi qua endpoint `GET .../file` ở trên (yêu cầu JWT như
mọi route khác, trả thẳng binary + header `Content-Disposition`, không phải JSON envelope).
`chair_comment` là lý do Chủ trì từ chối ở lần `chair-review` gần nhất (`null` nếu chưa từng bị từ
chối, bị ghi đè ở mỗi lần chair-review kế tiếp). `feedbacks` luôn được nhúng kèm trong response của
tài liệu (cả `GET` list lẫn `GET /<document_id>`).

## 8. Sơ đồ chỗ ngồi (`/api/v1/meetings/<meeting_id>/seating-chart`)

| Method | Path | Quyền | Body |
|---|---|---|---|
| GET | `` | participant | Tự tạo chart rỗng nếu chưa có |
| PUT | `` | `THU_KY` | `{ layout: <json bất kỳ, FE tự định nghĩa cấu trúc> }` |
| POST | `/assignments` | `THU_KY` | `{ user_id, vi_tri }` (vd `"A1"`) — `vi_tri` được BE tự `strip()` khoảng trắng thừa |
| DELETE | `/assignments/<assignment_id>` | `THU_KY` | - |

`user_id` **phải là 1 participant của chính cuộc họp này** — 400 nếu gán chỗ ngồi cho người ngoài
cuộc họp (xem `services/seatingChart.py:assign_seat`).

**SeatingChart object:** `{ id, meeting_id, layout, assignments: [{ id, seating_chart_id, user_id, vi_tri, user }] }`
— `layout` do BE lưu nguyên JSON (`db.Column(db.JSON)`), không validate cấu trúc. FE hiện dùng
`{ tableShape?: "rectangle"|"circle"|"u-shape", tableX?, tableY?, tableWidth?, tableHeight?, seats: [{ id: string, label: string, x: number, y: number }] }`
làm danh sách vị trí hợp lệ để chọn khi gán chỗ ngồi — mọi toạ độ (`x`/`y` của ghế, `tableX/Y/Width/Height`
của bàn) là % trong khung thiết kế (0–100), kéo-thả/đổi cỡ tự do thay vì gán cứng vào 1 cạnh hay 1
kích thước cố định (xem `SMR_FE/src/features/meetings/SeatingChartVisual.tsx`).

## 9. Thông báo (`/api/v1/notifications`)

| Method | Path | Body |
|---|---|---|
| GET | `` | Danh sách thông báo của user hiện tại |
| POST | `/<notification_id>/read` | Đánh dấu đã đọc |

**Notification object:** `{ id, user_id, meeting_id, loai, noi_dung, is_read, created_at }`

## 10. Điểm danh (`/api/v1/meetings/<meeting_id>/attendance`)

| Method | Path | Quyền | Body |
|---|---|---|---|
| GET | `` | participant | Thống kê tổng hợp |
| POST | `/check-in` | đăng nhập (tự điểm danh) | `{ status: "CO_MAT"\|"VANG_MAT"\|"UY_QUYEN", delegated_to_user_id? }` |
| PUT | `/participants/<participant_id>` | `CHU_TRI`/`THU_KY`/`HO_TRO_DIEU_HANH` | `{ status, delegated_to_user_id? }` — điểm danh thay người khác |
| PUT | `/bulk` | `CHU_TRI`/`THU_KY`/`HO_TRO_DIEU_HANH` | `{ participant_ids: [...], status: "CO_MAT"\|"VANG_MAT" }` — điểm danh thay NHIỀU người 1 lượt, không hỗ trợ `UY_QUYEN` (mỗi người uỷ quyền cần chỉ định người nhận riêng) |

`delegated_to_user_id` **bắt buộc** khi `status = "UY_QUYEN"`, ở 2 endpoint không-bulk (check-in và điểm danh thay).
Ràng buộc uỷ quyền (400 nếu vi phạm, xem `services/attendance.py:_validate_delegate`):
- Người được uỷ quyền phải là participant của **chính cuộc họp này**, không phải bất kỳ user nào.
- Không được uỷ quyền cho chính mình.
- Không được uỷ quyền cho 1 người **đang cũng uỷ quyền** cho người khác (chặn chuỗi uỷ quyền lòng vòng).

**Response GET (thống kê):**
```jsonc
{ "meeting_id": 1, "total": 5,
  "by_status": { "CHUA_DIEM_DANH": 1, "CO_MAT": 3, "VANG_MAT": 1, "UY_QUYEN": 0 },
  "participants": [ { ...Participant } ] }
```

## 11. Ghi chú cá nhân (`/api/v1/meetings/<meeting_id>/notes`)

Chỉ người tạo mới xem/sửa/xoá được — kể cả Chủ trì/Thư ký cũng không xem được ghi chú của người khác.

| Method | Path | Body |
|---|---|---|
| GET | `?document_id=<id>` (optional) | - |
| POST | `` | `{ noi_dung, document_id? }` |
| PUT | `/<note_id>` | `{ noi_dung }` |
| DELETE | `/<note_id>` | - |

## 12. Đăng ký phát biểu (`/api/v1/meetings/<meeting_id>/speaking-requests`)

| Method | Path | Quyền | Body |
|---|---|---|---|
| GET | `` | participant | Hàng chờ (sắp theo thời gian đăng ký) |
| POST | `` | đăng nhập | Đăng ký phát biểu |
| POST | `/<request_id>/cancel` | chính chủ yêu cầu | Huỷ đăng ký (`DANG_CHO`) hoặc rút lượt đã duyệt khi chưa tới lượt |
| POST | `/<request_id>/decide` | `CHU_TRI`, `THU_KY` | `{ approved: bool }` |
| POST | `/<request_id>/mark-spoken` | `CHU_TRI`, `THU_KY`, hoặc chính người đang nói | Kết thúc lượt, nhường cho người sau |

**SpeakingRequest object:** `{ id, meeting_id, user_id, trang_thai, thu_tu, requested_at, decided_by, decided_at, user }`
— `trang_thai`: `DANG_CHO|DA_CHAP_NHAN|TU_CHOI|DA_HUY|DA_PHAT_BIEU`.

> Khuyến nghị FE dùng **Socket.IO** (mục 15) cho màn hình hàng chờ phát biểu thay vì polling REST —
> mỗi thay đổi đều được broadcast realtime.

## 13. Chia sẻ màn hình & Mic

Backend giữ trạng thái và quyền, tiếng/hình đi thẳng giữa các máy (WebRTC).

**Khoá phát biểu** (một chỗ: `app/services/speakingFloor.py`). Cuộc họp đang diễn ra và thuộc một trong hai trường hợp
thì mới được bật mic / chia sẻ: là Chủ trì hoặc Thư ký; hoặc đã được đồng ý phát biểu **và** đang tới lượt (`luot = 1`).

- Không được phép → `403`, mã `FLOOR_LOCKED`.
- Hết lượt, kết thúc họp, đổi vai trò, bị xoá khỏi cuộc họp, rời phòng quá 8 giây → máy chủ tự tắt mic, dừng chia sẻ.
- `webrtc_signal` của người chưa được phép bị gỡ hướng gửi tiếng/hình (`app/helpers/SdpGate.py`).
- Phía nhận chỉ phát tiếng/hình của người mà `mic-states` / `screen-share` báo đang bật.

`/api/v1/meetings/<meeting_id>/screen-share`:

| Method | Path | Quyền | Body |
|---|---|---|---|
| GET | `` | participant | Phiên đang active (hoặc `null`) |
| POST | `/start` | người đang được phép nói | `{ target_user_id? }` (chỉ `CHU_TRI` được truyền, người đó cũng phải đang được phép nói) |
| POST | `/<session_id>/stop` | chủ phiên, `CHU_TRI`, `THU_KY` | - |

`/api/v1/meetings/<meeting_id>/mic-states`:

| Method | Path | Body |
|---|---|---|
| GET | `` | Danh sách trạng thái mic của mọi người trong cuộc họp (quyền: participant) |
| PUT | `` | `{ target_user_id?, is_muted }` — không truyền `target_user_id` = mic của mình. Tắt mic người khác: `CHU_TRI`, `THU_KY`. Bật mic người khác: chỉ `CHU_TRI`, và người đó phải đang được phép nói |

## 14. Ghi âm cuộc họp (`/api/v1/meetings/<meeting_id>/recordings`)

| Method | Path | Quyền | Body |
|---|---|---|---|
| GET | `` | participant | Danh sách file đã ghi âm |
| GET | `/<recording_id>/file` | participant | Tải/phát file ghi âm gốc (binary, giống `documents/.../file` ở mục 7) |
| POST | `` (multipart) | `THU_KY` hoặc `CHU_TRI` | `file` + `thoi_luong_giay?` |

Đây là endpoint nhận file ghi âm **đã hoàn tất** (không phải streaming) — thiết bị/FE tự ghi âm rồi
upload file lên khi xong.

## 15. Biểu quyết điện tử (`/api/v1/meetings/<meeting_id>/voting-sessions`)

Chỉ áp dụng cho `Meeting.loai_cuoc_hop = "CO_BIEU_QUYET"`. Mỗi cuộc họp chỉ có **1 phiên đang mở**
tại một thời điểm. Phiên **tự động đóng** khi hết `thoi_luong_giay` (server-side timer), không cần
FE gọi API đóng. Đồng hồ đếm ngược "thời gian còn lại" (spec mục 5.8) là tính toán thuần FE từ
`started_at + thoi_luong_giay` (`VotingTab.tsx`) — không có endpoint/field riêng nào cho việc này.

| Method | Path | Quyền | Body |
|---|---|---|---|
| GET | `` | participant | Danh sách phiên của cuộc họp |
| POST | `` | `CHU_TRI` | `{ tieu_de, cac_lua_chon: string[] (>=2), thoi_luong_giay? (mặc định 60) }` |
| GET | `/<session_id>/results` | participant | Kết quả tổng hợp |
| POST | `/<session_id>/vote` | đăng nhập | `{ lua_chon }` — vote lại sẽ **ghi đè** lựa chọn cũ |
| POST | `/<session_id>/close` | `CHU_TRI` | Đóng sớm thủ công |

**Results object:**
```jsonc
{ "session": { "id":1,"meeting_id":1,"tieu_de":"...","cac_lua_chon":["Đồng ý","Không đồng ý"],
    "trang_thai":"DANG_DIEN_RA|DA_KET_THUC","thoi_luong_giay":60,
    "started_at":"...","ended_at":null,"created_by":2 },
  "tally": { "Đồng ý": 3, "Không đồng ý": 1 },
  "total_votes": 4 }
```

## 16. Biên bản cuộc họp (`/api/v1/meetings/<meeting_id>/minutes`)

Luồng: `DU_THAO → (submit) → CHO_DUYET → (chair-review approved=true) → DA_DUYET` (đồng thời
`Meeting.trang_thai` tự chuyển `DA_KET_THUC`), hoặc `approved=false` quay lại `DU_THAO`.

| Method | Path | Quyền | Body |
|---|---|---|---|
| GET | `` | participant | Xem biên bản (kèm thông tin cuộc họp + danh sách tham dự — không lưu trùng) |
| POST | `` | `THU_KY` | Tạo bản nháp (mỗi cuộc họp chỉ 1 biên bản) |
| PUT | `` (multipart) | `THU_KY`, chỉ khi `DU_THAO` | `noi_dung_chinh?, y_kien_thao_luan?, ket_luan_chu_tri?, file?` — gửi `file` thì THAY THẾ file cũ |
| POST | `/submit` | `THU_KY` | Gửi Chủ trì duyệt |
| POST | `/chair-review` | `CHU_TRI` | `{ approved: bool }` — duyệt xong tự gọi `notify_minutes_published` (mục 9, thông báo + email tới toàn bộ người tham dự) |
| GET | `/file` | participant | Tải file đính kèm biên bản (binary, 404 nếu chưa có file) |

**GET response:**
```jsonc
{ "meeting": { ...Meeting }, "participants": [ { ...Participant } ],
  "minutes": { "id":1,"meeting_id":1,"noi_dung_chinh":"...","y_kien_thao_luan":"...",
    "ket_luan_chu_tri":"...","file_path":"1/minutes/xxx.pdf" | null,"trang_thai":"DU_THAO",
    "created_by":1,"approved_by":null,"approved_at":null,"created_at":"...","updated_at":"..." } }
```
(`minutes` là `null` nếu chưa tạo). `file_path` chỉ mang tính tham khảo — tải qua `GET .../file`.

## 17. Tra cứu tổng hợp — dùng cho màn hình chi tiết / sau cuộc họp

`GET /api/v1/meetings/<meeting_id>/summary` (đăng nhập, phải là participant) — gom toàn bộ dữ liệu
1 cuộc họp trong 1 lần gọi, tiện cho màn hình "Xem lại cuộc họp":

```jsonc
{ "meeting": { ... }, "agenda_items": [ ... ], "documents": [ ... ],
  "participants": [ ... ], "voting_results": [ { "session":..., "tally":..., "total_votes":... } ],
  "my_notes": [ ... ],   // chỉ ghi chú của chính user gọi API
  "minutes": { ... } | null }
```

---

## 18. Realtime — Socket.IO

### 18.1. Kết nối & xác thực

```js
import { io } from "socket.io-client";

const socket = io("http://localhost:5000", {
  auth: { token: accessToken },   // JWT giống REST, KHÔNG có "Bearer " ở trước
});
```

Nếu thiếu/sai token, server **từ chối connect** (event `connect_error`). Token không tự refresh
qua socket — nếu access token hết hạn, phải login lại lấy token mới rồi reconnect.

### 18.2. Room theo cuộc họp

Mỗi cuộc họp là 1 room `meeting_<id>` — **phải join trước** khi nhận được broadcast của cuộc họp đó:

```js
socket.emit("join_meeting", { meeting_id: 1 }, (ack) => {
  // ack: { status: "ok" } | { status: "error", message: "..." }
});

socket.emit("leave_meeting", { meeting_id: 1 });
```

`join_meeting` sẽ bị từ chối (`ack.status === "error"`) nếu user không phải participant của cuộc
họp đó. Mọi event khác đều dùng chung dạng gọi: `socket.emit(eventName, payload, ackCallback)` —
ack luôn có `{status, message?}`, và kết quả thật sự (nếu có) được **broadcast** riêng tới cả room
(kể cả người gửi) qua 1 event khác — xem bảng dưới.

### 18.3. Danh sách event

| Emit (client → server) | Payload | Broadcast (server → room) |
|---|---|---|
| `join_meeting` | `{ meeting_id }` | `participant_joined { user_id }` |
| `leave_meeting` | `{ meeting_id }` | `participant_left { user_id }` |
| `attendance_check_in` | `{ meeting_id, status, delegated_to_user_id? }` | `attendance_updated { ...thống kê giống mục 10 }` |
| `speaking_register` | `{ meeting_id }` | `speaking_queue_updated { queue: [...] }` |
| `speaking_cancel` | `{ meeting_id, request_id }` | `speaking_queue_updated { queue: [...] }` |
| `speaking_decide` | `{ meeting_id, request_id, approved }` | `speaking_queue_updated { queue: [...] }` |
| `speaking_mark_spoken` | `{ meeting_id, request_id }` | `speaking_queue_updated { queue: [...] }` |
| `screen_share_start` | `{ meeting_id, target_user_id? }` | `screen_share_changed { ...session }` |
| `screen_share_stop` | `{ meeting_id, session_id }` | `screen_share_changed { ...session }` |
| `mic_set_state` | `{ meeting_id, target_user_id?, is_muted }` | `mic_state_changed { ...state }` |
| `voting_create` | `{ meeting_id, tieu_de, cac_lua_chon, thoi_luong_giay? }` | `voting_started { ...session }` |
| `voting_cast` | `{ meeting_id, session_id, lua_chon }` | `voting_results_updated { session, tally, total_votes }` |
| `voting_close` | `{ meeting_id, session_id }` | `voting_closed { session, tally, total_votes }` |

`speaking_queue_updated` kèm `meeting_id`. Ngoài ra máy chủ báo **riêng** cho người sắp tới lượt và người vừa tới lượt
(room cá nhân, ở trang nào cũng nhận): `speaking_turn { meeting_id, tieu_de, request_id, kind: "next"|"now", cho_nguoi }`.

Yêu cầu hỗ trợ **không** emit qua socket (chỉ có REST — mục 22) vì danh sách hiển thị khác nhau tuỳ
vai trò người xem (thành viên thường chỉ thấy yêu cầu của chính mình). Server chỉ phát 1 event rỗng
`support_request_updated { meeting_id }` tới room để mỗi client tự gọi lại `GET .../support-requests`
theo đúng quyền của mình, tránh lộ dữ liệu người khác qua broadcast.

**Quan trọng:** `voting_closed` cũng có thể được server tự phát (không do ai emit `voting_close`) —
khi phiên hết giờ tự động đóng. FE **luôn phải lắng nghe `voting_closed`** thay vì chỉ dựa vào việc
tự mình gọi `voting_close`.

Ví dụ nghe event:
```js
socket.on("attendance_updated", (stats) => { /* cập nhật UI */ });
socket.on("voting_results_updated", (results) => { /* cập nhật biểu đồ kết quả */ });
```

Mọi hành động ở trên **cũng có REST endpoint tương đương** (mục 7–15) gọi cùng 1 tầng service —
dùng REST cho load dữ liệu ban đầu (khi mở màn hình), dùng Socket.IO để nhận cập nhật realtime sau
đó, tránh phải poll REST liên tục.

---

## 19. Bảng tổng hợp Enum

| Enum | Giá trị |
|---|---|
| Vai trò (`role`) | `CHU_TRI`, `THU_KY`, `DON_VI_THAM_VAN`, `THANH_VIEN`, `HO_TRO_DIEU_HANH` (tạm thời) |
| Trạng thái lời mời (`invite_status`) | `CHO_PHAN_HOI`, `DA_CHAP_NHAN`, `TU_CHOI` |
| Trạng thái điểm danh (`attendance_status`) | `CHUA_DIEM_DANH`, `CO_MAT`, `VANG_MAT`, `UY_QUYEN` |
| Loại cuộc họp (`loai_cuoc_hop`) | `CO_BIEU_QUYET`, `KHONG_BIEU_QUYET` |
| Trạng thái cuộc họp (`trang_thai` của Meeting) | `DANG_CHUAN_BI_TAI_LIEU`, `DA_LEN_LICH`, `DANG_DIEN_RA`, `DA_KET_THUC`, `DA_HUY` |
| Trạng thái tài liệu (`trang_thai` của Document) | `DANG_SOAN`, `CHO_CHU_TRI_DUYET`, `DANG_THAM_VAN`, `DA_NHAN_GOP_Y`, `CHO_DUYET_CUOI`, `DA_CHOT` |
| Trạng thái phát biểu | `DANG_CHO`, `DA_CHAP_NHAN`, `TU_CHOI`, `DA_HUY`, `DA_PHAT_BIEU` |
| Trạng thái phiên chia sẻ màn hình | `ACTIVE`, `ENDED` |
| Trạng thái phiên biểu quyết | `DANG_DIEN_RA`, `DA_KET_THUC` |
| Trạng thái biên bản | `DU_THAO`, `CHO_DUYET`, `DA_DUYET` |
| Loại thông báo (`loai`) | `THU_MOI`, `NHAC_LICH`, `TAI_LIEU_CHOT`, `BIEN_BAN_CONG_BO` |
| Trạng thái yêu cầu hỗ trợ | `CHO_XU_LY`, `DA_XU_LY`, `DA_HUY` |

## 20. Mã lỗi HTTP

| Code | Khi nào |
|---|---|
| 200 / 201 | Thành công |
| 400 | Lỗi input / sai vai trò / sai luồng trạng thái — đọc `message` để hiển thị cho user |
| 401 | Thiếu/sai/hết hạn JWT (`@jwt_required()`) |
| 404 | Không tìm thấy resource (vd `GET /meetings/<id>` với id không tồn tại) |
| 500 | Lỗi hệ thống — không phải lỗi do FE, báo lại BE |

---

## 21. Còn thiếu / cần xác nhận thêm với BE

- Chưa có job nhắc lịch họp trước giờ (Phase 4, chưa triển khai) — không ảnh hưởng API hiện có.
- `Document.chair_comment` là cột mới thêm vào model — nếu DB đang chạy không phải SQLite tạo mới
  qua test/`scripts/init_db.py` (vd MySQL đã tồn tại từ trước), cần tự chạy
  `ALTER TABLE document ADD COLUMN chair_comment TEXT;` vì dự án chưa có Flask-Migrate, `create_all()`
  không tự thêm cột cho bảng đã tồn tại.
- `PUT /meetings/<id>` và `DELETE /meetings/<id>` giờ chặn thao tác khi `trang_thai` đã `DA_HUY`
  hoặc `DA_KET_THUC` (trả 400) — nếu FE có test/luồng cũ giả định thao tác luôn thành công bất kể
  trạng thái, cần cập nhật.
- `DELETE /meetings/<id>/participants/<id>` giờ chặn nếu xoá sẽ làm cuộc họp mất người giữ vai trò
  `THU_KY` hoặc `CHU_TRI` cuối cùng (trả 400).
- Bảng mới `document_version` (lưu lịch sử các phiên bản tài liệu bị `revise` thay thế) — bảng mới
  hoàn toàn nên `create_all()`/`scripts/init_db.py` tự tạo được kể cả trên DB MySQL đã tồn tại,
  không cần thao tác thủ công như cột `chair_comment` ở trên.
- Redis cần chạy để nhận broadcast Socket.IO across nhiều worker process — hỏi BE nếu môi trường
  bạn test không thấy event realtime dù `join_meeting` trả `status: "ok"`.
- `POST /auth/google` cần biến môi trường `GOOGLE_CLIENT_ID` (BE) và `VITE_GOOGLE_CLIENT_ID` (FE)
  trỏ tới cùng 1 OAuth Client ID thật (Google Cloud Console) mới đăng nhập được — hiện đang để
  placeholder, đăng nhập thật sẽ lỗi `400`/`chưa cấu hình` cho tới khi điền Client ID thật vào cả
  2 phía.
- DB cũ (tạo trước khi đổi sang Google-only) còn cột `password_hash` trong bảng `user` không dùng
  nữa — không ảnh hưởng hoạt động, có thể `ALTER TABLE user DROP COLUMN password_hash;` để dọn dẹp
  nếu muốn, không bắt buộc.

---

## 22. Yêu cầu hỗ trợ (`/api/v1/meetings/<meeting_id>/support-requests`)

**Không** nằm trong 13 nhóm chức năng của spec SMR gốc, xây theo yêu cầu bổ sung. Bất kỳ participant nào cũng gửi được; Chủ trì/Thư
ký/người đang giữ quyền tạm thời `HO_TRO_DIEU_HANH` (mục 5) xử lý được.

| Method | Path | Quyền | Body |
|---|---|---|---|
| GET | `` | participant | - (thành viên thường chỉ thấy yêu cầu của **chính mình**; Chủ trì/Thư ký/hỗ trợ điều hành thấy **toàn bộ**) |
| POST | `` | participant | `{ noi_dung, dia_diem? }` |
| POST | `/<request_id>/cancel` | chính người gửi | - (chỉ khi còn `CHO_XU_LY`) |
| POST | `/<request_id>/resolve` | `CHU_TRI`/`THU_KY`/`HO_TRO_DIEU_HANH` | `{ note? }` (chỉ khi còn `CHO_XU_LY`) |

**SupportRequest object:**
```jsonc
{ "id": 1, "meeting_id": 1, "user_id": 2, "noi_dung": "Máy chiếu không lên hình",
  "dia_diem": "Phòng A1", "trang_thai": "CHO_XU_LY|DA_XU_LY|DA_HUY",
  "resolved_by": null, "resolved_note": null,
  "created_at": "...", "resolved_at": null,
  "user": { ...User }, "resolver": null }
```

Realtime: xem mục 18.3 — chỉ phát `support_request_updated { meeting_id }` (không kèm dữ liệu) vì
quyền xem khác nhau theo vai trò, client tự gọi lại GET theo đúng quyền của mình.
