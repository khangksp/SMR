import {
  ApartmentOutlined,
  ArrowLeftOutlined,
  AuditOutlined,
  BarChartOutlined,
  ClusterOutlined,
  CloudServerOutlined,
  DashboardOutlined,
  MailOutlined,
  SafetyOutlined,
  TeamOutlined,
} from "@ant-design/icons";
import { Menu } from "antd";
import { useLocation, useNavigate } from "react-router-dom";

import { BRAND_COLORS } from "@/constants/brand";
import { ROUTES } from "@/constants/routes";

import { MENU_INDENT, SiderFrame } from "./AppSidebar";

const ITEMS = [
  { key: ROUTES.ADMIN, icon: <DashboardOutlined />, label: "Tổng quan" },
  { key: ROUTES.ADMIN_ACCESS, icon: <BarChartOutlined />, label: "Truy cập" },
  { key: ROUTES.ADMIN_USERS, icon: <TeamOutlined />, label: "Người dùng" },
  { key: ROUTES.ADMIN_UNITS, icon: <ClusterOutlined />, label: "Đơn vị" },
  { key: ROUTES.ADMIN_ROOMS, icon: <ApartmentOutlined />, label: "Phòng họp" },
  { key: ROUTES.ADMIN_INVITATION, icon: <MailOutlined />, label: "Mẫu thư mời" },
  { key: ROUTES.ADMIN_LOGS, icon: <AuditOutlined />, label: "Nhật ký hệ thống" },
  { key: ROUTES.ADMIN_SECURITY, icon: <SafetyOutlined />, label: "Bảo mật" },
  { key: ROUTES.ADMIN_BACKUPS, icon: <CloudServerOutlined />, label: "Sao lưu" },
];

/** Menu riêng của khu quản trị — cùng kiểu với menu chính, lối về trang chủ ở trên đầu. */
export function AdminSidebar({
  collapsed,
  onCollapse,
  mobile,
}: {
  collapsed: boolean;
  onCollapse: (v: boolean) => void;
  mobile?: boolean;
}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const selected =
    ITEMS.filter((i) => (i.key === ROUTES.ADMIN ? pathname === ROUTES.ADMIN : pathname.startsWith(i.key))).pop()?.key ??
    ROUTES.ADMIN;

  const narrow = collapsed && !mobile;
  const go = (key: string) => {
    navigate(key);
    if (mobile) onCollapse(true);
  };

  return (
    <SiderFrame collapsed={collapsed} onCollapse={onCollapse} mobile={mobile}>
      {/* Lối về trang chủ để ngay trên đầu — trước nằm dưới cùng, khó thấy */}
      <Menu
        mode="inline"
        inlineIndent={MENU_INDENT}
        selectable={false}
        items={[{ key: "back", icon: <ArrowLeftOutlined />, label: "Về trang chủ" }]}
        onClick={() => go(ROUTES.DASHBOARD)}
        style={{
          background: "transparent",
          borderInlineEnd: 0,
          borderBottom: `1px solid ${BRAND_COLORS.siderBorder}`,
          paddingTop: narrow ? 12 : 8,
          paddingBottom: 4,
          color: "#6B7280",
          fontWeight: 500,
        }}
      />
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
          Trang quản trị
        </div>
      )}
      <Menu
        mode="inline"
        inlineIndent={MENU_INDENT}
        selectedKeys={[selected]}
        items={ITEMS}
        onClick={({ key }) => go(key)}
        style={{ background: "transparent", borderInlineEnd: 0, paddingTop: narrow ? 4 : 0, fontWeight: 500 }}
      />
    </SiderFrame>
  );
}
