import { useEffect, useState } from "react";
import { CheckCircleFilled, CloseCircleFilled } from "@ant-design/icons";
import { Input, Select, Table, Tooltip, Typography } from "antd";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";

import { adminService, type ClientKind, type LoginRow, type SessionRow } from "@/services/adminService";

import { formatMinutes, pageLabel } from "./labels";
import { DeviceCell, LiveDot } from "./parts";

const { Text } = Typography;
const PAGE_SIZE = 20;

/** Ô tìm kiếm gõ xong 300ms mới gửi. */
function useDebounced(value: string) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value.trim()), 300);
    return () => clearTimeout(t);
  }, [value]);
  return v;
}

const CLIENT_OPTIONS = [
  { value: "web", label: "Web" },
  { value: "app", label: "App" },
];

function Filters({ children }: { children: React.ReactNode }) {
  return <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>{children}</div>;
}

function When({ iso }: { iso: string }) {
  return (
    <Tooltip title={dayjs(iso).format("HH:mm:ss DD/MM/YYYY")}>
      <span style={{ whiteSpace: "nowrap" }}>{dayjs(iso).format("HH:mm DD/MM/YYYY")}</span>
    </Tooltip>
  );
}

/** Lịch sử đăng nhập: ai, lúc nào, thành công hay bị từ chối (vì sao), từ thiết bị / IP nào. */
export function LoginsTab({ since }: { since: string }) {
  const [q, setQ] = useState("");
  const search = useDebounced(q);
  const [result, setResult] = useState<"ok" | "fail" | undefined>();
  const [client, setClient] = useState<ClientKind | undefined>();
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [search, result, client, since]);

  const params = { q: search || undefined, ket_qua: result, client, tu_ngay: since, page, page_size: PAGE_SIZE };
  const { data, isFetching } = useQuery({
    queryKey: ["admin", "access", "logins", params],
    queryFn: () => adminService.accessLogins(params),
    placeholderData: keepPreviousData,
  });

  return (
    <div>
      <Filters>
        <Input.Search allowClear placeholder="Tên, email hoặc IP" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 260, maxWidth: "100%" }} />
        <Select
          allowClear
          placeholder="Mọi kết quả"
          value={result}
          onChange={setResult}
          style={{ width: 160 }}
          options={[
            { value: "ok", label: "Thành công" },
            { value: "fail", label: "Thất bại" },
          ]}
        />
        <Select allowClear placeholder="Web và app" value={client} onChange={setClient} style={{ width: 140 }} options={CLIENT_OPTIONS} />
      </Filters>
      <Table<LoginRow>
        rowKey="id"
        size="small"
        loading={isFetching}
        dataSource={data?.items ?? []}
        scroll={{ x: "max-content" }}
        locale={{ emptyText: "Chưa có lần đăng nhập nào trong khoảng này" }}
        pagination={{
          current: page,
          pageSize: PAGE_SIZE,
          total: data?.total ?? 0,
          onChange: setPage,
          size: "small",
          showSizeChanger: false,
          showTotal: (t) => `${t} lần`,
        }}
        columns={[
          { title: "Thời gian", render: (_, r) => <When iso={r.created_at} />, width: 150 },
          {
            title: "Người dùng",
            render: (_, r) => (
              <div style={{ minWidth: 180 }}>
                <Text strong={!!r.ho_va_ten}>{r.ho_va_ten ?? r.email ?? "Không xác định"}</Text>
                {r.ho_va_ten && r.email && (
                  <Text type="secondary" style={{ display: "block", fontSize: 12 }}>
                    {r.email}
                  </Text>
                )}
              </div>
            ),
          },
          {
            title: "Kết quả",
            render: (_, r) =>
              r.thanh_cong ? (
                <span style={{ whiteSpace: "nowrap" }}>
                  <CheckCircleFilled style={{ color: "#0aac23" }} /> Thành công
                </span>
              ) : (
                <div style={{ maxWidth: 320 }}>
                  <CloseCircleFilled style={{ color: "#dc3c3d" }} /> Thất bại
                  {r.ly_do && (
                    <Text type="secondary" style={{ display: "block", fontSize: 12 }}>
                      {r.ly_do}
                    </Text>
                  )}
                </div>
              ),
          },
          {
            title: "Thiết bị",
            render: (_, r) => <DeviceCell client={r.client} device={r.thiet_bi} browser={r.trinh_duyet} os={r.he_dieu_hanh} />,
          },
          { title: "IP", dataIndex: "ip", render: (v) => <Text type="secondary">{v ?? "—"}</Text> },
        ]}
      />
    </div>
  );
}

