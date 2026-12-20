import type { ReactNode } from "react";
import { DesktopOutlined, MobileOutlined, TabletOutlined } from "@ant-design/icons";
import { Card, Tag, Tooltip, Typography } from "antd";
import dayjs from "dayjs";
import "dayjs/locale/vi";

import type { ClientKind, DeviceKind } from "@/services/adminService";

import { DEVICE_LABEL } from "./labels";

const { Text } = Typography;

/** Ô số liệu: nhãn, con số, dòng phụ. */
export function Tile({ label, value, sub, hint }: { label: string; value: ReactNode; sub?: ReactNode; hint?: string }) {
  return (
    <Card size="small" styles={{ body: { padding: "10px 14px" } }} style={{ height: "100%" }}>
      <Tooltip title={hint}>
        <Text type="secondary" style={{ fontSize: 12.5 }}>
          {label}
        </Text>
      </Tooltip>
      <div style={{ fontSize: 22, fontWeight: 700, lineHeight: 1.2, color: "#191919" }}>{value}</div>
      {sub && <div style={{ fontSize: 12, color: "#666666", marginTop: 1 }}>{sub}</div>}
    </Card>
  );
}

/** Lưới ô số liệu tự chia cột theo bề rộng (6 ô một hàng trên máy tính, 2 ô trên điện thoại). */
export function TileGrid({ children }: { children: ReactNode }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12 }}>{children}</div>
  );
}

/** "vừa xong", "5 phút trước", "2 giờ trước", quá 1 ngày thì ghi giờ + ngày. */
export function ago(iso: string | null | undefined) {
  if (!iso) return "—";
  const t = dayjs(iso);
  const sec = dayjs().diff(t, "second");
  if (sec < 60) return "vừa xong";
  if (sec < 3600) return `${Math.floor(sec / 60)} phút trước`;
  if (sec < 86400) return `${Math.floor(sec / 3600)} giờ trước`;
  return t.format("HH:mm DD/MM/YYYY");
}

export function dayTitle(isoDate: string) {
  const s = dayjs(isoDate).locale("vi").format("dddd, DD/MM/YYYY");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const DEVICE_ICON: Record<string, ReactNode> = {
  desktop: <DesktopOutlined />,
  phone: <MobileOutlined />,
  tablet: <TabletOutlined />,
};

/** Biểu tượng thiết bị + "Chrome · Windows", kèm nhãn App nếu dùng app. */
export function DeviceCell({
  client,
  device,
  browser,
  os,
}: {
  client: ClientKind;
  device: DeviceKind | null;
  browser: string | null;
  os: string | null;
}) {
  const text = [browser, os].filter(Boolean).join(" · ") || "Không rõ";
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
      <Tooltip title={DEVICE_LABEL[device ?? ""] ?? "Không rõ thiết bị"}>
        <span style={{ color: "#666666" }}>{DEVICE_ICON[device ?? "desktop"]}</span>
      </Tooltip>
      {client === "app" && (
        <Tag color="blue" style={{ marginInlineEnd: 0 }}>
          App
        </Tag>
      )}
      <span>{text}</span>
    </span>
  );
}

/** Chấm trạng thái + chữ (không chỉ dựa vào màu). */
export function LiveDot({ on, label }: { on: boolean; label?: string }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 5, whiteSpace: "nowrap" }}>
      <span
        style={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          background: on ? "#0aac23" : "#c2c2c2",
          boxShadow: on ? "0 0 0 3px rgba(10,172,35,.15)" : undefined,
          display: "inline-block",
        }}
      />
      {label}
    </span>
  );
}
