import { useEffect, useState } from "react";
import {
  CloudDownloadOutlined,
  CloudUploadOutlined,
  DeleteOutlined,
  ReloadOutlined,
  RollbackOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import { Alert, App, Button, Card, Empty, Input, Modal, Popconfirm, Select, Space, Table, Tabs, Tag, Tooltip, Typography } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useSearchParams } from "react-router-dom";

import { ApiClientError } from "@/api/client";
import { OpsSettingsForm } from "@/features/admin/ops/OpsSettingsForm";
import { adminService, type BackupItem, type BackupStatus, type ServerLogFile } from "@/services/adminService";
import { formatBytes } from "@/services/personalDocService";

const { Title, Text, Paragraph } = Typography;

const time = (v?: string | null) => (v ? dayjs(v).format("HH:mm DD/MM/YYYY") : "—");
const BACKUPS_KEY = ["admin", "backups"] as const;

function errorText(err: unknown) {
  return err instanceof ApiClientError ? err.message : "Không thực hiện được, vui lòng thử lại.";
}

function ServiceState({ status }: { status: BackupStatus }) {
  if (status.state === "off") return <Tag>Chưa nối</Tag>;
  if (status.state === "down") return <Tag color="red">Không chạy</Tag>;
  if (status.state === "running")
    return <Tag color="processing">{status.action === "restore" ? "Đang khôi phục" : "Đang sao lưu"}</Tag>;
  return <Tag color="green">Sẵn sàng</Tag>;
}

function StatusCard({ status, onRun, running }: { status: BackupStatus; onRun: () => void; running: boolean }) {
  const busy = status.state === "running" || !!status.pending_backup || !!status.pending_restore;
  return (
    <Card
      size="small"
      title={
        <span>
          Dịch vụ sao lưu <ServiceState status={status} />
        </span>
      }
      extra={
        <Button
          type="primary"
          icon={<CloudUploadOutlined />}
          onClick={onRun}
          loading={running}
          disabled={status.state === "off" || busy}
        >
          Sao lưu ngay
        </Button>
      }
    >
      <div style={{ display: "grid", gap: 6, overflowWrap: "anywhere" }}>
        {status.message && <Alert type={status.state === "off" ? "info" : "error"} showIcon message={status.message} />}
        {status.state === "running" && status.detail && <Alert type="info" showIcon message={status.detail} />}
        {status.pending_backup && <Alert type="info" showIcon message="Đã gửi yêu cầu sao lưu, dịch vụ sẽ nhận trong vài giây." />}
        {status.pending_restore && (
          <Alert type="warning" showIcon message={`Đã gửi yêu cầu khôi phục từ ${status.pending_restore}, dịch vụ sẽ nhận trong vài giây.`} />
        )}
        {status.state !== "off" && (
          <Text type="secondary">
            Lần thành công gần nhất: {time(status.last_ok_at)}
            {status.state === "idle" && status.detail ? ` — ${status.detail}` : status.last_ok_file ? ` (${status.last_ok_file})` : ""}
          </Text>
        )}
        {status.last_error && (
          <Text type="danger">
            Lỗi gần nhất ({time(status.last_error_at)}): {status.last_error}
          </Text>
        )}
      </div>
    </Card>
  );
}

function RestoreModal({ item, onClose }: { item: BackupItem | null; onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [typed, setTyped] = useState("");
  useEffect(() => setTyped(""), [item]);
  const restore = useMutation({
    mutationFn: () => adminService.restoreBackup(item!.id, typed.trim()),
    onSuccess: () => {
      message.success("Đã gửi yêu cầu khôi phục.");
      qc.invalidateQueries({ queryKey: BACKUPS_KEY });
      onClose();
    },
    onError: (e) => message.error(errorText(e)),
  });
  const ok = !!item && (typed.trim() === item.id || typed.trim() === item.name);
  return (
    <Modal
      open={!!item}
      title="Khôi phục CSDL từ bản sao lưu"
      okText="Khôi phục"
      cancelText="Thôi"
      okButtonProps={{ danger: true, disabled: !ok }}
      confirmLoading={restore.isPending}
      onOk={() => restore.mutate()}
      onCancel={onClose}
      destroyOnHidden
    >
      {item && (
        <>
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 12 }}
            message="Toàn bộ dữ liệu sẽ quay về lúc tạo bản này"
            description={
              <>
                Mọi thay đổi sau {time(item.created_at)} (cuộc họp, biên bản, điểm danh, tài khoản…) sẽ mất. Trước khi
                nạp, hệ thống tự sao lưu dữ liệu hiện tại thành bản có nhãn “Trước khôi phục” để quay lại được. Trong lúc
                khôi phục (vài phút), người đang dùng có thể gặp lỗi.
              </>
            }
          />
          <Paragraph style={{ marginBottom: 6 }}>
            Gõ lại tên bản sao lưu để xác nhận: <Text code>{item.id}</Text>
          </Paragraph>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={item.id} autoFocus />
        </>
      )}
    </Modal>
  );
}

