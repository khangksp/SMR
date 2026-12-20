# BDU Smart Meeting Room (SMR) — Project & Mobile API Documentation

> Đối tượng đọc: **Mobile Developer chưa từng đọc source code BE/FE**, và **Backend team** cần biết việc gì phải làm trước khi Mobile bắt đầu code.
> Nguồn: source code thực tế `SMR_BE` (Flask) và `SMR_FE` (React) tại thời điểm viết tài liệu (2026-08-17), đối chiếu với `SMR_BE/API_DOCS.md` và `SMR_BE/ARCHITECTURE_GUIDE.md` đã có sẵn trong repo. Mọi field/endpoint/rule trong tài liệu này đều trích trực tiếp từ code — không suy đoán. Khi không xác định được, ghi rõ `Unknown` / `Not found in source`.
>
> ⚠️ Lưu ý riêng: `SMR_BE/ARCHITECTURE_GUIDE.md` là **template kiến trúc chung rút ra từ 1 dự án KHÁC** (`GV_SYSTEM`/CBGV, ghi rõ ở dòng đầu file đó), không phải tài liệu riêng cho SMR_BE. Nó đúng về *quy ước tầng lớp* (Model → Service → Route) mà SMR_BE cũng tuân theo, nhưng liệt kê 1 số công nghệ (Kafka, X-JWT-Payload gateway, Google Drive) **không tồn tại trong SMR_BE** — tài liệu này đã lọc bỏ phần đó, chỉ giữ lại phần khớp với code SMR_BE thật.

---

## Executive Summary (đọc trước)

1. **Tổng số API REST hiện có**: 83 endpoint (chưa tính Socket.IO).
2. **Số API Web FE đang dùng**: 82/83 (mọi domain đều được UI tiêu thụ). Duy nhất `GET /meetings/<id>/summary` (meeting lookup) được BE expose nhưng **FE không có service/UI nào gọi** — có 1 type `MeetingSummary` định nghĩa sẵn nhưng chết (dead code phía FE).
3. **Số API có thể tái sử dụng thẳng cho Mobile**: ~75/83 (Ready) — response đã là JSON thuần, chuẩn hoá qua 1 envelope duy nhất, business rule đã kiểm tra ở BE.
4. **Số API cần điều chỉnh nhỏ**: ~8 (chủ yếu: thiếu pagination trên các list sẽ phình to theo thời gian — notifications, meetings; format lỗi chỉ có `message` tiếng Việt, không có `code` máy đọc được).
5. **Số API cần tạo mới cho Mobile**: 3 nhóm chính — (a) refresh token / kéo dài phiên đăng nhập, (b) đăng ký/gỡ device token cho push notification, (c) pagination chuẩn cho các danh sách.
6. **Vấn đề quan trọng BE cần xử lý trước khi Mobile code**:
   - Chưa có refresh token — JWT hết hạn sau 3600s (mặc định) bắt đăng nhập lại Google hoàn toàn, trải nghiệm mobile sẽ rất khó chịu nếu không xử lý.
   - Chưa có push notification (không có FCM dù `firebase-admin` có trong `requirements.txt` — dependency khai báo nhưng không có 1 dòng code nào import/dùng nó).
   - Không có pagination ở bất kỳ API list nào (kể cả `GET /notifications`, `GET /meetings`) — sẽ là vấn đề hiệu năng khi dữ liệu lớn dần.
   - WebRTC media (chia sẻ màn hình, mic) hiện chỉ chạy trên browser (mesh P2P qua `getUserMedia`/`getDisplayMedia` + Socket.IO signaling) — Mobile cần tự triển khai lại bằng SDK WebRTC native (vd `react-native-webrtc`), và **chia sẻ màn hình thật trên OS mobile** khó/khác hẳn browser — cần quyết định phạm vi ngay từ đầu (có thể V1 Mobile chỉ hỗ trợ audio, không hỗ trợ screen share).
7. **Đánh giá tổng quan mức độ sẵn sàng của Backend cho Mobile**: **Mostly Ready** — toàn bộ business logic (13+ nhóm chức năng theo spec gốc + các bổ sung) đã hoạt động và có API JSON rõ ràng, chuẩn response nhất quán 100%; các gap chính đều là hạ tầng "thân thiện mobile" (refresh token, push, pagination) chứ không phải thiếu chức năng nghiệp vụ.

---

## 1. Project Overview

**BDU Smart Meeting Room (SMR)** là hệ thống hỗ trợ tổ chức, chuẩn bị tài liệu, điều hành trực tiếp và lưu trữ hồ sơ các cuộc họp nội bộ của trường Đại học Bình Dương (BDU). Hệ thống xoay quanh 1 entity trung tâm là **Meeting (Cuộc họp)**, với vai trò được gán **theo từng cuộc họp** (không phải role cố định toàn hệ thống trên tài khoản):

| Vai trò | Mã | Vai trò | Mã |
|---|---|---|---|
| Chủ trì | `CHU_TRI` | Đơn vị tham vấn | `DON_VI_THAM_VAN` |
| Thư ký | `THU_KY` | Thành viên | `THANH_VIEN` |

Cộng thêm 1 quyền **tạm thời**: `HO_TRO_DIEU_HANH` (Hỗ trợ điều hành) — Chủ trì gán thêm cho 1 người đang tham dự, chỉ dùng để xử lý "Yêu cầu hỗ trợ".

Vòng đời 1 cuộc họp: **Chuẩn bị tài liệu** (soạn → duyệt sơ bộ → tham vấn → hoàn thiện → duyệt cuối) → **Lên lịch** (gửi thư mời tự động khi mọi tài liệu đã chốt) → **Diễn ra** (Chủ trì bấm bắt đầu, mở các tab điểm danh/phát biểu/chia sẻ màn hình/mic/biểu quyết/ghi âm/hỗ trợ) → **Kết thúc** → **Biên bản** (soạn → duyệt → công bố) → **Tra cứu** (API tổng hợp `summary`).

Mục tiêu tài liệu: đủ để Mobile team code app di động dùng lại toàn bộ API Backend hiện có mà không cần đọc source BE/FE.

---

## 2. System Architecture

### Backend (`SMR_BE`)

```text
Framework        : Flask 3.0.3 (Python), tổ chức theo Blueprint — 1 blueprint / domain
Kiến trúc         : 3 tầng cố định: routes/ (HTTP, mỏng) → services/ (business logic, raise
                    ValueError=lỗi input/400, Exception=lỗi hệ thống/500) → models/ (SQLAlchemy,
                    tự to_dict() serialize, KHÔNG dùng Marshmallow/schema riêng)
Database          : MySQL qua PyMySQL
ORM               : Flask-SQLAlchemy — KHÔNG có Flask-Migrate, schema tạo bằng create_all()/
                    scripts/init_db.py; đổi schema bảng đã tồn tại phải ALTER TABLE thủ công
Authentication    : Flask-JWT-Extended (JWT Bearer) + xác thực Google ID token bằng package
                    `google-auth` (google.oauth2.id_token) — KHÔNG có email/password,
                    KHÔNG có refresh token
Realtime          : Flask-SocketIO 5.3.7, dùng Redis làm message queue để broadcast được
                    across nhiều worker process (SOCKETIO_MESSAGE_QUEUE)
Mail              : Flask-Mail (SMTP) — gửi thư mời họp + thông báo công bố biên bản
Background jobs   : APScheduler (BackgroundScheduler dùng chung 1 instance) — hiện chỉ có
                    1 loại job: tự đóng phiên biểu quyết khi hết giờ (job one-shot, tạo lúc
                    runtime, KHÔNG phải cron định kỳ). Không có job nhắc lịch họp trước giờ.
File storage      : Local disk (Config.UPLOAD_DIR, mặc định SMR_BE/uploads/), cấu trúc
                    <meeting_id>/<subfolder>/<uuid4hex>_<tên_file_gốc>; giới hạn TOÀN CỤC
                    MAX_CONTENT_LENGTH = 200MB, không giới hạn theo loại file, không có
                    validate/whitelist đuôi file, không resize ảnh/tạo thumbnail
Push Notification : KHÔNG CÓ — chỉ có Notification lưu trong DB (đọc qua REST) + email
Payment           : Không có
Third-party ĐANG DÙNG THẬT: Google Identity (đăng nhập), SMTP server (Mail)
```

**Dependency khai báo trong `requirements.txt` nhưng KHÔNG có bất kỳ import nào trong `app/` (đã grep toàn bộ mã nguồn để xác nhận)** — nếu Mobile/BE team đọc `requirements.txt` và nghĩ các tính năng dưới đây đã có sẵn thì **không đúng**, đây là dependency "chết" (rác thừa từ lúc khởi tạo project, có lẽ copy từ template dự án khác):

| Dependency | Tính năng ngỡ có | Thực tế |
|---|---|---|
| `firebase-admin` | Push notification (FCM) | Không dùng — 0 import trong `app/` |
| `google-api-python-client` | Google Drive integration | Không dùng — 0 import trong `app/` |
| `celery` | Background task queue | Không dùng — 0 import trong `app/` (chỉ APScheduler đang chạy thật) |
| `openpyxl`, `python-docx`, `pandas` | Xuất file Excel/Word, xử lý dữ liệu | Không thấy sử dụng trong `app/` — `Unknown`, cần hỏi BE để chắc chắn 100% (không loại trừ dùng ở script ngoài `app/`, vd `scripts/`) |
| `Pillow` | Xử lý/resize ảnh | Không dùng trong `app/` |

### Web Frontend (`SMR_FE`)

