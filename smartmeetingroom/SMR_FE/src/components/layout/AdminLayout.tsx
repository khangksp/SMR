import { useEffect, useState } from "react";
import { Layout, Result, Skeleton } from "antd";
import { Outlet, useLocation } from "react-router-dom";

import { useAuth } from "@/hooks/useAuth";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { GuideTour } from "@/features/guide/GuideTour";
import { useGlobalSocketAlerts } from "@/hooks/useGlobalSocketAlerts";
import { useIsMobile } from "@/hooks/useIsMobile";

import { AdminSidebar } from "./AdminSidebar";
import { AppHeader } from "./AppHeader";

const { Content } = Layout;

/** Khu quản trị (/admin/*): cùng header full-width với trang chính, menu riêng. Chỉ quản trị viên vào được. */
export function AdminLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const { user, isInitializing } = useAuth();
  useGlobalSocketAlerts();
  const { pathname } = useLocation();
  // Điện thoại: menu là ngăn kéo — mặc định đóng, chuyển trang là đóng lại
  const mobile = useIsMobile();
  useEffect(() => {
    if (mobile) setCollapsed(true);
  }, [mobile, pathname]);

  return (
    <Layout style={{ minHeight: "100vh" }}>
      <AppHeader collapsed={collapsed} onToggleSidebar={() => setCollapsed((v) => !v)} adminArea />
      <Layout>
        <AdminSidebar collapsed={collapsed} onCollapse={setCollapsed} mobile={mobile} />
        <Content className="app-content" style={{ padding: "20px 24px 32px", minWidth: 0 }}>
          {isInitializing ? (
            <Skeleton active />
          ) : user?.is_admin ? (
            <ErrorBoundary resetKey={pathname}>
              <Outlet />
            </ErrorBoundary>
          ) : (
            <Result status="403" title="Không có quyền" subTitle="Trang quản trị chỉ dành cho quản trị viên." />
          )}
        </Content>
      </Layout>
      <GuideTour />
    </Layout>
  );
}
