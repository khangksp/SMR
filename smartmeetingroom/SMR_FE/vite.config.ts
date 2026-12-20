import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Máy chủ mà Vite chuyển tiếp /api và /socket.io tới: mặc định BE dev (cổng 5000). Đang chạy máy chủ bằng
// Docker thì đặt SMR_API_TARGET=http://localhost:8080 (cổng gateway) — không chạy BE dev song song Docker.
const API_TARGET = process.env.SMR_API_TARGET || "http://localhost:5000";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],

  server: {
    host: "0.0.0.0",
    port: 5173,

    // Cho phép tất cả hostname, bao gồm ngrok / trycloudflare
    allowedHosts: true,

    // Proxy API + Socket.IO sang BE để khi mở web qua tunnel (cloudflared/ngrok) chỉ cần 1 tunnel:
    // trình duyệt người dùng ngoài gọi cùng origin, Vite chuyển tiếp về BE trên máy này.
    // .env: VITE_API_BASE_URL=/api/v1 và VITE_SOCKET_URL để trống (= cùng origin).
    proxy: {
      "/api": { target: API_TARGET, changeOrigin: true },
      "/socket.io": { target: API_TARGET, changeOrigin: true, ws: true },
    },
  },

  // Thư viện 3D chỉ được import ở chunk tải chậm (lazy) → dev server mặc định chưa gom sẵn, tới lúc người
  // đầu tiên mở phòng 3D mới gom giữa chừng và có thể làm lần tải đó hỏng (màn trắng). Gom ngay từ đầu.
  optimizeDeps: {
    include: ["three", "@react-three/fiber", "@react-three/drei"],
  },

  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
});