```text
Framework         : React 19 + TypeScript, build bằng Vite
Routing           : react-router-dom v7
State management  : Zustand (chỉ dùng cho auth store) + TanStack Query (server-state/cache)
UI kit            : Ant Design 6
API client        : axios, wrapper riêng tại src/api/client.ts
Authentication    : @react-oauth/google (Google Identity Services) → gửi id_token cho BE
Realtime          : socket.io-client
```

**FE API client (`src/api/client.ts`)** — hành vi Mobile cần tái tạo tương đương:
- `baseURL` từ biến môi trường `VITE_API_BASE_URL` (mặc định `http://localhost:5000/api/v1`).
- Request interceptor: tự gắn header `Authorization: Bearer <token>` nếu có token trong `localStorage` (key `smr_access_token`).
- Response interceptor: nếu HTTP 401 → xoá token đã lưu + điều hướng về `/login` ngay lập tức (không thử refresh — vì không có refresh token).
- Helper `request<T>()` tự "unwrap" field `data` khỏi envelope `{status, data, status_code}`.
- Helper `downloadFile()`/`fetchFileBlobUrl()`: các endpoint tải file **không** trả JSON, phải gọi kèm header `Authorization` (không thể mở thẳng URL trong `<img>`/browser vì thiếu token) rồi tự lưu/hiển thị dưới dạng blob.

---

## 3. Business Domains

19 domain nghiệp vụ (tương ứng 19 blueprint BE + 19 service file FE):

| Domain | Mục đích | Entity chính | FE dùng ở |
|---|---|---|---|
| Auth | Đăng nhập Google, lấy JWT | User | `LoginPage`, `authStore` |
| User | Tìm người dùng (chọn chủ trì/thành viên...) | User | mọi modal chọn người |
| Meeting | CRUD + vòng đời cuộc họp (start/end/cancel) | Meeting | `MeetingListPage`, `MeetingDetailPage`, `CreateMeetingPage` |
| MeetingParticipant | Người tham dự, vai trò, phản hồi lời mời, quyền tạm thời | MeetingParticipant | `ParticipantsCard`, `AddParticipantModal` |
| AgendaItem | Chương trình họp (mục nghị sự) + file đính kèm | AgendaItem | `AgendaItemsCard`, `AgendaItemModal` |
| Document | Vòng đời tài liệu: soạn→duyệt→tham vấn→hoàn thiện→chốt | Document, DocumentFeedback, DocumentVersion | `DocumentsTab`, `UploadDocumentModal`, `DocumentFeedbackModal`, `ReviseDocumentModal` |
| SeatingChart | Sơ đồ chỗ ngồi cuộc họp | SeatingChart, SeatingAssignment | `SeatingTab`, `AssignSeatModal` |
| Notification | Thông báo trong hệ thống (thư mời, biên bản công bố...) | Notification | `NotificationsPage` |
| Attendance | Điểm danh (tự/hộ/hàng loạt), uỷ quyền | (dùng chung MeetingParticipant) | `AttendanceTab`, `DelegateAttendanceModal` |
| PersonalNote | Ghi chú cá nhân, có thể ghim lên trang PDF tài liệu | PersonalNote | `NotesTab`, `DocumentAnnotationViewer` |
| SpeakingRequest | Hàng chờ đăng ký phát biểu | SpeakingRequest | `SpeakingQueueCard` |
| ScreenShare | Trạng thái ai đang chia sẻ màn hình (không xử lý media) | ScreenShareSession | `InMeetingTab`, `MeetingStage` |
| MicState | Trạng thái mic mute/unmute từng người | MicState | `MicStatesCard` |
| MeetingRecording | Upload/nghe lại file ghi âm cuộc họp | MeetingRecording | `RecordingTab`, `UploadRecordingModal` |
| VotingSession | Biểu quyết điện tử (chỉ áp dụng cuộc họp `CO_BIEU_QUYET`) | VotingSession, Vote | `VotingTab`, `CreateVotingSessionModal` |
| MeetingMinutes | Biên bản cuộc họp: soạn→duyệt | MeetingMinutes | `MinutesTab` |
| MeetingLookup | API tổng hợp 1 cuộc họp (`summary`) | — (gộp từ các domain khác) | **Không dùng ở FE** (dead trên FE, còn API) |
| Opinion | Ý kiến tự do gắn với cuộc họp/tài liệu | Opinion | `OpinionsTab` |
| Room | Quản lý phòng họp + sơ đồ chỗ ngồi mặc định của phòng | Room | `RoomsPage`, `RoomFormModal`, `RoomSeatLayoutModal` |
| SupportRequest | Yêu cầu hỗ trợ kỹ thuật trong lúc họp | SupportRequest | `SupportRequestsCard` |

Business rule quan trọng đáng chú ý (không suy đoán — trích trực tiếp từ service):
- 1 người có thể giữ **nhiều vai trò cùng lúc** trong 1 cuộc họp (`MeetingParticipant.roles` là mảng). Người tạo cuộc họp tự động là `THU_KY`; nếu tự chọn mình làm `chu_tri_user_id` thì có cả `THU_KY` và `CHU_TRI`.
- Quyền `participant`-only (không yêu cầu role cụ thể) **vẫn bắt buộc** user có mặt trong `MeetingParticipant` của đúng cuộc họp đó — gọi API với `meeting_id` của cuộc họp mình không tham gia → lỗi 400/404.
- Không thể xoá 1 participant nếu họ là người giữ vai trò `THU_KY`/`CHU_TRI` **cuối cùng** của cuộc họp.
- Chỉ xoá được participant khi `invite_status` còn `CHO_PHAN_HOI` (đã phản hồi thì giữ lại làm dữ liệu).
- Uỷ quyền điểm danh (`UY_QUYEN`): người nhận uỷ quyền phải là participant của chính cuộc họp, không được tự uỷ quyền cho mình, không được uỷ quyền cho người đang uỷ quyền cho người khác (chặn chuỗi).
- Chủ trì có **toàn quyền** với tài liệu: `chair-review` có thể `skip_consultation=true` để chốt luôn không qua tham vấn; `force-finalize` cho phép chốt tài liệu ngay ở bất kỳ bước nào sau khi đã duyệt sơ bộ (đang tham vấn/đã nhận góp ý/chờ duyệt cuối).
- Khi **toàn bộ** tài liệu của 1 cuộc họp đạt trạng thái `DA_CHOT`, hệ thống **tự động** gửi thư mời (Notification + email) và chuyển `Meeting.trang_thai` sang `DA_LEN_LICH` — Mobile không cần gọi thêm API nào cho bước này.
- Ghi chú cá nhân (`PersonalNote`): chỉ người tạo xem/sửa/xoá được — kể cả Chủ trì/Thư ký cũng không xem được ghi chú người khác.
- Phiên biểu quyết: mỗi cuộc họp chỉ 1 phiên đang mở tại 1 thời điểm; **tự động đóng** khi hết `thoi_luong_giay` (job APScheduler one-shot phía server) — Mobile phải lắng nghe realtime, không thể chỉ dựa vào việc tự gọi API đóng.

---

## 4. Main User Flows

### 4.1. Đăng nhập

```mermaid
sequenceDiagram
    participant App as Mobile App
    participant Google as Google Identity
    participant BE as SMR Backend

    App->>Google: Đăng nhập Google (native SDK)
    Google-->>App: id_token (Google ID token, JWT)
    App->>BE: POST /auth/google { id_token }
    BE->>BE: Verify chữ ký + aud=GOOGLE_CLIENT_ID + domain email hợp lệ
    BE-->>App: 200 { access_token, user }
    App->>App: Lưu access_token (secure storage)
    App->>BE: GET /auth/me (Bearer access_token)
    BE-->>App: 200 User
```

### 4.2. Chuẩn bị & duyệt tài liệu trước họp (vai trò Thư ký/Chủ trì/Đơn vị tham vấn)

```mermaid
flowchart LR
    A["THU_KY: POST .../documents (upload)"] --> B["THU_KY: POST .../submit"]
    B --> C["CHU_TRI: POST .../chair-review"]
    C -- "approved=false" --> A
    C -- "approved=true, skip_consultation=true" --> F["DA_CHOT"]
    C -- "approved=true" --> D["DON_VI_THAM_VAN: POST .../feedback"]
    D --> E["THU_KY: POST .../revise"]
    E --> G["CHU_TRI: POST .../final-approve"]
    G --> F
    C -.-> H["CHU_TRI: POST .../force-finalize (bất kỳ lúc nào sau chair-review)"]
    H --> F
    F --> I["Nếu TOÀN BỘ tài liệu DA_CHOT: tự động gửi thư mời + Meeting -> DA_LEN_LICH"]
```

### 4.3. Điều hành cuộc họp trực tiếp (sau khi Chủ trì bấm Start)

```mermaid
flowchart TD
    S["CHU_TRI: POST /meetings/:id/start (DA_LEN_LICH -> DANG_DIEN_RA)"] --> J["App join Socket.IO room meeting_:id"]
    J --> K1["Điểm danh: POST .../attendance/check-in"]
    J --> K2["Đăng ký phát biểu: POST .../speaking-requests"]
    J --> K3["Chia sẻ màn hình / Mic: POST .../screen-share, PUT .../mic-states"]
    J --> K4["Biểu quyết (nếu CO_BIEU_QUYET): POST .../voting-sessions, .../vote"]
    J --> K5["Yêu cầu hỗ trợ: POST .../support-requests"]
    K1 & K2 & K3 & K4 & K5 --> L["Nhận broadcast realtime tương ứng qua Socket.IO"]
    L --> E["CHU_TRI: POST /meetings/:id/end (DANG_DIEN_RA -> DA_KET_THUC)"]
```

