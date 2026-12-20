import { useEffect, useRef, useState } from "react";
import {
  BellOutlined,
  DownOutlined,
  IdcardOutlined,
  HomeOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  SettingOutlined,
  MenuUnfoldOutlined,
  QuestionCircleOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { Avatar, Badge, Button, Dropdown, Layout, Tag, Tooltip } from "antd";
import { useLocation, useNavigate } from "react-router-dom";

import { BrandMark } from "@/components/common/BrandMark";
import { ProfileModal } from "@/components/common/ProfileModal";
import { BRAND_COLORS } from "@/constants/brand";
import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/hooks/useAuth";
import { useNotifications } from "@/hooks/useNotifications";
import { openGuide, useHasGuide } from "@/features/guide/GuideTour";

const { Header } = Layout;

const ACTION_HEIGHT = 38;

interface AppHeaderProps {
  collapsed: boolean;
  onToggleSidebar: () => void;
  /** Đang ở khu quản trị: gắn nhãn cạnh tên hệ thống, menu người dùng có lối về trang chính */
  adminArea?: boolean;
}

function initials(name?: string) {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  return (parts.length > 1 ? parts[parts.length - 2][0] + parts[parts.length - 1][0] : parts[0][0]).toUpperCase();
}

/** Header full-width: trái = nút menu + logo + tên hệ thống; phải = chuông + người dùng.
 * Không còn tiêu đề canh giữa (grid 1fr auto 1fr) — ở màn hình vừa nó đè lên chuông/pill. */
export function AppHeader({ collapsed, onToggleSidebar, adminArea }: AppHeaderProps) {
  const { user, logout } = useAuth();
  const hasGuide = useHasGuide();
  const navigate = useNavigate();
  const { data: notifications } = useNotifications();
  const unreadCount = notifications?.filter((n) => !n.is_read).length ?? 0;
  const [profileOpen, setProfileOpen] = useState(false);

  // Chuông là nút bật/tắt: bấm lần đầu mở Thông báo, bấm lần nữa quay về ĐÚNG chỗ đang đứng trước đó
  // (trang + tab trên URL + vị trí cuộn) — đang họp mở xem thông báo xong khỏi phải tìm lại cuộc họp.
  const location = useLocation();
  const onNotifications = location.pathname === ROUTES.NOTIFICATIONS;
  const lastSpot = useRef<{ path: string; scrollY: number } | null>(null);
  useEffect(() => {
    if (onNotifications) return;
    const path = location.pathname + location.search + location.hash;
    lastSpot.current = { path, scrollY: window.scrollY };
    const onScroll = () => {
      // Lúc vừa chuyển trang, trình duyệt có thể tự cuộn (trang mới ngắn hơn) trước khi effect này kịp gỡ —
      // địa chỉ đã đổi thì bỏ qua, kẻo ghi đè mất vị trí cũ.
      if (window.location.pathname !== location.pathname) return;
      if (lastSpot.current?.path === path) lastSpot.current.scrollY = window.scrollY;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [onNotifications, location.pathname, location.search, location.hash]);

  const handleBell = () => {
    if (!onNotifications) {
      navigate(ROUTES.NOTIFICATIONS);
      return;
    }
    const spot = lastSpot.current;
    if (!spot) {
      navigate(ROUTES.DASHBOARD);
      return;
    }
    navigate(spot.path);
    // Trang đích tải dữ liệu xong mới đủ cao để cuộn tới — thử lại vài lần trong ~1,5 giây.
    let tries = 0;
    const restore = () => {
      window.scrollTo(0, spot.scrollY);
      if (Math.abs(window.scrollY - spot.scrollY) > 2 && ++tries < 15) setTimeout(restore, 100);
    };
    setTimeout(restore, 0);
  };

  const handleLogout = async () => {
    await logout(); // chờ thu hồi token + xoá user xong mới chuyển trang, tránh LoginPage đẩy ngược về
    navigate(ROUTES.LOGIN);
  };

  return (
    <Header
      className="app-header"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 16,
        width: "100%",
        background: `linear-gradient(90deg, ${BRAND_COLORS.headerBg} 0%, ${BRAND_COLORS.headerBgDark} 100%)`,
        boxShadow: "0 1px 0 rgba(0,0,0,0.12), 0 2px 8px rgba(0,0,0,0.12)",
        position: "sticky",
        top: 0,
        zIndex: 20,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
        <Tooltip title={collapsed ? "Mở menu" : "Thu gọn menu"}>
          <Button
            type="text"
            aria-label="Menu"
            icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            onClick={onToggleSidebar}
            className="app-header-action"
            style={{ width: ACTION_HEIGHT, height: ACTION_HEIGHT, color: "#fff" }}
          />
        </Tooltip>
        <div
          role="link"
          tabIndex={0}
          onClick={() => navigate(ROUTES.DASHBOARD)}
          style={{ display: "flex", alignItems: "center", gap: 12, cursor: "pointer", minWidth: 0 }}
        >
          <div style={{ background: "#fff", borderRadius: 8, padding: "4px 8px", display: "flex" }}>
            <BrandMark size={30} />
          </div>
          <div className="app-header-title" style={{ minWidth: 0 }}>
            <div style={{ color: "#fff", fontWeight: 700, fontSize: 15, letterSpacing: 0.4, lineHeight: 1.2 }}>
              SMART MEETING ROOM
              {adminArea && (
                <Tag
                  style={{
                    marginInlineStart: 8,
                    marginInlineEnd: 0,
                    background: "rgba(255,255,255,0.18)",
                    borderColor: "rgba(255,255,255,0.45)",
                    color: "#fff",
                    fontWeight: 600,
                    verticalAlign: 1,
                  }}
                >
                  Quản trị
                </Tag>
              )}
            </div>
            <div style={{ color: "rgba(255,255,255,0.78)", fontSize: 11.5, lineHeight: 1.2 }}>
              Trường Đại học Bình Dương
            </div>
          </div>
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
        <Tooltip title={hasGuide ? "Hướng dẫn sử dụng trang này" : "Trang này chưa có hướng dẫn"}>
          <Button
            type="text"
            data-tour="help"
            aria-label="Hướng dẫn sử dụng"
            icon={<QuestionCircleOutlined style={{ fontSize: 17 }} />}
            onClick={openGuide}
            disabled={!hasGuide}
            className="app-header-action"
            style={{ width: ACTION_HEIGHT, height: ACTION_HEIGHT, color: "#fff", opacity: hasGuide ? 1 : 0.45 }}
          />
        </Tooltip>
        <Tooltip title={onNotifications ? "Quay lại chỗ đang xem" : "Thông báo"}>
          <Badge count={unreadCount} size="small" offset={[-4, 4]}>
            <Button
              type="text"
              aria-label={onNotifications ? "Quay lại chỗ đang xem" : "Thông báo"}
              icon={<BellOutlined style={{ fontSize: 17 }} />}
              data-tour="bell"
              onClick={handleBell}
              className="app-header-action"
              style={{ width: ACTION_HEIGHT, height: ACTION_HEIGHT, color: "#fff" }}
            />
          </Badge>
        </Tooltip>

        <Dropdown
          menu={{
            items: [
              {
                key: "me",
                disabled: true,
                label: (
                  <div style={{ lineHeight: 1.3 }}>
                    <div style={{ fontWeight: 600, color: "#111" }}>{user?.ho_va_ten}</div>
                    <div style={{ fontSize: 12, color: "#888" }}>{user?.email}</div>
                  </div>
                ),
              },
              { type: "divider" },
              ...(user?.is_admin
                ? [
                    adminArea
                      ? { key: "home", icon: <HomeOutlined />, label: "Về trang chủ", onClick: () => navigate(ROUTES.DASHBOARD) }
                      : { key: "admin", icon: <SettingOutlined />, label: "Trang quản trị", onClick: () => navigate(ROUTES.ADMIN) },
                  ]
                : []),
              {
                key: "profile",
                icon: <IdcardOutlined />,
                label: "Thông tin cá nhân",
                onClick: () => setProfileOpen(true),
              },
              {
                key: "logout",
                icon: <LogoutOutlined />,
                label: "Đăng xuất",
                danger: true,
                onClick: handleLogout,
              },
            ],
          }}
          trigger={["click"]}
          placement="bottomRight"
        >
          <div
            className="app-header-action"
            data-tour="user"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              height: ACTION_HEIGHT,
              borderRadius: 999,
              padding: "0 12px 0 4px",
              cursor: "pointer",
              color: "#fff",
              whiteSpace: "nowrap",
              maxWidth: 260,
            }}
          >
            <Avatar
              size={30}
              style={{ background: "#fff", color: BRAND_COLORS.primary, fontWeight: 700, fontSize: 12, flexShrink: 0 }}
              icon={!user?.ho_va_ten ? <UserOutlined /> : undefined}
            >
              {user?.ho_va_ten ? initials(user.ho_va_ten) : null}
            </Avatar>
            <span className="app-header-username" style={{ overflow: "hidden", textOverflow: "ellipsis", fontWeight: 500 }}>
              {user?.ho_va_ten}
            </span>
            {user?.is_guest && (
              <Tag color="gold" style={{ marginInlineEnd: 0, lineHeight: "18px" }}>
                Khách
              </Tag>
            )}
            <DownOutlined style={{ fontSize: 10, opacity: 0.85 }} />
          </div>
        </Dropdown>
      </div>

      <ProfileModal open={profileOpen} onClose={() => setProfileOpen(false)} />
    </Header>
  );
}
