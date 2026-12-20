// Sau `expo prebuild`, chép credentials/debug.keystore đè lên android/app/debug.keystore.
// Lý do: keystore debug mặc định của Expo dùng chung cho mọi project (SHA-1 5E:8F:16:06…) nên
// Google không cho đăng ký OAuth client Android (package + SHA-1 "already in use"). Keystore riêng
// này có SHA-1 8E:93:4D:D4:51:85:97:BE:6B:AB:61:55:E5:AA:5B:5F:0E:4E:C5:D5 — đã đăng ký trong project
// Google "BDU Smart Meeting". Đổi keystore = phải đăng ký lại SHA-1 và gỡ app cũ trên máy.
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

module.exports = function withDebugKeystore(config) {
  return withDangerousMod(config, [
    'android',
    (cfg) => {
      const src = path.join(cfg.modRequest.projectRoot, 'credentials', 'debug.keystore');
      const dest = path.join(cfg.modRequest.platformProjectRoot, 'app', 'debug.keystore');
      if (fs.existsSync(src)) fs.copyFileSync(src, dest);
      return cfg;
    },
  ]);
};