function BackupsTab() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [restoring, setRestoring] = useState<BackupItem | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);

  const { data, isFetching, refetch } = useQuery({
    queryKey: BACKUPS_KEY,
    queryFn: () => adminService.backups(),
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s && (s.state === "running" || s.pending_backup || s.pending_restore) ? 4000 : 30_000;
    },
  });

  const run = useMutation({
    mutationFn: adminService.runBackup,
    onSuccess: () => {
      message.success("Đã gửi yêu cầu sao lưu.");
      qc.invalidateQueries({ queryKey: BACKUPS_KEY });
    },
    onError: (e) => message.error(errorText(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => adminService.deleteBackup(id),
    onSuccess: () => {
      message.success("Đã xoá bản sao lưu.");
      qc.invalidateQueries({ queryKey: BACKUPS_KEY });
    },
    onError: (e) => message.error(errorText(e)),
  });
  const download = async (item: BackupItem) => {
    setDownloading(item.id);
    try {
      await adminService.downloadBackup(item);
    } catch (e) {
      message.error(errorText(e));
    } finally {
      setDownloading(null);
    }
  };

  if (!data) return <Card loading size="small" />;
  const status = data.status;
  const busy = status.state === "running" || !!status.pending_restore;

  return (
    <div style={{ display: "grid", gap: 12, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <div
        style={{
          display: "grid",
          gap: 12,
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))",
          alignItems: "start",
        }}
      >
        <div style={{ minWidth: 0 }}>
          <StatusCard status={status} onRun={() => run.mutate()} running={run.isPending} />
        </div>
        <div style={{ minWidth: 0 }}>
          <OpsSettingsForm groups={["Sao lưu"]} columns={false} />
        </div>
      </div>

      <Card
        size="small"
        title={`Các bản sao lưu${data.backups ? ` (${data.backups.length})` : ""}`}
        extra={
          <Tooltip title="Tải lại">
            <Button size="small" icon={<ReloadOutlined />} onClick={() => refetch()} loading={isFetching} />
          </Tooltip>
        }
        styles={{ body: { padding: 0 } }}
      >
        {data.backups === null ? (
          <Empty
            style={{ padding: 16 }}
            description="Chưa nối thư mục sao lưu: chỉ có khi hệ thống chạy bằng docker compose."
          />
        ) : (
          <Table<BackupItem>
            rowKey="id"
            size="small"
            dataSource={data.backups}
            scroll={{ x: "max-content" }}
            pagination={{ pageSize: 15, showSizeChanger: false, hideOnSinglePage: true }}
            locale={{ emptyText: "Chưa có bản sao lưu nào" }}
            columns={[
              {
                title: "Bản sao lưu",
                dataIndex: "id",
                render: (v: string, r) => (
                  <span>
                    <Text code>{v}</Text>
                    {r.kind === "truoc_khoi_phuc" && (
                      <Tooltip title="Tự tạo ngay trước một lần khôi phục — dữ liệu lúc đó">
                        <Tag color="orange" style={{ marginInlineStart: 6 }}>
                          Trước khôi phục
                        </Tag>
                      </Tooltip>
                    )}
                  </span>
                ),
              },
              { title: "Lúc tạo", dataIndex: "created_at", width: 150, render: time },
              { title: "Dung lượng", dataIndex: "size", width: 110, align: "right", render: (v: number) => formatBytes(v) },
              {
                title: "",
                width: 280,
                render: (_: unknown, r: BackupItem) => (
                  <Space size={4} wrap>
                    <Tooltip title="Tải về máy (được ghi nhật ký và báo qua thư)">
                      <Button
                        size="small"
                        icon={<CloudDownloadOutlined />}
                        loading={downloading === r.id}
                        onClick={() => download(r)}
                      >
                        Tải về
                      </Button>
                    </Tooltip>
                    <Button
                      size="small"
                      icon={<RollbackOutlined />}
                      disabled={busy || !status.alive}
                      onClick={() => setRestoring(r)}
                    >
                      Khôi phục
                    </Button>
                    <Popconfirm
                      title={`Xoá bản ${r.id}?`}
                      description="Xoá rồi không lấy lại được."
                      okText="Xoá"
                      okButtonProps={{ danger: true }}
                      cancelText="Thôi"
                      onConfirm={() => remove.mutate(r.id)}
                    >
                      <Button size="small" danger icon={<DeleteOutlined />} loading={remove.isPending && remove.variables === r.id} />
                    </Popconfirm>
                  </Space>
                ),
              },
            ]}
          />
        )}
      </Card>
      <Text type="secondary">
        Bản sao lưu chứa toàn bộ dữ liệu, kể cả thông tin cá nhân: chỉ tải về khi cần và cất ở nơi an toàn. Nên cấu hình
        thư mục sao lưu (BACKUP_DIR) trỏ sang ổ khác hoặc ổ mạng, không để chung ổ với CSDL.
      </Text>
      <RestoreModal item={restoring} onClose={() => setRestoring(null)} />
    </div>
  );
}

function ServerLogsTab() {
  const { message } = App.useApp();
  const { data } = useQuery({ queryKey: BACKUPS_KEY, queryFn: () => adminService.backups() });
  const logs: ServerLogFile[] = data?.logs ?? [];
  const [name, setName] = useState<string>();
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [lines, setLines] = useState(200);
  const [downloading, setDownloading] = useState(false);
  const current = name ?? logs.find((l) => l.name.startsWith("access-"))?.name ?? logs[0]?.name;

  const tail = useQuery({
    queryKey: ["admin", "server-log", current, search, lines],
    queryFn: () => adminService.serverLogTail(current!, { lines, q: search || undefined }),
    enabled: !!current,
  });

  if (data && data.logs === null)
    return <Empty description="Chưa nối thư mục nhật ký máy chủ web: chỉ có khi hệ thống chạy bằng docker compose." />;

  return (
    <Card
      size="small"
      title={
        <Space wrap size={8}>
          <Select
            size="small"
            value={current}
            onChange={setName}
            style={{ minWidth: 220 }}
            placeholder="Chọn tệp nhật ký"
            options={logs.map((l) => ({
              value: l.name,
              label: `${l.name} · ${formatBytes(l.size)}`,
            }))}
          />
          <Input.Search
            size="small"
            allowClear
            placeholder="Lọc theo IP, đường dẫn…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onSearch={(v) => setSearch(v.trim())}
            enterButton={<SearchOutlined />}
            style={{ width: 260 }}
          />
          <Select
            size="small"
            value={lines}
            onChange={setLines}
            options={[100, 200, 500, 1000, 2000].map((n) => ({ value: n, label: `${n} dòng cuối` }))}
          />
        </Space>
      }
      extra={
        <Space size={4}>
          <Tooltip title="Tải lại">
            <Button size="small" icon={<ReloadOutlined />} onClick={() => tail.refetch()} loading={tail.isFetching} />
          </Tooltip>
          <Button
            size="small"
            icon={<CloudDownloadOutlined />}
            disabled={!current}
            loading={downloading}
            onClick={async () => {
              if (!current) return;
              setDownloading(true);
              try {
                await adminService.downloadServerLog(current);
              } catch (e) {
                message.error(errorText(e));
              } finally {
                setDownloading(false);
              }
            }}
          >
            Tải cả tệp
          </Button>
        </Space>
      }
    >
      {!logs.length ? (
        <Empty description="Chưa có tệp nhật ký nào" />
      ) : (
        <>
          {tail.data?.truncated && (
            <Text type="secondary" style={{ display: "block", marginBottom: 6 }}>
              Tệp lớn: chỉ xem và lọc trong phần cuối (4 MB gần nhất). Cần tra cả tệp thì bấm “Tải cả tệp”.
            </Text>
          )}
          <pre
            style={{
              margin: 0,
              maxHeight: "60vh",
              overflow: "auto",
              fontSize: 12,
              lineHeight: 1.5,
              background: "#1f1f23",
              color: "#e8e8e8",
              padding: 10,
              borderRadius: 6,
              whiteSpace: "pre",
            }}
          >
            {tail.isLoading
              ? "Đang tải…"
              : tail.data?.lines.length
                ? tail.data.lines.join("\n")
                : search
                  ? "Không có dòng nào khớp."
                  : "Tệp trống."}
          </pre>
          <Text type="secondary" style={{ display: "block", marginTop: 6 }}>
            Mỗi dòng: IP — thời gian — yêu cầu — mã trả về — dung lượng — trang trước — trình duyệt — thời gian xử lý.
            Nhật ký cũ hơn số ngày đã chọn ở thẻ Bản sao lưu sẽ tự xoá.
          </Text>
        </>
      )}
    </Card>
  );
}

/** Sao lưu CSDL (xem, sao lưu ngay, tải, khôi phục, lịch tự sao lưu) + nhật ký truy cập máy chủ web. */
export function AdminBackupsPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "logs" ? "logs" : "backups";
  return (
    <div>
      <Title level={4} style={{ marginTop: 0, marginBottom: 4 }}>
        Sao lưu
      </Title>
      <Text type="secondary" style={{ display: "block", marginBottom: 8 }}>
        Hệ thống tự sao lưu cơ sở dữ liệu mỗi ngày theo giờ đã chọn. Tại đây có thể sao lưu ngay, tải bản sao lưu về,
        khôi phục khi có sự cố, và xem nhật ký truy cập máy chủ web.
      </Text>
      <Tabs
        activeKey={tab}
        onChange={(k) => setParams(k === "logs" ? { tab: "logs" } : {}, { replace: true })}
        items={[
          { key: "backups", label: "Bản sao lưu", children: <BackupsTab /> },
          { key: "logs", label: "Nhật ký máy chủ web", children: tab === "logs" ? <ServerLogsTab /> : null },
        ]}
      />
    </div>
  );
}
