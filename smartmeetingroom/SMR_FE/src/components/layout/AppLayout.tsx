import { useEffect, useState } from "react";
import { Layout } from "antd";
import { Outlet, useLocation } from "react-router-dom";

import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { GuideTour } from "@/features/guide/GuideTour";
import { useGlobalSocketAlerts } from "@/hooks/useGlobalSocketAlerts";
import { useIsMobile } from "@/hooks/useIsMobile";

import { AppHeader } from "./AppHeader";
import { AppSidebar } from "./AppSidebar";

const { Content } = Layout;

export function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);
  useGlobalSocketAlerts();
  const { pathname } = useLocation();
  // Điện thoại: menu là ngăn kéo — mặc định đóng, chuyển trang là đóng lại
  const mobile = useIsMobile();
  useEffect(() => {
    if (mobile) setCollapsed(true);
  }, [mobile, pathname]);

  return (
    // Header là con trực tiếp của Layout ngoài cùng (không có Sider) nên antd tự set
    // flex-direction: column ở tầng này — header trải hết chiều ngang viewport, Sider + Content
    // xếp hàng ngang ở Layout con bên dưới. Nhét Header vào Layout con (cũ) khiến nó chỉ rộng bằng
    // phần bên phải Sider, không bao giờ full-width được.
    <Layout style={{ minHeight: "100vh" }}>
      <AppHeader collapsed={collapsed} onToggleSidebar={() => setCollapsed((v) => !v)} />
      <Layout>
        <AppSidebar collapsed={collapsed} onCollapse={setCollapsed} mobile={mobile} />
        <Content className="app-content" style={{ padding: "20px 24px 32px", minWidth: 0 }}>
          {/* Không giới hạn bề rộng: thu gọn menu thì nội dung giãn ra lấp chỗ trống bên phải. */}
          <ErrorBoundary resetKey={pathname}>
            <Outlet />
          </ErrorBoundary>
        </Content>
      </Layout>
      {/* hướng dẫn từng bước: lần đầu tự hiện, sau đó mở lại bằng nút "?" trên thanh đầu trang */}
      <GuideTour />
    </Layout>
  );
}