### 4.4. Biên bản sau họp

```mermaid
flowchart LR
    A["THU_KY: POST .../minutes (tạo bản nháp DU_THAO)"] --> B["THU_KY: PUT .../minutes (điền nội dung)"]
    B --> C["THU_KY: POST .../minutes/submit (-> CHO_DUYET)"]
    C --> D["CHU_TRI: POST .../minutes/chair-review"]
    D -- approved=false --> B
    D -- approved=true --> E["DA_DUYET + Meeting -> DA_KET_THUC + gửi thông báo/email công bố cho toàn bộ tham dự"]
```

---

## 5. Authentication

### 5.1. Cơ chế

- **Đăng nhập DUY NHẤT qua Google OAuth**, giới hạn domain email (mặc định `@bdu.edu.vn`, `@student.bdu.edu.vn`, cấu hình qua `GOOGLE_ALLOWED_DOMAINS`). Không có đăng ký/đăng nhập bằng email-password.
- App lấy **Google ID token** qua Google Identity Services (native SDK), gửi thẳng cho BE.
- BE verify token bằng `google-auth` (kiểm tra chữ ký, `aud` khớp `GOOGLE_CLIENT_ID`, `email_verified=true`, domain email hợp lệ) rồi đổi lấy **JWT nội bộ** (Flask-JWT-Extended).
- User được **tự động tạo** ở lần đăng nhập Google đầu tiên — không có bước đăng ký riêng. Lần sau chỉ cập nhật lại `ho_va_ten` nếu đổi trên Google.

### 5.2. Trả lời trực tiếp các câu hỏi bắt buộc (Phase 10)

| Câu hỏi | Trả lời |
|---|---|
| Mobile lưu token thế nào? | Contract chỉ quy định: gửi lại đúng `access_token` trong header `Authorization: Bearer <token>` ở mọi request (trừ `/auth/google`). Cơ chế lưu trữ cụ thể do Mobile tự quyết — khuyến nghị Keychain (iOS) / EncryptedSharedPreferences hoặc Keystore (Android), KHÔNG lưu plaintext như FE web hiện tại (localStorage — chấp nhận được cho web, không nên copy nguyên cho mobile). |
| Khi access token hết hạn thì flow nào xảy ra? | BE trả `401 { status: "error", message: "Token đã hết hạn", status_code: 401 }`. **Không có refresh token** — flow hiện tại (cả FE web) là bắt đăng nhập lại từ đầu (Google OAuth lại). Token sống `JWT_ACCESS_TOKEN_EXPIRES` giây, mặc định **3600s (1 giờ)**. |
| Refresh token API là gì? | `Not defined in current source` — không tồn tại. Xem mục 14 (Recommended). |
| API nào yêu cầu authentication? | Tất cả trừ `POST /auth/google` và `GET /health`. |
| API nào public? | `POST /auth/google`, `GET /health`. |
| API nào phụ thuộc role/permission? | Có — theo bảng Phase 6 dưới, cột "Authorization". Role kiểm tra theo `MeetingParticipant.roles` của **đúng meeting_id trên URL**, không phải role toàn cục. |

### 5.3. Không có (đã xác nhận qua source, không suy đoán)

`Not defined in current source`: Logout server-side (không có endpoint invalidate token — logout chỉ là xoá token phía client), Refresh token, OTP, Social login khác ngoài Google, Device/session management, Password reset (không có password).

### 5.4. Realtime auth (Socket.IO)

```js
const socket = io(SOCKET_URL, { auth: { token: accessToken } }); // JWT giống REST, KHÔNG có "Bearer " ở trước
```
Token sai/thiếu → server từ chối connect (`connect_error`). Token không tự refresh qua socket khi hết hạn giữa chừng — phải đăng nhập lại lấy token mới rồi reconnect.

---

## 6. API Inventory

Base URL mặc định: `http://localhost:5000/api/v1` (đổi theo `PORT`/domain triển khai thật). Toàn bộ path dưới đây là phần sau `/api/v1`.

**Cách đọc cột Authorization**: `-` = public; `login` = chỉ cần JWT hợp lệ; `participant` = JWT hợp lệ + phải là participant của `meeting_id` trên URL; `ROLE` cụ thể = phải có role đó trong `MeetingParticipant.roles` của meeting đó.

### 6.1. Auth & User

| Method | Endpoint | Authorization | Request | Mobile Ready |
|---|---|---|---|---|
| POST | `/auth/google` | - | `{ id_token }` | Yes |
| GET | `/auth/me` | login | - | Yes |
| GET | `/health` | - | - | Yes |
| GET | `/users?search=&limit=` | login | query: `search?`, `limit?` (mặc định 20, tối đa 50) | Yes |

### 6.2. Meeting

| Method | Endpoint | Authorization | Request | Mobile Ready |
|---|---|---|---|---|
| POST | `/meetings` | login | `{ tieu_de, thoi_gian_bat_dau, thoi_gian_ket_thuc?, dia_diem?, room_id?, loai_cuoc_hop?, chu_tri_user_id, thanh_vien_user_ids?, don_vi_tham_van_user_ids? }` | Yes |
| GET | `/meetings` | login | Danh sách cuộc họp user đang tham dự | Minor Adjustment (thiếu pagination) |
| GET | `/meetings/<id>` | participant | - | Yes |
| PUT | `/meetings/<id>` | `THU_KY` | `{ tieu_de?, thoi_gian_bat_dau?, thoi_gian_ket_thuc?, dia_diem?, room_id? }` | Yes |
| POST | `/meetings/<id>/start` | `CHU_TRI` | - (chỉ khi `DA_LEN_LICH`) | Yes |
| POST | `/meetings/<id>/end` | `CHU_TRI` | - (chỉ khi `DANG_DIEN_RA`) | Yes |
| DELETE | `/meetings/<id>` | `THU_KY` hoặc `CHU_TRI` | Huỷ (`trang_thai=DA_HUY`), chặn nếu đã `DA_HUY`/`DA_KET_THUC` | Yes |
| GET | `/meetings/<id>/summary` | participant | Gộp toàn bộ dữ liệu 1 cuộc họp (xem 6.10) | Ready (nhưng **FE web không dùng** — chỉ dùng riêng cho tra cứu sau họp) |

### 6.3. Participants & Agenda

| Method | Endpoint | Authorization | Request | Mobile Ready |
|---|---|---|---|---|
| GET | `/meetings/<id>/participants` | participant | - | Yes |
| POST | `/meetings/<id>/participants` | `THU_KY`/`CHU_TRI` | `{ user_id, role }` | Yes |
| POST | `/meetings/<id>/participants/respond` | login (chính mình) | `{ status: DA_CHAP_NHAN\|TU_CHOI }` | Yes |
| PUT | `/meetings/<id>/participants/<pid>/assist-role` | `CHU_TRI` | `{ granted: bool }` | Yes |
| DELETE | `/meetings/<id>/participants/<pid>` | `THU_KY` | Chỉ khi `invite_status=CHO_PHAN_HOI` | Yes |
| GET | `/meetings/<id>/agenda-items` | participant | - | Yes |
| POST | `/meetings/<id>/agenda-items` (multipart) | `THU_KY` | `tieu_de, thu_tu?, mo_ta?, thoi_luong_phut?, nguoi_trinh_bay_user_id?, file?` | Yes |
| PUT | `/meetings/<id>/agenda-items/<item_id>` (multipart) | `THU_KY` | partial update, field bất kỳ ở trên | Yes |
| GET | `/meetings/<id>/agenda-items/<item_id>/file` | participant | Binary download | Yes (xem 11) |
| DELETE | `/meetings/<id>/agenda-items/<item_id>` | `THU_KY` | - | Yes |

### 6.4. Document (12 endpoint)

| Method | Endpoint | Authorization | Request | Mobile Ready |
|---|---|---|---|---|
| GET | `/meetings/<id>/documents` | participant | - | Yes |
| POST | `/meetings/<id>/documents` (multipart) | `THU_KY` | `file` + `tieu_de` | Yes |
| GET | `/meetings/<id>/documents/<doc_id>` | participant | - | Yes |
| GET | `/meetings/<id>/documents/<doc_id>/file` | participant | Binary | Yes |
| GET | `/meetings/<id>/documents/<doc_id>/versions/<vid>/file` | participant | Binary (bản cũ) | Yes |
| GET | `/meetings/<id>/documents/<doc_id>/feedback/<fid>/file` | participant | Binary (404 nếu góp ý không có file) | Yes |
| POST | `/meetings/<id>/documents/<doc_id>/submit` | `THU_KY` | - | Yes |
| POST | `/meetings/<id>/documents/<doc_id>/chair-review` | `CHU_TRI` | `{ approved, comment?, skip_consultation? }` | Yes |
| POST | `/meetings/<id>/documents/<doc_id>/force-finalize` | `CHU_TRI` | - | Yes |
| POST | `/meetings/<id>/documents/<doc_id>/feedback` (multipart) | `DON_VI_THAM_VAN` | `noi_dung` + `file?` | Yes |
| POST | `/meetings/<id>/documents/<doc_id>/revise` (multipart) | `THU_KY` | `tieu_de?` + `file?` | Yes |
| POST | `/meetings/<id>/documents/<doc_id>/final-approve` | `CHU_TRI` | - | Yes |

### 6.5. SeatingChart & Room

