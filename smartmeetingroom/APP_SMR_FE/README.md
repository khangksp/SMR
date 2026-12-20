# BDU Smart Meeting Room — App Mobile (Expo / React Native)

App di động của hệ thống Phòng họp thông minh, dùng chung backend `smartmeetingroom/SMR_BE` với web
`smartmeetingroom/SMR_FE`. Tài liệu API/nghiệp vụ: `smartmeetingroom/docs/MOBILE_HANDOVER.md`.

## Yêu cầu

- Node 20+, npm
- Android Studio (SDK + platform-tools) — app **phải chạy bằng Development Build**, không chạy được
  trên Expo Go (đăng nhập Google và push notification là native module)
- Backend đang chạy và điện thoại **cùng Wi-Fi** với máy chạy backend

## Cấu hình

```bash
cp .env.example .env
```

Sửa `.env`:

| Biến | Ý nghĩa |
|---|---|
| `EXPO_PUBLIC_API_BASE_URL` | `http://<IP LAN máy chạy BE>:5000/api/v1` (xem `ipconfig`) |
| `EXPO_PUBLIC_SOCKET_URL` | Để trống → tự suy ra từ API_BASE_URL |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | Web Client ID Google OAuth, **trùng** `GOOGLE_CLIENT_ID` của BE |

Đổi `.env` xong phải khởi động lại Metro: `npx expo start -c`.

## Chạy

```bash
npm install
npx expo run:android        # build + cài dev client lên máy/emulator đang kết nối adb (lần đầu ~5–10 phút)
# các lần sau chỉ cần:
npx expo start --dev-client # rồi mở app SMR_FE trên điện thoại
```

Kết nối điện thoại qua Wi-Fi (Wireless debugging):

```bash
adb pair <IP>:<PORT_PAIR> <CODE>   # 1 lần
adb connect <IP>:<PORT>            # mỗi lần bật lại wireless debugging
```

Khi nào phải `expo run:android` lại: thêm/bớt package có code native, đổi `app.json` (plugins,
googleServicesFile...). Sửa code TS/JS thường thì Metro tự reload.

## Push notification (FCM)

1. Tạo Firebase project → thêm app Android với package `com.smr.app` → tải `google-services.json`
   đặt vào thư mục gốc `APP_SMR_FE/` (đã trỏ trong `app.json`, file này không commit).
2. Build lại: `npx expo run:android`.
3. Phía BE: Firebase Console → Project settings → Service accounts → Generate new private key →
   lưu file JSON vào `SMR_BE/` và đặt `FIREBASE_CREDENTIALS_FILE=<tên file>` trong `SMR_BE/.env`.

Thiếu bất kỳ bước nào, app và BE vẫn chạy bình thường — chỉ không có push (log cảnh báo `[Push]`).
Token thiết bị được đăng ký sau khi đăng nhập (`POST /users/me/device-tokens`) và gỡ khi đăng xuất.

## Cấu trúc

```
app/                 màn hình (expo-router): index (login), home, meeting/[id], notifications, rooms, profile
components/          UI dùng lại (SeatMap, DocumentViewerModal, MeetingCard, ...)
services/           gọi REST theo module (meetingService, votingService, ...) + socketClient
hooks/               useSocketEvent, useMeetingRoom
utils/               apiClient (JWT + refresh token), auth, push, config, format helpers
types/index.ts       kiểu dữ liệu khớp response BE
```

## Realtime

Socket.IO kết nối sau khi đăng nhập với `auth: { token }`. Màn hình cuộc họp tự `join_meeting` và
tải lại khi có sự kiện (điểm danh, phát biểu, biểu quyết, tài liệu, sơ đồ ghế, yêu cầu hỗ trợ,
trạng thái cuộc họp). Ghi dữ liệu luôn qua REST; socket chỉ để nghe.
