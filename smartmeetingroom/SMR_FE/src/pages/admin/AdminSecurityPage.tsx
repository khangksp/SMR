import { useCallback, useState } from "react";
import { StopOutlined } from "@ant-design/icons";
import { Alert, Badge, Button, Card, Form, Input, Modal, Popconfirm, Select, Table, Tabs, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";

import { TimeCell } from "@/features/admin/AuditLogTable";
import { ActivityTab, type ActivityMeta } from "@/features/admin/security/ActivityTab";
import { BAN_DURATIONS, useIpBlockActions } from "@/features/admin/security/ipActions";
import { PushCard } from "@/features/admin/security/PushCard";
import { useElementWidth } from "@/hooks/useElementWidth";
import { adminService, type SecurityBan } from "@/services/adminService";

const { Title, Text } = Typography;

const wrap = { whiteSpace: "normal", overflowWrap: "anywhere" } as const;

/** 168 → "7 ngày", 24 → "1 ngày", 5 → "5 giờ" */
const span = (hours: number) => (hours >= 24 && hours % 24 === 0 ? `${hours / 24} ngày` : `${hours} giờ`);

/** Bảo mật: xem ai đang làm gì, ở đâu (Hoạt động) và các IP đang bị chặn. Kẻ phá bị tự chặn theo ngưỡng cố định
 * trong cấu hình máy chủ; quản trị viên chặn / gỡ chặn ngay trên từng dòng. */
export function AdminSecurityPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "bans" ? "bans" : "activity";
  const setTab = (key: string) => setParams(key === "bans" ? { tab: "bans" } : {}, { replace: true });
  const [meta, setMeta] = useState<ActivityMeta | null>(null);
  const onMeta = useCallback((m: ActivityMeta) => setMeta(m), []);
  const [banOpen, setBanOpen] = useState(false);
  const [form] = Form.useForm<{ ip: string; hours: number; reason?: string }>();
  const { ban, unban } = useIpBlockActions();
  const [boxRef, width] = useElementWidth<HTMLDivElement>();
  const wide = width === 0 || width >= 760;

  const { data, isFetching } = useQuery({
    queryKey: ["admin", "security", "overview"],
    queryFn: () => adminService.securityOverview(50),
    refetchInterval: 30_000,
  });
  const rules = data?.rules;
  const banCount = meta?.bans ?? data?.bans.length ?? 0;

  const unbanButton = (r: SecurityBan) => (
    <Popconfirm
      title={`Gỡ chặn ${r.ip}?`}
      okText="Gỡ chặn"
      cancelText="Thôi"
      onConfirm={() => unban.mutateAsync(r.ip).catch(() => undefined)}
    >
      <Button size="small" loading={unban.isPending && unban.variables === r.ip}>
        Gỡ chặn
      </Button>
    </Popconfirm>
  );
  const byWho = (r: SecurityBan) => r.by ?? <Text type="secondary">Tự động</Text>;

  const wideColumns: ColumnsType<SecurityBan> = [
    {
      title: "IP",
      dataIndex: "ip",
      width: 170,
      render: (v: string) => (
        <Text code style={wrap}>
          {v}
        </Text>
      ),
    },
    { title: "Lý do", dataIndex: "reason", render: (v: string) => <span style={wrap}>{v}</span> },
    { title: "Chặn lúc", dataIndex: "at", width: 96, render: (v: string) => <TimeCell iso={v} /> },
    { title: "Chặn đến", dataIndex: "until", width: 96, render: (v: string) => <TimeCell iso={v} /> },
    { title: "Người chặn", dataIndex: "by", width: 150, render: (_, r) => <span style={wrap}>{byWho(r)}</span> },
    { title: "", key: "act", width: 96, render: (_, r) => unbanButton(r) },
  ];
  const compactColumns: ColumnsType<SecurityBan> = [
    {
      title: "IP đang bị chặn",
      dataIndex: "ip",
      render: (_, r) => (
        <div style={{ display: "grid", gap: 2, minWidth: 0 }}>
          <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <Text code style={wrap}>
              {r.ip}
            </Text>
            {unbanButton(r)}
          </span>
          <span style={wrap}>{r.reason}</span>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {byWho(r)} · đến {new Date(r.until).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}
          </Text>
        </div>
      ),
    },
  ];

  return (
    <div ref={boxRef} style={{ minWidth: 0 }}>
      <Title level={4} style={{ marginTop: 0, marginBottom: 4 }}>
        Bảo mật
      </Title>
      <Text type="secondary" style={{ display: "block", marginBottom: 4 }}>
        Xem ai đang làm gì, ở trang nào; thấy lạ thì bấm <Text strong>Chặn</Text> ngay trên dòng đó.
        {rules && data?.enabled
          ? ` Hệ thống tự chặn ${span(rules.ban_hours)} những IP gửi chuỗi tấn công ${rules.attack_limit} lần/giờ, dò đường dẫn lạ ${rules.trap_limit} lần/giờ, hoặc gây ${rules.fail_limit} lỗi trong ${rules.fail_window_minutes} phút khi chưa đăng nhập.`
          : ""}
      </Text>
      {data && !data.enabled && (
        <Alert
          type="warning"
          showIcon
          style={{ margin: "8px 0" }}
          message="Tự chặn đang tắt"
          description="Máy chủ đang đặt SECURITY_ENABLED=false nên không phát hiện và không chặn IP nào. Bật lại trong tệp cấu hình của máy chủ."
        />
      )}
      <PushCard />

      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          {
            key: "activity",
            label: (
              <Badge count={meta?.unacked ?? 0} size="small" offset={[8, -2]} overflowCount={99}>
                Hoạt động
              </Badge>
            ),
            children: <ActivityTab onMeta={onMeta} />,
          },
          {
            key: "bans",
            label: `Đang chặn (${banCount})`,
            children: (
              <>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    marginBottom: 12,
                  }}
                >
                  <Text type="secondary">
                    IP bạn đang dùng: <Text code>{data?.your_ip || "không rõ"}</Text>
                  </Text>
                  <Button icon={<StopOutlined />} onClick={() => setBanOpen(true)}>
                    Chặn một IP
                  </Button>
                </div>
                <Card size="small" styles={{ body: { padding: 0 } }} style={{ marginBottom: 8 }}>
                  <Table<SecurityBan>
                    rowKey="ip"
                    size="small"
                    tableLayout="fixed"
                    loading={isFetching && !data}
                    dataSource={data?.bans}
                    pagination={{ pageSize: 20, showSizeChanger: false, hideOnSinglePage: true }}
                    locale={{ emptyText: "Không có IP nào đang bị chặn" }}
                    columns={wide ? wideColumns : compactColumns}
                  />
                </Card>
                <Text type="secondary" style={{ display: "block", fontSize: 13 }}>
                  Lỡ tự chặn chính mình, không vào được trang? Người quản lý máy chủ chạy lệnh{" "}
                  <Text code copyable>
                    docker compose exec api python scripts/unban_ip.py --all
                  </Text>{" "}
                  để gỡ mọi IP đang bị chặn.
                </Text>
              </>
            ),
          },
        ]}
      />

      <Modal
        open={banOpen}
        title="Chặn một IP"
        okText="Chặn"
        okButtonProps={{ danger: true }}
        cancelText="Thôi"
        confirmLoading={ban.isPending}
        onCancel={() => setBanOpen(false)}
        onOk={() => form.submit()}
        destroyOnHidden
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{ hours: 168 }}
          onFinish={(v) =>
            ban
              .mutateAsync({ ip: v.ip.trim(), hours: v.hours, reason: v.reason?.trim() || undefined })
              .then(() => {
                setBanOpen(false);
                form.resetFields();
              })
              .catch(() => undefined)
          }
        >
          <Form.Item name="ip" label="Địa chỉ IP" rules={[{ required: true, message: "Nhập địa chỉ IP" }]}>
            <Input placeholder="vd 45.67.89.10" autoFocus />
          </Form.Item>
          <Form.Item name="hours" label="Chặn trong" rules={[{ required: true }]}>
            <Select options={BAN_DURATIONS} style={{ width: 160 }} />
          </Form.Item>
          <Form.Item name="reason" label="Lý do">
            <Input.TextArea rows={2} maxLength={200} placeholder="vd dò mật khẩu, gửi yêu cầu bất thường" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
