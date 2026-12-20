// Mở rộng app.json: chỉ khai báo google-services.json (FCM) khi file thật sự tồn tại — thiếu file mà
// vẫn khai báo thì `expo prebuild`/`expo run:android` lỗi giữa chừng (icon/tên app không được ghi).
// Tải file từ Firebase Console (xem README mục "Push notification") rồi đặt cạnh app.json.
const fs = require('fs');
const path = require('path');

module.exports = ({ config }) => {
  const googleServices = path.join(__dirname, 'google-services.json');
  return {
    ...config,
    android: {
      ...config.android,
      ...(fs.existsSync(googleServices) ? { googleServicesFile: './google-services.json' } : {}),
    },
  };
};