/** Lượt truy cập: mỗi lần mở web / app liên tục — vào lúc nào, ở lại bao lâu, xem mấy trang, dừng ở trang nào. */
export function SessionsTab({ since, initialQuery }: { since: string; initialQuery?: string }) {
  const [q, setQ] = useState(initialQuery ?? "");
  useEffect(() => {
    if (initialQuery !== undefined) setQ(initialQuery);
  }, [initialQuery]);
  const search = useDebounced(q);
  const [client, setClient] = useState<ClientKind | undefined>();
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [search, client, since]);

  const params = { q: search || undefined, client, tu_ngay: since, page, page_size: PAGE_SIZE };
  const { data, isFetching } = useQuery({
    queryKey: ["admin", "access", "sessions", params],
    queryFn: () => adminService.accessSessions(params),
    placeholderData: keepPreviousData,
  });

  return (
    <div>
      <Filters>
        <Input.Search allowClear placeholder="Tên, email hoặc IP" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 260, maxWidth: "100%" }} />
        <Select allowClear placeholder="Web và app" value={client} onChange={setClient} style={{ width: 140 }} options={CLIENT_OPTIONS} />
      </Filters>
      <Table<SessionRow>
        rowKey="id"
        size="small"
        loading={isFetching}
        dataSource={data?.items ?? []}
        scroll={{ x: "max-content" }}
        locale={{ emptyText: "Chưa có lượt truy cập nào trong khoảng này" }}
        pagination={{
          current: page,
          pageSize: PAGE_SIZE,
          total: data?.total ?? 0,
          onChange: setPage,
          size: "small",
          showSizeChanger: false,
          showTotal: (t) => `${t} lượt`,
        }}
        columns={[
          {
            title: "Người dùng",
            render: (_, s) => (
              <div style={{ minWidth: 170 }}>
                <Text strong>{s.ho_va_ten ?? `#${s.user_id}`}</Text>
                <Text type="secondary" style={{ display: "block", fontSize: 12 }}>
                  {s.email}
                </Text>
              </div>
            ),
          },
          { title: "Vào lúc", render: (_, s) => <When iso={s.bat_dau} /> },
          {
            title: "Thời lượng",
            render: (_, s) =>
              s.dang_mo ? (
                <span>
                  <LiveDot on label="Đang dùng" />
                  <Text type="secondary" style={{ display: "block", fontSize: 12 }}>
                    {formatMinutes(s.so_phut)}
                  </Text>
                </span>
              ) : (
                <span style={{ whiteSpace: "nowrap" }}>
                  {formatMinutes(s.so_phut)}
                  {s.ket_thuc && (
                    <Text type="secondary" style={{ display: "block", fontSize: 12 }}>
                      đến {dayjs(s.ket_thuc).format("HH:mm")}
                    </Text>
                  )}
                </span>
              ),
          },
          { title: "Số trang", dataIndex: "so_trang", align: "right" },
          {
            title: "Trang cuối",
            render: (_, s) => (
              <Text style={{ maxWidth: 240, display: "inline-block" }} ellipsis={{ tooltip: s.trang_cuoi }}>
                {s.trang_cuoi ? pageLabel(s.trang_cuoi) : "—"}
              </Text>
            ),
          },
          {
            title: "Thiết bị",
            render: (_, s) => <DeviceCell client={s.client} device={s.thiet_bi} browser={s.trinh_duyet} os={s.he_dieu_hanh} />,
          },
          { title: "IP", dataIndex: "ip", responsive: ["lg"], render: (v) => <Text type="secondary">{v ?? "—"}</Text> },
        ]}
      />
    </div>
  );
}
