import { useState } from "react";
import { ReloadOutlined } from "@ant-design/icons";
import { Button, Segmented, Skeleton, Tabs, Tooltip, Typography } from "antd";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";

import { LoginsTab, SessionsTab } from "@/features/admin/access/AccessTables";
import { OverviewTab } from "@/features/admin/access/OverviewTab";
import { ServerTab } from "@/features/admin/access/ServerTab";
import { adminService } from "@/services/adminService";

const { Title, Text } = Typography;

const RANGES = [
  { value: 7, label: "7 ngày" },
  { value: 30, label: "30 ngày" },
  { value: 90, label: "90 ngày" },
];

/** Truy cập: ai đang dùng, bao nhiêu người vào mỗi ngày, giờ cao điểm, thiết bị, đăng nhập, tình trạng máy chủ. */
export function AdminAccessPage() {
  const qc = useQueryClient();
  const [days, setDays] = useState(7);
  const [tab, setTab] = useState("overview");
  const [sessionQuery, setSessionQuery] = useState<string | undefined>();
  const since = dayjs().subtract(days - 1, "day").format("YYYY-MM-DD");

  const summary = useQuery({
    queryKey: ["admin", "access", "summary", days],
    queryFn: () => adminService.accessSummary(days),
    refetchInterval: tab === "overview" ? 30_000 : false,
  });

  const showSessions = (name: string) => {
    setSessionQuery(name);
    setTab("sessions");
  };

  return (
    <div>
      {/* tiêu đề bên trái, khoảng ngày + tải lại bên phải (xuống dòng trên điện thoại) — áp cho mọi tab trừ Máy chủ */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: "6px 16px" }}>
        <div style={{ minWidth: 0, flex: "1 1 420px" }}>
          <Title level={4} style={{ marginTop: 0, marginBottom: 4 }}>
            Truy cập
          </Title>
          <Text type="secondary" style={{ display: "block" }}>
            Ai đang dùng hệ thống, mỗi ngày bao nhiêu người vào, giờ cao điểm, thiết bị, lịch sử đăng nhập và tình trạng
            máy chủ. Chỉ ghi trang đã mở, không ghi nội dung xem hay thao tác.
          </Text>
        </div>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <Segmented
            size="small"
            value={days}
            onChange={(v) => setDays(Number(v))}
            options={RANGES}
            disabled={tab === "server"}
            title={tab === "server" ? "Số liệu máy chủ tính từ lúc khởi động" : undefined}
          />
          <Tooltip title={summary.dataUpdatedAt ? `Cập nhật lúc ${dayjs(summary.dataUpdatedAt).format("HH:mm:ss")}` : "Tải lại"}>
            <Button
              size="small"
              icon={<ReloadOutlined />}
              aria-label="Tải lại"
              onClick={() => qc.invalidateQueries({ queryKey: ["admin", "access"] })}
            />
          </Tooltip>
        </span>
      </div>
      <Tabs
        activeKey={tab}
        onChange={setTab}
        destroyOnHidden={false}
        items={[
          {
            key: "overview",
            label: "Tổng quan",
            children:
              summary.isLoading || !summary.data ? (
                <Skeleton active />
              ) : (
                <OverviewTab data={summary.data} onShowSessions={showSessions} />
              ),
          },
          { key: "logins", label: "Đăng nhập", children: <LoginsTab since={since} /> },
          { key: "sessions", label: "Lượt truy cập", children: <SessionsTab since={since} initialQuery={sessionQuery} /> },
          { key: "server", label: "Máy chủ", children: tab === "server" ? <ServerTab /> : null },
        ]}
      />
    </div>
  );
}