| Method | Endpoint | Authorization | Request | Mobile Ready |
|---|---|---|---|---|
| GET | `/meetings/<id>/seating-chart` | participant | Tự tạo rỗng nếu chưa có | Yes |
| PUT | `/meetings/<id>/seating-chart` | `THU_KY` | `{ layout: any }` (FE tự định nghĩa cấu trúc) | Yes |
| POST | `/meetings/<id>/seating-chart/assignments` | `THU_KY` | `{ user_id, vi_tri }` | Yes |
| DELETE | `/meetings/<id>/seating-chart/assignments/<aid>` | `THU_KY` | - | Yes |
| GET | `/rooms` | login | - | Yes |
| POST | `/rooms` | login | `{ ten_phong, suc_chua, vi_tri, trang_thai?, ghi_chu? }` | Yes |
| PUT | `/rooms/<id>` | login | field bất kỳ ở trên | Yes |
| PUT | `/rooms/<id>/seat-layout` | login | `{ layout: any }` | Yes |
| DELETE | `/rooms/<id>` | login | - | Yes |

> ⚠️ Lưu ý: `room.py` **không kiểm tra role/quyền gì thêm ngoài `@jwt_required()`** — bất kỳ user đã đăng nhập nào cũng CRUD được phòng họp (không giới hạn admin). Xem mục 18 (Backend Tasks) — cân nhắc có nên siết quyền này lại trước khi mở cho Mobile hay không.

### 6.6. Notification, Attendance, PersonalNote

| Method | Endpoint | Authorization | Request | Mobile Ready |
|---|---|---|---|---|
| GET | `/notifications` | login | Toàn bộ thông báo của user | Minor Adjustment (thiếu pagination) |
| POST | `/notifications/<id>/read` | login | - | Yes |
| GET | `/meetings/<id>/attendance` | participant | Thống kê tổng hợp | Yes |
| POST | `/meetings/<id>/attendance/check-in` | login (tự) | `{ status, delegated_to_user_id? }` | Yes |
| PUT | `/meetings/<id>/attendance/participants/<pid>` | `CHU_TRI`/`THU_KY`/`HO_TRO_DIEU_HANH` | `{ status, delegated_to_user_id? }` | Yes |
| PUT | `/meetings/<id>/attendance/bulk` | `CHU_TRI`/`THU_KY`/`HO_TRO_DIEU_HANH` | `{ participant_ids: [], status: CO_MAT\|VANG_MAT }` | Yes |
| GET | `/meetings/<id>/notes?document_id=` | login (chỉ note của mình) | - | Yes |
| POST | `/meetings/<id>/notes` | login | `{ noi_dung, document_id?, page_number?, pos_x?, pos_y?, width?, height? }` | Yes |
| PUT | `/meetings/<id>/notes/<note_id>` | chính chủ | `{ noi_dung }` | Yes |
| DELETE | `/meetings/<id>/notes/<note_id>` | chính chủ | - | Yes |

### 6.7. SpeakingRequest, ScreenShare, MicState, Recording

| Method | Endpoint | Authorization | Request | Mobile Ready |
|---|---|---|---|---|
| GET | `/meetings/<id>/speaking-requests` | participant | Hàng chờ | Yes |
| POST | `/meetings/<id>/speaking-requests` | login | - | Yes |
| POST | `/meetings/<id>/speaking-requests/<rid>/cancel` | chính chủ | Khi `DANG_CHO`, hoặc đã duyệt mà chưa tới lượt | Yes |
| POST | `/meetings/<id>/speaking-requests/<rid>/decide` | `CHU_TRI`, `THU_KY` | `{ approved }` | Yes |
| POST | `/meetings/<id>/speaking-requests/<rid>/mark-spoken` | `CHU_TRI`, `THU_KY`, người đang nói | - | Yes |
| GET | `/meetings/<id>/screen-share` | participant | Phiên active hoặc `null` | Needs Change cho Mobile — xem mục 11 |
| POST | `/meetings/<id>/screen-share/start` | người đang được phép nói (API_DOCS mục 13) | `{ target_user_id? }` | Needs Change |
| POST | `/meetings/<id>/screen-share/<sid>/stop` | chủ phiên, `CHU_TRI`, `THU_KY` | - | Needs Change |
| GET | `/meetings/<id>/mic-states` | participant | - | Yes (trạng thái); media thật cần WebRTC riêng |
| PUT | `/meetings/<id>/mic-states` | người đang được phép nói (tự); `CHU_TRI`/`THU_KY` tắt hộ. Chưa được phép → 403 `FLOOR_LOCKED` | `{ target_user_id?, is_muted }` | Yes |
| GET | `/meetings/<id>/recordings` | participant | - | Yes |
| GET | `/meetings/<id>/recordings/<rid>/file` | participant | Binary audio | Yes |
| POST | `/meetings/<id>/recordings` (multipart) | `THU_KY`/`CHU_TRI` | `file` + `thoi_luong_giay?` | Yes (upload file đã ghi xong, không phải streaming) |

### 6.8. Voting, Minutes, Opinion, SupportRequest

| Method | Endpoint | Authorization | Request | Mobile Ready |
|---|---|---|---|---|
| GET | `/meetings/<id>/voting-sessions` | participant | - | Yes |
| POST | `/meetings/<id>/voting-sessions` | `CHU_TRI` | `{ tieu_de, cac_lua_chon: string[>=2], thoi_luong_giay? }` (mặc định 60s) | Yes |
| GET | `/meetings/<id>/voting-sessions/<sid>/results` | participant | - | Yes |
| POST | `/meetings/<id>/voting-sessions/<sid>/vote` | login | `{ lua_chon }` (vote lại ghi đè) | Yes |
| POST | `/meetings/<id>/voting-sessions/<sid>/close` | `CHU_TRI` | Đóng sớm thủ công | Yes |
| GET | `/meetings/<id>/minutes` | participant | `{ meeting, participants, minutes }` | Yes |
| POST | `/meetings/<id>/minutes` | `THU_KY` | Tạo bản nháp (1 cuộc họp chỉ 1 biên bản) | Yes |
| PUT | `/meetings/<id>/minutes` (multipart) | `THU_KY`, chỉ khi `DU_THAO` | `noi_dung_chinh?, y_kien_thao_luan?, ket_luan_chu_tri?, file?` | Yes |
| GET | `/meetings/<id>/minutes/file` | participant | Binary | Yes |
| POST | `/meetings/<id>/minutes/submit` | `THU_KY` | - | Yes |
| POST | `/meetings/<id>/minutes/chair-review` | `CHU_TRI` | `{ approved }` | Yes |
| GET | `/meetings/<id>/opinions` | participant | - | Yes |
| POST | `/meetings/<id>/opinions` | participant | `{ noi_dung, document_id? }` | Yes |
| GET | `/meetings/<id>/support-requests` | participant | Thành viên chỉ thấy của mình; Chủ trì/Thư ký/Hỗ trợ điều hành thấy toàn bộ | Yes |
| POST | `/meetings/<id>/support-requests` | participant | `{ noi_dung, dia_diem? }` | Yes |
| POST | `/meetings/<id>/support-requests/<rid>/cancel` | chính người gửi | Chỉ khi `CHO_XU_LY` | Yes |
| POST | `/meetings/<id>/support-requests/<rid>/resolve` | `CHU_TRI`/`THU_KY`/`HO_TRO_DIEU_HANH` | `{ note? }` | Yes |

### 6.9. Realtime — Socket.IO events

| Emit (client → server) | Payload | Broadcast (server → room `meeting_<id>`) |
|---|---|---|
| `join_meeting` | `{ meeting_id }` | `participant_joined { user_id }` |
| `leave_meeting` | `{ meeting_id }` | `participant_left { user_id }` |
| `attendance_check_in` | `{ meeting_id, status, delegated_to_user_id? }` | `attendance_updated { ...stats }` |
| `speaking_register` / `_cancel` / `_decide` / `_mark_spoken` | tương ứng REST | `speaking_queue_updated { meeting_id, queue: [] }`; báo riêng người tới lượt: `speaking_turn { meeting_id, kind, cho_nguoi }` |
| `screen_share_start` / `_stop` | tương ứng REST | `screen_share_changed { ...session }` |
| `mic_set_state` | `{ meeting_id, target_user_id?, is_muted }` | `mic_state_changed { ...state }` |
| `voting_create` / `_cast` / `_close` | tương ứng REST | `voting_started` / `voting_results_updated` / `voting_closed` |
| — (chỉ REST) | — | `support_request_updated { meeting_id }` (rỗng, client tự GET lại) |

> **Phát hiện quan trọng khi đối chiếu FE thật**: Web FE **không dùng bất kỳ event emit nào ở trên ngoài `join_meeting`/`leave_meeting`** — mọi hành động ghi dữ liệu (điểm danh, phát biểu, chia sẻ màn hình, mic, biểu quyết) đều gọi qua **REST**, Socket.IO chỉ dùng để **nhận** broadcast kết quả (đỡ phải poll REST liên tục). Mobile nên theo đúng pattern này: **ghi dữ liệu qua REST, nghe cập nhật qua Socket.IO** — dùng socket-emit để ghi (`voting_create`, `speaking_register`...) tuy BE có hỗ trợ nhưng **chưa được kiểm chứng thực tế qua FE hiện tại**, rủi ro cao hơn REST đã dùng ổn định.
> FE còn 1 event tự định nghĩa **`webrtc_signal`** (`{meeting_id, to_user_id, kind: offer|answer|ice-candidate, payload}`) dùng riêng để relay tín hiệu thiết lập kết nối WebRTC P2P — không có trong tài liệu BE gốc, xác nhận thêm với BE nếu Mobile cũng cần dùng lại cơ chế media P2P này.
> `voting_closed` có thể được **server tự phát** (phiên hết giờ tự đóng) — Mobile phải luôn lắng nghe, không chỉ dựa vào việc tự đóng.

