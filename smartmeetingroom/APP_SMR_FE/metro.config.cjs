// Cấu hình Metro — xem https://docs.expo.dev/guides/customizing-metro/
// Dùng đuôi .cjs: Node 24 nạp metro.config.js bằng ESM loader và vỡ với đường dẫn Windows (D:\...).
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Bỏ qua thư mục build native (android/, ios/, .cxx của các thư viện). Gradle tạo rồi xoá hàng nghìn
// file trong đó khi build; Metro đang theo dõi thì dính ENOENT và CHẾT giữa chừng — app treo ở splash
// mà không báo gì. Khớp cả dấu \ của Windows lẫn / của Unix.
config.resolver.blockList = [
  /[\\/]android[\\/]build[\\/].*/,
  /[\\/]android[\\/]app[\\/]build[\\/].*/,
  /[\\/]android[\\/]\.gradle[\\/].*/,
  /[\\/]\.cxx[\\/].*/,
  /[\\/]ios[\\/](build|Pods)[\\/].*/,
];

module.exports = config;
