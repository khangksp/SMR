import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App as AntApp, ConfigProvider } from "antd";
import viVN from "antd/locale/vi_VN";
import { QueryClientProvider } from "@tanstack/react-query";
import { GoogleOAuthProvider } from "@react-oauth/google";
import { BrowserRouter } from "react-router-dom";

import { useAuthStore } from "@/app/authStore";
import { queryClient } from "@/app/queryClient";
import { themeConfig } from "@/app/theme";
import { setUnauthorizedHandler } from "@/api/client";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";

import App from "./App.tsx";
import "./index.css";

setUnauthorizedHandler(() => {
  useAuthStore.getState().logout();
  window.location.href = "/login";
});

// Máy chủ vừa cập nhật bản web mới (tên file có mã băm đổi) trong lúc trang cũ còn mở → nạp phần chia nhỏ
// (vd phòng 3D) báo lỗi. Tải lại 1 lần để lấy bản mới; dấu trong sessionStorage chặn vòng lặp tải lại.
window.addEventListener("vite:preloadError", (event) => {
  if (sessionStorage.getItem("smr.reloadedForUpdate")) return;
  sessionStorage.setItem("smr.reloadedForUpdate", "1");
  event.preventDefault();
  window.location.reload();
});
window.addEventListener("load", () => setTimeout(() => sessionStorage.removeItem("smr.reloadedForUpdate"), 10000));

const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? "";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* tiếng Việt cho chữ mặc định của antd (lịch chọn ngày, nút xác nhận, bảng trống…) */}
    <ConfigProvider theme={themeConfig} locale={viVN}>
      <AntApp>
        <ErrorBoundary fullPage>
        <QueryClientProvider client={queryClient}>
          <GoogleOAuthProvider clientId={googleClientId}>
            <BrowserRouter>
              <App />
            </BrowserRouter>
          </GoogleOAuthProvider>
        </QueryClientProvider>
        </ErrorBoundary>
      </AntApp>
    </ConfigProvider>
  </StrictMode>,
);