### 6.10. `GET /meetings/<id>/summary` — response gộp

```jsonc
{
  "meeting": { /* Meeting */ },
  "agenda_items": [ /* AgendaItem[] */ ],
  "documents": [ /* Document[] */ ],
  "participants": [ /* MeetingParticipant[] */ ],
  "voting_results": [ { "session": {...}, "tally": {...}, "total_votes": 0 } ],
  "my_notes": [ /* chỉ PersonalNote của chính user gọi API */ ],
  "minutes": { /* MeetingMinutes */ } | null
}
```
Tiện cho màn hình "Tra cứu / Xem lại cuộc họp" — gom 1 lần gọi thay vì 6-7 request riêng lẻ. **Khuyến nghị Mobile ưu tiên dùng endpoint này** cho màn hình chi tiết sau họp dù FE web hiện chưa dùng tới.

---

## 7. Mobile API Contract

Áp dụng cho mọi endpoint ở mục 6: response luôn nằm trong envelope chuẩn (mục 10). Dưới đây là contract chi tiết cho các luồng phức tạp/không hiển nhiên; các CRUD đơn giản còn lại tra bảng mục 6 + object tương ứng ở mục 8 (Data Models) là đủ để implement.

### 7.1. Đăng nhập

```text
POST /api/v1/auth/google
Authentication: Public
```
Request:
```json
{ "id_token": "eyJhbGciOi..." }
```
Response 200:
```json
{
  "status": "success",
  "data": {
    "access_token": "eyJhbGciOi...",
    "user": {
      "id": 1, "email": "a@bdu.edu.vn", "ho_va_ten": "Nguyễn Văn A",
      "so_dien_thoai": null, "don_vi": null, "is_active": true,
      "created_at": "2026-08-10T02:53:56+00:00"
    }
  },
  "status_code": 200
}
```
Error 400 (token sai domain / hết hạn / không hợp lệ):
```json
{ "status": "error", "message": "Chỉ tài khoản @bdu.edu.vn, @student.bdu.edu.vn được phép đăng nhập.", "status_code": 400 }
```
Business Rules: email phải `email_verified=true` trên Google + thuộc domain cho phép; user tự tạo ở lần đăng nhập đầu; tài khoản `is_active=false` bị chặn (400 "Tài khoản đã bị khoá.").

### 7.2. Tạo cuộc họp

```text
POST /api/v1/meetings
Authentication: Bearer Token
```
Request:
```json
{
  "tieu_de": "Họp giao ban tuần",
  "thoi_gian_bat_dau": "2026-08-20T09:00:00+07:00",
  "thoi_gian_ket_thuc": "2026-08-20T10:30:00+07:00",
  "dia_diem": "Phòng A1",
  "room_id": 3,
  "loai_cuoc_hop": "KHONG_BIEU_QUYET",
  "chu_tri_user_id": 5,
  "thanh_vien_user_ids": [2, 3, 4],
  "don_vi_tham_van_user_ids": [7]
}
```
Response 201: `Meeting` object (mục 8.2). Business Rules: `tieu_de`/`thoi_gian_bat_dau`/`chu_tri_user_id` bắt buộc; datetime gửi lên PHẢI kèm offset (`dayjs(value).toISOString()` phía web — Mobile tương đương dùng ISO 8601 có `Z`/offset, không gửi giờ local trần); `loai_cuoc_hop` mặc định `KHONG_BIEU_QUYET`; người tạo tự động `THU_KY`.

### 7.3. Vòng đời tài liệu — 2 action hay bị hiểu nhầm

`POST .../chair-review`:
```json
{ "approved": true, "comment": "Cần bổ sung phụ lục", "skip_consultation": false }
```
Business Rules: `approved=false` → tài liệu quay lại `DANG_SOAN`; `approved=true, skip_consultation=false` → `DANG_THAM_VAN`; `approved=true, skip_consultation=true` → **chốt luôn** `DA_CHOT`, bỏ qua toàn bộ bước tham vấn. Chỉ hợp lệ khi tài liệu đang `CHO_CHU_TRI_DUYET`.

`POST .../force-finalize` (không có body): Chủ trì chốt NGAY tài liệu đang ở `DANG_THAM_VAN`/`DA_NHAN_GOP_Y`/`CHO_DUYET_CUOI` — bỏ qua các bước còn lại. Trả lỗi 400 nếu tài liệu đang ở trạng thái khác 3 trạng thái trên.

### 7.4. Biểu quyết — kết quả

```text
GET /api/v1/meetings/<id>/voting-sessions/<sid>/results
Authentication: Bearer Token
```
Response 200:
```json
{
  "session": {
    "id": 1, "meeting_id": 1, "tieu_de": "Thông qua kế hoạch Q3",
    "cac_lua_chon": ["Đồng ý", "Không đồng ý"],
    "trang_thai": "DANG_DIEN_RA", "thoi_luong_giay": 60,
    "started_at": "2026-08-20T09:15:00+00:00", "ended_at": null, "created_by": 2
  },
  "tally": { "Đồng ý": 3, "Không đồng ý": 1 },
  "total_votes": 4
}
```
Business Rules: đồng hồ đếm ngược là **tính toán thuần phía client** từ `started_at + thoi_luong_giay` — không có field/endpoint riêng cho "thời gian còn lại". Vote lại ghi đè lựa chọn cũ (không tạo bản ghi mới).

### 7.5. Điểm danh — thống kê

```text
GET /api/v1/meetings/<id>/attendance
```
Response 200:
```json
{
  "meeting_id": 1, "total": 5,
  "by_status": { "CHUA_DIEM_DANH": 1, "CO_MAT": 3, "VANG_MAT": 1, "UY_QUYEN": 0 },
  "participants": [ { "...MeetingParticipant" } ]
}
```

### 7.6. Upload file (mọi endpoint multipart)

```text
Content-Type: multipart/form-data
Field file: "file"
Các field text khác: cùng form, KHÔNG lồng JSON
```
Ví dụ upload tài liệu:
```text
POST /api/v1/meetings/<id>/documents
Authorization: Bearer <token>
Content-Type: multipart/form-data

file: <binary>
tieu_de: "Báo cáo Q3"
```

### 7.7. Tải file (mọi endpoint `.../file`)

**KHÔNG** trả JSON envelope — trả thẳng binary + header `Content-Disposition`. Bắt buộc gắn `Authorization: Bearer <token>` (không thể mở thẳng bằng URL trần trong `<img>`/webview không có header). Mobile: gọi bằng HTTP client có set header, nhận response as stream/blob rồi lưu file hoặc phát trực tiếp (audio player cho ghi âm, PDF viewer cho tài liệu).

### 7.8. Error format (áp dụng mọi endpoint)

```json
{ "status": "error", "message": "Bạn không thuộc cuộc họp này.", "status_code": 400 }
```
Message luôn bằng **tiếng Việt** — nếu Mobile cần hiển thị đa ngôn ngữ hoặc phân loại lỗi bằng code thay vì so sánh chuỗi, xem đề xuất mục 14.

---

## 8. Mobile Data Models

Toàn bộ field dưới đây trích trực tiếp từ `to_dict()` của model tương ứng trong `SMR_BE/app/models/`. Kiểu datetime: chuỗi ISO 8601 có offset UTC rõ ràng (vd `2026-08-20T02:00:00+00:00`) — **không phải giờ local server**.

### 8.1. User
| Field | Type | Required | Nullable | Note |
|---|---|---|---|---|
| id | int | - | no | |
| email | string | - | no | unique |
| ho_va_ten | string | - | no | Họ và tên (từ Google) |
| so_dien_thoai | string | - | yes | |
| don_vi | string | - | yes | Đơn vị công tác |
| is_active | bool | - | no | |
| created_at | datetime | - | no | |

### 8.2. Meeting
| Field | Type | Nullable | Note |
|---|---|---|---|
| id | int | no | |
| tieu_de | string | no | |
| thoi_gian_bat_dau | datetime | no | |
| thoi_gian_ket_thuc | datetime | yes | |
| dia_diem | string | yes | |
| room_id | int | yes | FK → Room, optional |
| loai_cuoc_hop | enum | no | `CO_BIEU_QUYET` \| `KHONG_BIEU_QUYET` |
| trang_thai | enum | no | `DANG_CHUAN_BI_TAI_LIEU`\|`DA_LEN_LICH`\|`DANG_DIEN_RA`\|`DA_KET_THUC`\|`DA_HUY` |
| created_by | int | yes | FK → User |
| created_at | datetime | no | |

### 8.3. MeetingParticipant
| Field | Type | Nullable | Note |
|---|---|---|---|
| id, meeting_id, user_id | int | no | |
| roles | string[] | no | mảng, có thể nhiều phần tử — `CHU_TRI`\|`THU_KY`\|`DON_VI_THAM_VAN`\|`THANH_VIEN`\|`HO_TRO_DIEU_HANH` |
| invite_status | enum | no | `CHO_PHAN_HOI`\|`DA_CHAP_NHAN`\|`TU_CHOI` |
| attendance_status | enum | no | `CHUA_DIEM_DANH`\|`CO_MAT`\|`VANG_MAT`\|`UY_QUYEN` |
| delegated_to_user_id | int | yes | |
| checked_in_at | datetime | yes | |
| user | User | no | nhúng kèm |

### 8.4. AgendaItem
| Field | Type | Nullable |
|---|---|---|
| id, meeting_id | int | no |
| thu_tu | int | no |
| tieu_de | string | no |
| mo_ta | string | yes |
| thoi_luong_phut | int | yes |
| nguoi_trinh_bay_user_id | int | yes |
| nguoi_trinh_bay | User | yes |
| file_path | string | yes (tham khảo, tải qua `.../file`) |

