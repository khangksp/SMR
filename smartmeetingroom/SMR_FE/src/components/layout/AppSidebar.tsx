import {
  ApartmentOutlined,
  CalendarOutlined,
  CheckSquareOutlined,
  DashboardOutlined,
  FolderOpenOutlined,
  FormOutlined,
  SettingOutlined,
} from "@ant-design/icons";
import { Badge, Drawer, Layout, Menu } from "antd";
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";

import { BRAND_COLORS } from "@/constants/brand";
import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/hooks/useAuth";
import { needsMyAnswer, useOpinionPolls } from "@/hooks/useOpinionPolls";
import { taskService } from "@/services/taskService";

const { Sider } = Layout;

/** Thụt lề mục menu khi mở rộng: biểu tượng (17px) có tâm 10 + 13 + 8,5 = 31,5px — trùng tâm khi thu gọn và tâm nút
 * thu gọn trên header (headerPadding trái 12,5px trong app/theme.ts), nên nút và biểu tượng luôn thẳng một cột. */
export const MENU_INDENT = 13;

export const SIDEBAR_WIDTH = 224;
export const SIDEBAR_COLLAPSED_WIDTH = 64;

interface AppSidebarProps {
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
  /** Điện thoại: menu thành ngăn kéo trượt từ trái (mở bằng nút trên header), không chiếm chỗ của nội dung */
  mobile?: boolean;
}

/**
 * Khung menu trái dùng chung cho menu chính và khu quản trị.
 * - Máy tính / máy tính bảng: Sider dính dưới header, thu gọn còn cột biểu tượng; tự thu gọn dưới breakpoint lg.
 * - Điện thoại: ẩn hẳn; bấm nút menu trên header thì trượt ra đè lên nội dung (Drawer), bấm ra ngoài hoặc chọn mục là đóng.
 */
export function SiderFrame({
  collapsed,
  onCollapse,
  mobile,
  children,
}: AppSidebarProps & { children: ReactNode }) {
  if (mobile) {
    return (
      <Drawer
        placement="left"
        open={!collapsed}
        onClose={() => onCollapse(true)}
        closable={false}
        size={SIDEBAR_WIDTH}
        rootClassName="app-sider-drawer"
        styles={{ body: { padding: "8px 0", background: BRAND_COLORS.siderBg } }}
      >
        {children}
      </Drawer>
    );
  }
  return (
    <Sider
      className="app-sider"
      collapsible
      collapsed={collapsed}
      onCollapse={onCollapse}
      trigger={null}
      width={SIDEBAR_WIDTH}
      collapsedWidth={SIDEBAR_COLLAPSED_WIDTH}
      breakpoint="lg"
      style={{
        background: BRAND_COLORS.siderBg,
        borderRight: `1px solid ${BRAND_COLORS.siderBorder}`,
        position: "sticky",
        top: 60,
        height: "calc(100vh - 60px)",
        overflow: "auto",
      }}
    >
      {children}
    </Sider>
  );
}

/** Sidebar nền trắng, mục đang chọn tô đỏ nhạt + chữ đỏ (token Menu trong app/theme.ts). Thu gọn
 * bằng nút ở header; tự thu gọn dưới breakpoint lg; điện thoại thành ngăn kéo. */
export function AppSidebar({ collapsed, onCollapse, mobile }: AppSidebarProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const { data: polls } = useOpinionPolls();
  const pollTodo = polls?.filter(needsMyAnswer).length ?? 0;
  // cùng khoá với trang Công việc — đổi trạng thái ở đó là số trên menu đổi theo
  const { data: myTasks } = useQuery({ queryKey: ["my-tasks"], queryFn: () => taskService.mine() });
  const taskTodo = myTasks?.filter((t) => t.trang_thai !== "HOAN_THANH").length ?? 0;
  const taskLate = myTasks?.some((t) => t.qua_han) ?? false;

  const baseMenuItems = [
    { key: ROUTES.DASHBOARD, icon: <DashboardOutlined />, label: "Tổng quan" },
    { key: ROUTES.MEETINGS, icon: <CalendarOutlined />, label: "Cuộc họp" },
    {
      key: ROUTES.TASKS,
      icon: <CheckSquareOutlined />,
      label: (
        <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          Công việc
          {taskTodo > 0 && <Badge count={taskTodo} size="small" color={taskLate ? undefined : "#2563eb"} />}
        </span>
      ),
    },
    {
      key: ROUTES.OPINION_POLLS,
      icon: <FormOutlined />,
      label: (
        <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          Lấy ý kiến
          {pollTodo > 0 && <Badge count={pollTodo} size="small" />}
        </span>
      ),
    },
    { key: ROUTES.MY_DOCUMENTS, icon: <FolderOpenOutlined />, label: "Tài liệu của tôi" },
    { key: ROUTES.ROOMS, icon: <ApartmentOutlined />, label: "Quản lý phòng" },
    ...(user?.is_admin ? [{ key: ROUTES.ADMIN, icon: <SettingOutlined />, label: "Quản trị" }] : []),
  ];

  // Tài khoản khách không tự tạo/quản lý cuộc họp nên không cần quản lý phòng — ẩn khỏi menu thay
  // vì để họ vào rồi mới báo lỗi không có quyền.
  const menuItems = user?.is_guest
    ? baseMenuItems.filter((item) => item.key !== ROUTES.ROOMS)
    : baseMenuItems;

  const selectedKey =
    menuItems.find((item) =>
      item.key === ROUTES.DASHBOARD
        ? location.pathname === ROUTES.DASHBOARD
        : location.pathname.startsWith(item.key),
    )?.key ?? ROUTES.DASHBOARD;

  // trong ngăn kéo điện thoại menu luôn mở rộng (có chữ)
  const narrow = collapsed && !mobile;

  return (
    <SiderFrame collapsed={collapsed} onCollapse={onCollapse} mobile={mobile}>
      {!narrow && (
        <div
          style={{
            padding: "14px 20px 6px 23px", // thẳng mép trái biểu tượng menu
            fontSize: 11,
            fontWeight: 600,
            letterSpacing: 0.8,
            color: "#9CA3AF",
            textTransform: "uppercase",
          }}
        >
          Điều hướng
        </div>
      )}
      <Menu
        mode="inline"
        inlineIndent={MENU_INDENT}
        selectedKeys={[selectedKey]}
        items={menuItems}
        onClick={({ key }) => {
          navigate(key);
          if (mobile) onCollapse(true);
        }}
        style={{ background: "transparent", borderInlineEnd: 0, paddingTop: narrow ? 12 : 0, fontWeight: 500 }}
      />
    </SiderFrame>
  );
}
