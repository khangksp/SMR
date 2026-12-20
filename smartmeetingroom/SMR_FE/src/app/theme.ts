import type { ThemeConfig } from "antd";

import { BRAND_COLORS } from "@/constants/brand";

// Theme antd — màu gốc #AD171C (đỏ BDU), xem constants/brand.ts.
export const themeConfig: ThemeConfig = {
  token: {
    colorPrimary: BRAND_COLORS.primary,
    colorLink: BRAND_COLORS.primary,
    colorLinkHover: BRAND_COLORS.primaryLight,
    colorInfo: BRAND_COLORS.primary,
    borderRadius: 8,
    colorBgLayout: BRAND_COLORS.contentBg,
    colorBorderSecondary: BRAND_COLORS.cardBorder,
    fontFamily:
      "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    fontSize: 14,
  },
  components: {
    Layout: {
      headerBg: BRAND_COLORS.headerBg,
      headerColor: "#ffffff",
      headerHeight: 60,
      // Trái 12,5px: tâm nút thu gọn menu (38px) = 31,5px = đúng cột biểu tượng menu bên dưới (thanh 64px viền 1px),
      // cả khi menu mở (inlineIndent 13 ở AppSidebar/AdminSidebar) lẫn khi thu gọn.
      headerPadding: "0 20px 0 12.5px",
      siderBg: BRAND_COLORS.siderBg,
      bodyBg: BRAND_COLORS.contentBg,
    },
    Menu: {
      // Sidebar sáng: mục chọn = nền đỏ nhạt + chữ đỏ (không dùng theme="dark" nữa)
      itemBg: "transparent",
      itemColor: BRAND_COLORS.siderItemColor,
      itemHoverBg: BRAND_COLORS.siderHoverBg,
      itemHoverColor: BRAND_COLORS.primary,
      itemSelectedBg: BRAND_COLORS.siderActiveBg,
      itemSelectedColor: BRAND_COLORS.primary,
      itemBorderRadius: 8,
      itemMarginInline: 10,
      itemMarginBlock: 4,
      itemHeight: 42,
      iconSize: 17,
      collapsedIconSize: 19,
      fontSize: 14,
      activeBarBorderWidth: 0,
    },
    Button: {
      colorPrimary: BRAND_COLORS.primary,
      colorPrimaryHover: BRAND_COLORS.primaryLight,
      colorPrimaryActive: BRAND_COLORS.primaryDark,
      controlHeight: 36,
      fontWeight: 500,
    },
    Card: {
      borderRadiusLG: 12,
      boxShadowTertiary: "0 1px 3px rgba(16, 24, 40, 0.06), 0 1px 2px rgba(16, 24, 40, 0.04)",
      colorBorderSecondary: BRAND_COLORS.cardBorder,
      bodyPadding: 16,
      headerPadding: 16,
      headerFontSize: 15,
    },
    Tabs: {
      itemColor: "#52525B",
      itemHoverColor: BRAND_COLORS.primary,
      itemSelectedColor: BRAND_COLORS.primary,
      inkBarColor: BRAND_COLORS.primary,
      horizontalMargin: "0 0 12px 0",
    },
    Table: {
      headerBg: "#FAFAFA",
      headerColor: "#3F3F46",
      rowHoverBg: BRAND_COLORS.siderHoverBg,
    },
    Form: {
      itemMarginBottom: 16,
    },
    Input: {
      controlHeight: 36,
    },
    Select: {
      controlHeight: 36,
    },
    Badge: {
      colorError: "#F59E0B", // badge số trên nền đỏ: dùng cam để không lẫn với header
    },
    // Nút chọn kiểu "7 ngày / 30 ngày / 90 ngày": rãnh mặc định của antd trùng màu nền trang (#F5F5F7) nên nhìn như
    // chữ trơn — cho rãnh xám rõ hơn + viền mảnh, mục đang chọn là thẻ trắng chữ đỏ.
    Segmented: {
      trackBg: "#E9E9EE",
      trackPadding: 3,
      itemColor: "#52525B",
      itemHoverColor: "#18181B",
      itemHoverBg: "rgba(0, 0, 0, 0.05)",
      itemSelectedBg: "#FFFFFF",
      itemSelectedColor: BRAND_COLORS.primary,
    },
  },
};