### 8.5. Document
| Field | Type | Nullable |
|---|---|---|
| id, meeting_id | int | no |
| tieu_de | string | no |
| file_path | string | no (tham khảo) |
| version | int | no |
| trang_thai | enum | no | `DANG_SOAN`\|`CHO_CHU_TRI_DUYET`\|`DANG_THAM_VAN`\|`DA_NHAN_GOP_Y`\|`CHO_DUYET_CUOI`\|`DA_CHOT` |
| chair_comment | string | yes | lý do từ chối gần nhất |
| uploaded_by | int | yes |
| feedbacks | DocumentFeedback[] | no | luôn nhúng kèm |
| previous_versions | DocumentVersion[] | no | luôn nhúng kèm (chỉ bản CŨ) |
| created_at, updated_at | datetime | no |

**DocumentFeedback**: `id, document_id, don_vi_tham_van_id, noi_dung, file_path (nullable), created_at`.
**DocumentVersion**: `id, document_id, version, tieu_de, file_path, uploaded_by, created_at`.

### 8.6. SeatingChart / SeatingAssignment / Room
- **SeatingChart**: `id, meeting_id, layout (JSON tự do — FE dùng {"seats":[{"id","label"}]}), assignments: SeatingAssignment[]`.
- **SeatingAssignment**: `id, seating_chart_id, user_id, vi_tri (string), user: User`.
- **Room**: `id, ten_phong, suc_chua (int), vi_tri, trang_thai (SAN_SANG|DANG_SU_DUNG|BAO_TRI), ghi_chu (nullable), seat_layout (JSON, cùng cấu trúc SeatingChart.layout — copy sang meeting khi gắn room_id), created_at, updated_at`.

### 8.7. Notification
`id, user_id, meeting_id (nullable), loai (THU_MOI|NHAC_LICH|TAI_LIEU_CHOT|BIEN_BAN_CONG_BO), noi_dung, is_read, created_at`.

### 8.8. PersonalNote
`id, meeting_id, document_id (nullable), user_id, noi_dung, page_number (nullable int), pos_x/pos_y (nullable float 0..1), width/height (nullable float 0..1), created_at, updated_at`. Ghim vị trí trên PDF: `page_number+pos_x+pos_y` phải đi cùng nhau (null cả 3 = ghi chú chung); `width+height` optional, có nghĩa "tô vùng chữ nhật" thay vì ghim 1 điểm.

### 8.9. SpeakingRequest
`id, meeting_id, user_id, trang_thai (DANG_CHO|DA_CHAP_NHAN|TU_CHOI|DA_HUY|DA_PHAT_BIEU), thu_tu (nullable), requested_at, decided_by (nullable), decided_at (nullable), user: User`.

### 8.10. ScreenShareSession / MicState
- **ScreenShareSession**: `id, meeting_id, user_id, trang_thai (ACTIVE|ENDED), started_at, ended_at (nullable)`.
- **MicState**: `id, meeting_id, user_id, is_muted (bool), updated_at, updated_by (nullable)`.

### 8.11. MeetingRecording
`id, meeting_id, file_path, thoi_luong_giay (nullable int, giây), uploaded_by (nullable), created_at`.

### 8.12. VotingSession / Vote
`VotingSession: id, meeting_id, tieu_de, cac_lua_chon (string[]), trang_thai (DANG_DIEN_RA|DA_KET_THUC), thoi_luong_giay (int, mặc định 60), started_at, ended_at (nullable), created_by`. `Vote` không expose trực tiếp qua API — chỉ đọc qua `results.tally`.

### 8.13. MeetingMinutes
`id, meeting_id (unique — 1 cuộc họp 1 biên bản), noi_dung_chinh (nullable), y_kien_thao_luan (nullable), ket_luan_chu_tri (nullable), file_path (nullable), trang_thai (DU_THAO|CHO_DUYET|DA_DUYET), created_by, approved_by (nullable), approved_at (nullable), created_at, updated_at`. Thông tin cuộc họp/tham dự/biểu quyết KHÔNG lưu trùng trong bảng này — lấy trực tiếp từ Meeting/MeetingParticipant/VotingSession lúc đọc (xem response `GET .../minutes` mục 6.8).

### 8.14. Opinion
`id, meeting_id, user_id, document_id (nullable — có thể gắn hoặc không gắn với 1 tài liệu cụ thể), noi_dung, created_at, user: User`.

### 8.15. SupportRequest
`id, meeting_id, user_id, noi_dung, dia_diem (nullable), trang_thai (CHO_XU_LY|DA_XU_LY|DA_HUY), resolved_by (nullable), resolved_note (nullable), created_at, resolved_at (nullable), user: User, resolver: User (nullable)`.

---

## 9. Pagination / Filtering / Sorting

**Current implementation**: **KHÔNG có pagination ở bất kỳ endpoint list nào** — mọi `GET` list trả về **toàn bộ mảng** (đã xác nhận đọc trực tiếp từng route: `meetings`, `notifications`, `documents`, `participants`, `agenda-items`, `voting-sessions`, v.v. đều không nhận `page`/`limit`/`cursor`, không trả `total`/`next_page`). Duy nhất `GET /users` có `limit` (mặc định 20, tối đa 50) nhưng **không có `page`/offset** — chỉ giới hạn số lượng trả về, không phải pagination thật.

Sorting: cố định phía BE (không cho FE tuỳ chỉnh) — vd `meetings` sort theo `thoi_gian_bat_dau desc`, `notifications` theo `created_at desc`, `agenda_items` theo `thu_tu`.

Filtering: chỉ có ở `GET /users?search=` (theo tên/email, chứa chuỗi) và `GET /meetings/<id>/notes?document_id=`.

Search: chỉ `GET /users?search=`.

Total count / Empty state: không có field `total` riêng ở các list (trừ `GET /attendance` có `total`); mảng rỗng `[]` là empty state chuẩn.

```text
Current implementation:
Mọi list trả toàn bộ dữ liệu 1 lần, không giới hạn, không cursor/offset.

Recommended Mobile contract:
Khi dữ liệu 1 user/1 cuộc họp còn nhỏ (đúng quy mô hiện tại — 1 trường, số cuộc họp/thông báo/user
không lớn), Mobile CÓ THỂ dùng thẳng list hiện tại không cần đổi gì. Nhưng nếu app dự kiến dùng lâu
dài (notifications tích luỹ theo thời gian, danh sách user tìm kiếm toàn trường), khuyến nghị BE bổ
sung offset-based pagination chuẩn cho GET /notifications và GET /meetings trước khi Mobile launch
chính thức — xem mục 14.
```

---

## 10. Error Handling

### 10.1. Hiện tại (Existing)

```jsonc
// Thành công
{ "status": "success", "data": <any>, "status_code": 200 }

// Lỗi input/nghiệp vụ/not-found
{ "status": "error", "message": "Lý do lỗi bằng tiếng Việt", "status_code": 400 }

// Lỗi hệ thống
{ "status": "error", "message": "...", "status_code": 500 }
```
HTTP status code trả về **luôn khớp** `status_code` trong body. `ValueError` ở service → HTTP 400 (một số route map 404 khi rõ ràng là "không tìm thấy"); `Exception` khác → HTTP 500.

| Code | Khi nào |
|---|---|
| 200 / 201 | Thành công |
| 400 | Lỗi input / sai vai trò / sai luồng trạng thái — đọc `message` |
| 401 | Thiếu/sai/hết hạn JWT |
| 404 | Không tìm thấy resource |
| 500 | Lỗi hệ thống |

### 10.2. Recommended format (chưa tồn tại trong source hiện tại)

Hiện `message` là **chuỗi tiếng Việt tự do**, không có `code` máy đọc được — Mobile muốn xử lý theo loại lỗi (vd hiện toast khác nhau cho "hết hạn token" vs "sai luồng nghiệp vụ") phải so khớp chuỗi tiếng Việt, dễ vỡ khi BE đổi câu chữ. Đề xuất (RECOMMENDED, cần BE làm thêm):

```json
{
  "success": false,
  "error": { "code": "NOT_MEETING_PARTICIPANT", "message": "Bạn không thuộc cuộc họp này.", "details": {} }
}
```

---

## 11. File Upload / Media

| Mục | Hiện trạng (Existing) |
|---|---|
| Upload API | Có, theo domain — `documents`, `agenda-items`, `document/.../feedback`, `document/.../revise`, `recordings`, `minutes` |
| Format | `multipart/form-data`, field file cố định tên `file` |
| Max file size | **Toàn cục** 200MB (`MAX_CONTENT_LENGTH`), không giới hạn riêng theo loại upload |
| Supported file types | `Not found in source` — không có whitelist đuôi file/MIME type nào ở BE, chấp nhận mọi file |
| Response URL | Không trả URL trực tiếp — trả `file_path` (đường dẫn nội bộ, **chỉ mang tính tham khảo**), phải tải qua endpoint `GET .../file` riêng (có auth) |
| Thumbnail | Không có |
| Image processing | Không có (Pillow trong `requirements.txt` không thấy dùng trong `app/`) |
| Authentication | Bắt buộc (`@jwt_required()`) cho cả upload lẫn download |
| Delete file | `Not found in source` — không có endpoint xoá file đứng riêng (file cũ của tài liệu được giữ lại làm `DocumentVersion` khi `revise`, không xoá) |

**Mobile phải biết**: tên file gốc bị đổi thành `<uuid4hex>_<tên_gốc>` khi lưu — chỉ hiện đúng tên gốc khi tải về qua endpoint chuẩn (server tự strip prefix uuid, trả qua header `Content-Disposition`). Không tự đoán/dựng URL từ `file_path`.

