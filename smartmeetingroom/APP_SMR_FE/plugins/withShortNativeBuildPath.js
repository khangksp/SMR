// Đưa thư mục build C++ (.cxx) ra đường dẫn NGẮN ngoài dự án.
//
// Lý do: dự án nằm sâu ("D:\Github\CHUYEN-DOI-SO\Phong Hop Thong Minh\smartmeetingroom\APP_SMR_FE"),
// ninja tạo file .o có tên chứa cả đường dẫn source được mã hoá nên vượt giới hạn 260 ký tự của
// Windows → build gãy với "Filename longer than 260 characters". Trỏ buildStagingDirectory sang
// C:\smr-cxx (ngắn) là hết, không phải đổi cấu trúc thư mục dự án.
//
// Chỉ áp dụng trên Windows; macOS/Linux giữ nguyên mặc định (.cxx trong android/app).
const { withAppBuildGradle } = require('expo/config-plugins');

const STAGING_DIR = 'C:/smr-cxx';
const MARKER = 'buildStagingDirectory';

module.exports = function withShortNativeBuildPath(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (process.platform !== 'win32' || cfg.modResults.contents.includes(MARKER)) return cfg;
    cfg.modResults.contents = cfg.modResults.contents.replace(
      /\n(\s*)defaultConfig\s*\{/,
      (match, indent) =>
        `\n${indent}externalNativeBuild {\n` +
        `${indent}    cmake {\n` +
        `${indent}        // Xem plugins/withShortNativeBuildPath.js — tránh lỗi MAX_PATH của Windows\n` +
        `${indent}        ${MARKER} "${STAGING_DIR}"\n` +
        `${indent}    }\n` +
        `${indent}}\n` +
        match,
    );
    return cfg;
  });
};