---

## 12. Notification / Push Notification

| Mục | Hiện trạng |
|---|---|
| Notification API (in-app) | Có — `GET /notifications`, `POST /notifications/<id>/read` |
| Read/unread | Có (`is_read` field) |
| Mark as read | Có |
| Delete | `Not found in source` |
| Pagination | Không có (xem mục 9) |
| Push notification (FCM/APNs) | **KHÔNG CÓ** — không có bất kỳ service/route nào gửi push, dù `firebase-admin` nằm trong `requirements.txt` (dependency chết, xem mục 2) |
| Device token registration | `Not found in source` |
| Device token removal | `Not found in source` |
| Deep link / navigation data | `Not found in source` — `Notification.noi_dung` chỉ là text thuần, không có field điều hướng (vd `meeting_id` có sẵn trên object nên Mobile có thể tự suy ra đích đến, nhưng không có cấu trúc payload chuẩn cho deep link) |

Email (kênh thông báo song song, đã triển khai thật qua Flask-Mail): gửi khi (a) thư mời họp — lúc toàn bộ tài liệu cuộc họp `DA_CHOT`, và (b) biên bản được công bố (`chair-review approved=true`). Không có API liên quan trực tiếp — chỉ là side-effect tự động của 2 action ở mục 6.4/6.8.

→ **[RECOMMENDED]** BE cần bổ sung API đăng ký/gỡ device token (FCM/APNs) + tích hợp gửi push tại đúng 4 điểm hiện đang tạo `Notification`/gửi email (`send_meeting_invitations`, `notify_minutes_published`, và 2 điểm tương tự khác nếu có) trước khi Mobile launch — xem mục 14.

---

## 13. API Gap Analysis

| Feature | Existing API | Mobile Requirement | Status | Action |
|---|---|---|---|---|
| Đăng nhập Google | `POST /auth/google` | Login | Ready | None |
| Lấy profile | `GET /auth/me` | Get profile | Ready | None |
| Giữ phiên đăng nhập dài hạn | - | Refresh token / silent re-auth | Missing | Create API (mục 14) |
| Push notification | - | Nhận thông báo khi app đóng | Missing | Create API + tích hợp FCM/APNs (mục 14) |
| Danh sách cuộc họp | `GET /meetings` | List cuộc họp | Minor Adjustment | Thêm pagination khi dữ liệu lớn |
| Danh sách thông báo | `GET /notifications` | List thông báo | Minor Adjustment | Thêm pagination |
| Upload tài liệu/ghi âm/agenda file | `POST .../documents`, `/recordings`, `/agenda-items` | Upload từ thiết bị | Ready | None (multipart chuẩn, hoạt động tốt trên mobile HTTP client) |
| Tải file (xem/nghe lại) | `GET .../file` | Download/stream có auth | Ready | Đảm bảo Mobile gắn Bearer header, không mở URL trần |
| CRUD phòng họp | `GET/POST/PUT/DELETE /rooms` | Quản lý phòng | Ready (nhưng thiếu kiểm soát quyền — mọi user đăng nhập đều sửa/xoá được phòng) | Xác nhận với BE có nên giới hạn quyền trước khi mở cho Mobile |
| Chia sẻ màn hình / mic thật (media) | REST trạng thái + Socket.IO signaling tự chế | Video/audio thực giữa các máy | Needs Change | Mobile cần SDK WebRTC riêng (`react-native-webrtc`...), xác nhận phạm vi (audio-only trước, screen-share sau) |
| Biểu quyết, phát biểu, hỗ trợ, điểm danh — ghi dữ liệu | REST đầy đủ | Ghi + nhận cập nhật realtime | Ready | Dùng REST để ghi (đã kiểm chứng qua FE web), Socket.IO chỉ để nghe |
| Tra cứu tổng hợp 1 cuộc họp | `GET .../summary` | Màn hình chi tiết/tra cứu sau họp | Ready (chưa dùng ở FE web nhưng BE đã có sẵn) | Mobile nên ưu tiên dùng endpoint này thay vì gọi lẻ 6-7 API |
| Mã lỗi máy đọc được | Chỉ có `message` tiếng Việt | Phân loại lỗi để xử lý UI khác nhau | Minor Adjustment | Thêm field `code` (mục 10.2) |

---

## 14. Recommended New APIs

> Toàn bộ mục này là **[RECOMMENDED]** — chưa tồn tại trong source, BE cần triển khai thêm.

### 14.1. Refresh Token

```text
[RECOMMENDED] POST /api/v1/auth/refresh
Authentication: Bearer <refresh_token> (hoặc gửi trong body)
Request: { "refresh_token": "..." }
Response: { "access_token": "...", "refresh_token": "..." }
Error: 401 nếu refresh_token hết hạn/không hợp lệ -> Mobile bắt đăng nhập lại Google
Business rule: access token nên rút ngắn thời hạn (vd 15-30 phút) khi có refresh token đi kèm;
refresh token thời hạn dài hơn (vd 30 ngày), thu hồi được khi logout.
Reason: JWT hiện tại hết hạn sau 3600s và KHÔNG có cách gia hạn nào khác ngoài đăng nhập lại từ
đầu qua Google — chấp nhận được cho web (tab luôn mở, người dùng bấm lại nhanh) nhưng rất khó chịu
cho mobile app (mở lại app sau vài giờ phải qua lại toàn bộ luồng Google OAuth).
```

### 14.2. Device Token Registration (Push Notification)

```text
[RECOMMENDED] POST /api/v1/users/me/device-tokens
Authentication: Bearer Token
Request: { "token": "fcm-or-apns-token", "platform": "android" | "ios" }
Response: 201 { "id": 1, "token": "...", "platform": "android", "created_at": "..." }
Error: 400 nếu token rỗng
Business rule: 1 user có thể có nhiều device token (nhiều thiết bị); token trùng thì upsert
(không tạo bản ghi mới).
Reason: Không có cách nào hiện tại để gửi thông báo tới app khi app đang đóng/background — mọi
Notification hiện chỉ đọc được khi user tự mở app gọi GET /notifications.
```

```text
[RECOMMENDED] DELETE /api/v1/users/me/device-tokens/<token>
Authentication: Bearer Token
Reason: gỡ token khi logout / gỡ cài đặt, tránh gửi push tới thiết bị không còn dùng.
```

### 14.3. Pagination chuẩn cho list API sẽ phình to

```text
[RECOMMENDED] GET /api/v1/notifications?page=1&page_size=20
Response: { "items": [...], "page": 1, "page_size": 20, "total": 57, "has_next": true }
Reason: Notification tích luỹ vô hạn theo thời gian sử dụng — không giới hạn sẽ chậm dần.
```
Áp dụng tương tự cho `GET /meetings` nếu 1 user có thể tham gia rất nhiều cuộc họp theo thời gian.

### 14.4. Mã lỗi chuẩn hoá

```text
[RECOMMENDED] Mọi response lỗi bổ sung field "code":
{ "status": "error", "code": "NOT_MEETING_PARTICIPANT", "message": "...", "status_code": 400 }
Reason: cho phép Mobile switch theo `code` thay vì so khớp chuỗi tiếng Việt dễ vỡ khi BE đổi câu chữ.
```

### 14.5. [OPTIONAL] Đăng ký cho refresh nhắc lịch họp

`Not found in source` — hệ thống hiện chưa có job nhắc lịch trước giờ họp (đã ghi chú sẵn trong `API_DOCS.md` mục 21 là "Phase 4, chưa triển khai"). Nếu Mobile cần push nhắc lịch, phụ thuộc vào cả 14.2 (device token) lẫn 1 scheduler job mới ở BE — không bắt buộc cho v1.

---

## 15. API Dependencies

```mermaid
flowchart TD
    A["POST /auth/google"] --> B["access_token"]
    B --> C["GET /auth/me"]
    C --> D["GET /meetings (danh sách của tôi)"]
    D --> E["GET /meetings/:id (chi tiết)"]
    E --> F1["GET .../agenda-items"]
    E --> F2["GET .../documents"]
    E --> F3["GET .../participants"]
    E --> F4["GET .../seating-chart"]
    E -->|"nếu DANG_DIEN_RA"| G["Socket.IO: join_meeting"]
    G --> H1["GET .../attendance + POST check-in"]
    G --> H2["GET .../speaking-requests + POST register"]
    G --> H3["GET .../mic-states, .../screen-share"]
    G --> H4["GET .../voting-sessions (nếu CO_BIEU_QUYET)"]
    E -->|"sau khi kết thúc"| I["GET .../minutes"]
    E --> J["GET .../summary (tra cứu tổng hợp — khuyến nghị dùng thay vì gọi lẻ F1-F4)"]
```

Thứ tự bắt buộc: `auth/google` → có `access_token` mới gọi được bất kỳ API nào khác. `GET /meetings/<id>` (và mọi sub-resource của nó) đòi hỏi user đã là participant — không có API nào cho phép "xem trước" cuộc họp mình chưa được mời.

---

## 16. Mobile Implementation Guide

1. **Base URL & môi trường**: đọc từ config theo build variant (dev/staging/prod), tương đương `VITE_API_BASE_URL` bên web (`http://localhost:5000/api/v1` khi dev local).
2. **Đăng nhập**: dùng Google Sign-In SDK native (Android: Credential Manager/Google Sign-In; iOS: GoogleSignIn SDK) lấy ID token, KHÔNG dùng access token của Google — BE chỉ chấp nhận `id_token`.
3. **Lưu token**: Keychain (iOS) / EncryptedSharedPreferences hoặc Android Keystore — không lưu plaintext.
4. **Gắn header**: mọi request (trừ `/auth/google`, `/health`) gắn `Authorization: Bearer <access_token>`.
5. **Xử lý 401**: xoá token đã lưu + điều hướng về màn hình đăng nhập (giống hành vi FE web) — cho tới khi có refresh token (mục 14.1), đây là cách xử lý duy nhất.
6. **Unwrap response**: mọi response thành công đọc field `data`; lỗi đọc `message` (và tương lai `code`).
7. **Ngày giờ**: luôn gửi/nhận ISO 8601 có offset UTC rõ ràng; hiển thị theo timezone thiết bị, KHÔNG coi chuỗi trả về là giờ local server.
8. **Upload file**: dùng `multipart/form-data`, field tên chính xác `file`; nếu API đó còn field text khác, gửi cùng form (không lồng JSON riêng).
9. **Download file**: gọi kèm `Authorization` header, nhận response dạng stream/blob (không phải JSON) — không tự dựng URL từ `file_path` trong object trả về.
10. **Socket.IO**: connect kèm `auth: { token }` (không có "Bearer "); phải `join_meeting` trước khi nhận broadcast của 1 cuộc họp; **ghi dữ liệu qua REST** (đã kiểm chứng ổn định qua FE web), **chỉ nghe cập nhật qua socket** — tránh dùng socket-emit để ghi dữ liệu nếu chưa test kỹ với BE (FE web hiện không dùng đường này).
11. **WebRTC (chia sẻ màn hình/mic thật)**: đây là phần khác biệt lớn nhất so với business logic REST thông thường — cần quyết định phạm vi riêng (xem mục 13/17), khuyến nghị làm sau khi các luồng REST+Socket cơ bản đã ổn định.
12. **Quyền theo vai trò**: FE Mobile nên tự ẩn/hiện action theo `MeetingParticipant.roles` của user hiện tại trong cuộc họp đang mở (giống Web FE) để tránh gọi API rồi nhận lỗi 400 — nhưng **luôn coi BE là nguồn xác thực cuối cùng**, không tự tin tưởng UI đã ẩn đúng.

---

## 17. Mobile Development Checklist

- [ ] Setup API Base URL theo môi trường (dev/staging/prod)
- [ ] Tích hợp Google Sign-In native, lấy `id_token`
- [ ] Implement `POST /auth/google` + lưu `access_token` an toàn (Keychain/Keystore)
- [ ] Implement `GET /auth/me` (rehydrate session lúc mở app)
- [ ] Implement xử lý 401 toàn cục (interceptor) → logout + về màn hình đăng nhập
- [ ] Implement API client dùng chung (unwrap envelope `{status, data, status_code}`, gắn header, parse lỗi)
- [ ] Implement Danh sách cuộc họp (`GET /meetings`) + Tạo cuộc họp
- [ ] Implement Chi tiết cuộc họp: chương trình họp, tài liệu, người tham dự, sơ đồ chỗ ngồi
- [ ] Implement vòng đời tài liệu (upload/submit/chair-review/feedback/revise/final-approve) theo đúng role
- [ ] Implement Điểm danh (tự/hộ/hàng loạt/uỷ quyền)
- [ ] Implement Socket.IO: connect + join/leave room + lắng nghe toàn bộ event mục 6.9
- [ ] Implement Trong cuộc họp: phát biểu, mic state, chia sẻ màn hình (state, chưa cần media thật ở v1 nếu chưa quyết WebRTC)
- [ ] Implement Biểu quyết điện tử (tạo/vote/kết quả/đóng) + đồng hồ đếm ngược client-side
- [ ] Implement Ghi âm: upload file đã ghi xong + phát lại
- [ ] Implement Biên bản: soạn/sửa/gửi duyệt/duyệt
- [ ] Implement Ý kiến (Opinion) + Yêu cầu hỗ trợ (SupportRequest)
- [ ] Implement Ghi chú cá nhân (kèm ghim vị trí trên PDF nếu hỗ trợ xem PDF trong app)
- [ ] Implement Thông báo (list + đánh dấu đã đọc)
- [ ] Implement tải/xem/nghe file có auth header (PDF viewer, audio player)
- [ ] (Sau khi refresh token có ở BE) Implement refresh-token flow
- [ ] (Sau khi push API có ở BE) Implement đăng ký device token + xử lý push
- [ ] Quyết định phạm vi WebRTC (audio-only trước / screen-share sau) và implement theo phạm vi đã chọn

---

## 18. Backend Development Checklist

- [x] API cần giữ nguyên: toàn bộ 83 endpoint hiện có — không cần thay đổi để Mobile dùng được, đã JSON hoá 100%, không phụ thuộc cookie/session server-side
- [ ] API cần modify: `GET /meetings`, `GET /notifications` — bổ sung pagination trước khi dữ liệu lớn dần theo thời gian sử dụng thật
- [ ] API cần thêm: refresh token (14.1), device token registration (14.2), pagination params (14.3)
- [ ] Response cần bổ sung: field `code` máy đọc được trong mọi response lỗi (14.4)
- [ ] Authentication cần bổ sung: refresh token flow (JWT hiện 3600s không refresh được, rất bất tiện cho mobile session dài)
- [ ] Mobile-specific requirement: xác nhận lại quyền CRUD `Room` (hiện mọi user đăng nhập đều sửa/xoá được phòng — có chủ ý hay thiếu sót, cần confirm trước khi mở cho Mobile)
- [ ] Push notification requirement: chọn provider thật (FCM cho Android + iOS qua FCM, hoặc APNs riêng cho iOS), viết code tích hợp thật (hiện `firebase-admin` chỉ nằm trong `requirements.txt`, chưa có 1 dòng code nào dùng), gắn vào đúng 2 điểm side-effect hiện có (`send_meeting_invitations`, `notify_minutes_published`) + mọi chỗ tạo `Notification` khác
- [ ] Dọn dependency chết: xác nhận `celery`, `google-api-python-client`, có còn cần giữ trong `requirements.txt` không nếu không dự định dùng — giảm rủi ro hiểu nhầm tính năng đã có
- [ ] Xác nhận `openpyxl`/`python-docx`/`pandas`/`Pillow` có được dùng ở nơi nào ngoài `app/` (vd `scripts/`) hay cũng là dependency chết — hiện đánh dấu `Unknown`

---

## 19. Open Questions / Unknowns

Không suy đoán — liệt kê rõ để hỏi lại BE/PM trước khi Mobile code những phần liên quan:

1. `openpyxl`, `python-docx`, `pandas` trong `requirements.txt` — có được dùng ở `scripts/` (không thuộc `app/`, chưa được audit trong tài liệu này) cho tính năng xuất báo cáo nào không? Nếu có, tính năng đó có cần expose qua API cho Mobile không?
2. `Room` CRUD hiện không giới hạn quyền theo role — có chủ ý (mọi user tự do tạo/sửa phòng) hay là thiếu sót cần bổ sung role trước khi launch?
3. Phạm vi Mobile V1 có cần chia sẻ màn hình thật (media, không chỉ trạng thái) không, hay chỉ cần audio (mic)? Ảnh hưởng trực tiếp effort làm WebRTC native.
4. `webrtc_signal` (event Socket.IO tự định nghĩa ở FE, không có trong tài liệu BE gốc) — có được BE relay thuần tuý (không xử lý business logic) hay có logic riêng cần biết thêm?
5. Timeline cho refresh token + push notification API (mục 14) — Mobile có thể launch v1 chấp nhận đăng nhập lại sau 1 giờ + không có push, hay 2 tính năng này là blocker bắt buộc trước khi launch?
6. `MAX_CONTENT_LENGTH=200MB` áp dụng chung cho mọi upload (kể cả ghi âm cuộc họp dài) — có đủ trong thực tế sử dụng hay cần audit thêm dung lượng file ghi âm trung bình?
7. Có kế hoạch giới hạn/whitelist loại file upload (hiện chấp nhận mọi file, không validate đuôi/MIME) trước khi mở endpoint cho Mobile — nơi thường có nhiều thiết bị/nguồn upload đa dạng hơn web — hay giữ nguyên?

---

## 20. Final Recommendation

Backend hiện tại **đã đủ chức năng nghiệp vụ** để Mobile bắt đầu implement song song ngay — kiến trúc REST + JSON envelope nhất quán, business rule đã kiểm tra đầy đủ ở tầng service, không cần BE viết thêm API mới để làm được ~90% tính năng (mọi domain trừ push notification). Khuyến nghị:

- **Bắt đầu Mobile song song ngay** với 83 API hiện có cho các luồng: đăng nhập, cuộc họp, tài liệu, tham dự, điểm danh, biểu quyết, biên bản, ý kiến, hỗ trợ, thông báo (đọc), ghi âm.
- **Không** chờ refresh token/push notification mới bắt đầu — 2 việc này làm song song ở BE, tích hợp vào Mobile ở giai đoạn sau khi các luồng REST/Socket cơ bản đã chạy ổn.
- **Chốt phạm vi WebRTC trước khi ước lượng effort tổng** — đây là phần duy nhất không thể "dùng lại y nguyên logic Web" (Web chạy trên browser API, Mobile cần SDK native riêng), effort có thể chênh lệch lớn tuỳ phạm vi (audio-only vs. đầy đủ screen-share).
- **Ưu tiên hỏi BE 7 câu ở mục 19** trước khi code các phần liên quan, tránh giả định sai về Room permission và các dependency chưa rõ ràng.

**Đánh giá tổng thể: Mostly Ready.**
