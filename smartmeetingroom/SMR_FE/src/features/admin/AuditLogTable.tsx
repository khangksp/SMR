import { useEffect, useMemo, useState } from "react";
import { FileExcelOutlined, ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { App, Button, DatePicker, Input, Select, Space, Table, Tag, Tooltip, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import dayjs, { type Dayjs } from "dayjs";
import { Link } from "react-router-dom";

import { ROUTES } from "@/constants/routes";
import { GROUP_COLOR } from "@/features/admin/groupColors";
import { IpBlock } from "@/features/admin/security/IpBlock";
import { useElementWidth } from "@/hooks/useElementWidth";
import { adminService, type AuditLogPage, type AuditLogQuery, type AuditLogRow } from "@/services/adminService";

const { Text } = Typography;

/** Giờ ở dòng trên, ngày nhỏ ở dòng dưới — cột hẹp mà vẫn đọc được cả hai. */
export function TimeCell({ iso }: { iso: string }) {
  const t = dayjs(iso);
  return (
    <Tooltip title={t.format("HH:mm:ss DD/MM/YYYY")}>
      <span style={{ display: "block", lineHeight: 1.3, fontVariantNumeric: "tabular-nums" }}>
        {t.format("HH:mm:ss")}
        <Text type="secondary" style={{ display: "block", fontSize: 12 }}>
          {t.format("DD/MM/YY")}
        </Text>
      </span>
    </Tooltip>
  );
}

const wrap = { whiteSpace: "normal", overflowWrap: "anywhere" } as const;

export interface AuditLogFilter {
  user_id?: number;
  meeting_id?: number;
}

interface Props {
  /** Phân biệt cache giữa các bảng (vd ["audit", "meeting", 84]) */
  queryKey: unknown[];
  fetcher: (params: AuditLogQuery) => Promise<AuditLogPage>;
  /** Bảng toàn hệ thống: hiện cột Cuộc họp + IP (kèm nút Chặn) */
  system?: boolean;
  /** Lọc sẵn từ chỗ khác (bấm "Nhật ký" của một người dùng); hiện thành nhãn bỏ được */
  preset?: AuditLogFilter & { label?: string };
  onClearPreset?: () => void;
  /** Có thì hiện nút "Xuất Excel" — xuất theo đúng bộ lọc đang xem */
  exporter?: (params: AuditLogQuery) => Promise<void>;
}

const PAGE_SIZE = 20;

export function AuditLogTable({ queryKey, fetcher, system, preset, onClearPreset, exporter }: Props) {
  const { message } = App.useApp();
  const [exporting, setExporting] = useState(false);
  const [page, setPage] = useState(1);
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [groups, setGroups] = useState<string[]>([]);
  const [range, setRange] = useState<[Dayjs | null, Dayjs | null] | null>(null);
  const [boxRef, boxWidth] = useElementWidth<HTMLDivElement>();
  // Đủ chỗ thì mỗi thông tin một cột; khung hẹp (điện thoại, máy tính bảng, menu trái đang mở) gộp lại để khỏi kéo ngang
  const wide = boxWidth === 0 || boxWidth >= (system ? 1040 : 640);

  // Gõ xong 350ms mới tìm — không gọi API theo từng phím
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 350);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => setPage(1), [q, groups, range, preset?.user_id, preset?.meeting_id]);

  const params: AuditLogQuery = {
    page,
    page_size: PAGE_SIZE,
    q: q || undefined,
    nhom: groups.length ? groups.join(",") : undefined,
    tu_ngay: range?.[0]?.format("YYYY-MM-DD"),
    den_ngay: range?.[1]?.format("YYYY-MM-DD"),
    user_id: preset?.user_id,
    meeting_id: preset?.meeting_id,
  };
  const { data, isFetching, refetch } = useQuery({
    queryKey: [...queryKey, params],
    queryFn: () => fetcher(params),
    placeholderData: keepPreviousData,
  });
  const groupNames = data?.nhom ?? {};

  // Trạng thái các IP trên trang đang xem (đang chặn / máy bạn / miễn chặn) để hiện đúng nút
  const ips = useMemo(
    () => (system ? [...new Set((data?.items ?? []).map((r) => r.ip).filter((x): x is string => !!x))].sort() : []),
    [data, system],
  );
  const { data: ipInfo } = useQuery({
    queryKey: ["admin", "security", "ip-states", ips],
    queryFn: () => adminService.ipStates(ips),
    enabled: ips.length > 0,
    staleTime: 15_000,
  });
  const ipState = (ip: string | null) => (ip ? ipInfo?.states[ip] : undefined);

  const who = (r: AuditLogRow) => r.ten_nguoi ?? <Text type="secondary">Hệ thống</Text>;
  const groupTag = (v: string) => (
    <Tag color={GROUP_COLOR[v] ?? "default"} style={{ marginInlineEnd: 0 }}>
      {groupNames[v] ?? v}
    </Tag>
  );
  const meeting = (r: AuditLogRow) =>
    r.meeting_id ? (
      <Link to={ROUTES.MEETING_DETAIL(r.meeting_id)} style={wrap}>
        {r.meeting_title ?? `Cuộc họp #${r.meeting_id}`}
      </Link>
    ) : null;

  const wideColumns: ColumnsType<AuditLogRow> = [
    { title: "Thời gian", dataIndex: "created_at", width: 96, render: (v: string) => <TimeCell iso={v} /> },
    { title: "Người thực hiện", dataIndex: "ten_nguoi", width: 170, render: (_, r) => <span style={wrap}>{who(r)}</span> },
    { title: "Nhóm", dataIndex: "nhom", width: 112, render: groupTag },
    { title: "Thao tác", dataIndex: "mo_ta", render: (v: string) => <span style={wrap}>{v}</span> },
    ...(system
      ? ([
          {
            title: "Cuộc họp",
            dataIndex: "meeting_id",
            width: 190,
            render: (_, r) => meeting(r) ?? <Text type="secondary">—</Text>,
          },
          {
            title: "IP",
            dataIndex: "ip",
            width: 190,
            render: (_, r) => <IpBlock ip={r.ip} state={ipState(r.ip)} />,
          },
        ] as ColumnsType<AuditLogRow>)
      : []),
  ];

  const compactColumns: ColumnsType<AuditLogRow> = [
    { title: "Lúc", dataIndex: "created_at", width: 78, render: (v: string) => <TimeCell iso={v} /> },
    {
      title: "Thao tác",
      dataIndex: "mo_ta",
      render: (_, r) => (
        <div style={{ display: "grid", gap: 2, minWidth: 0 }}>
          <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2px 8px" }}>
            <Text strong style={wrap}>
              {who(r)}
            </Text>
            {groupTag(r.nhom)}
          </span>
          <span style={wrap}>{r.mo_ta}</span>
          {system && (r.meeting_id || r.ip) && (
            <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2px 12px", fontSize: 13 }}>
              {meeting(r)}
              {r.ip && <IpBlock ip={r.ip} state={ipState(r.ip)} />}
            </span>
          )}
        </div>
      ),
    },
  ];

  return (
    <div ref={boxRef} style={{ minWidth: 0 }}>
      <Space wrap size={8} style={{ marginBottom: 12 }}>
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder="Tìm nội dung, tên người"
          value={text}
          onChange={(e) => setText(e.target.value)}
          style={{ width: 260, maxWidth: "100%" }}
        />
        <Select
          mode="multiple"
          allowClear
          maxTagCount="responsive"
          placeholder="Mọi nhóm thao tác"
          value={groups}
          onChange={setGroups}
          style={{ minWidth: 200, maxWidth: 360 }}
          options={Object.entries(groupNames).map(([value, label]) => ({ value, label }))}
        />
        <DatePicker.RangePicker
          value={range}
          onChange={(v) => setRange(v as [Dayjs | null, Dayjs | null] | null)}
          format="DD/MM/YYYY"
          placeholder={["Từ ngày", "Đến ngày"]}
          allowEmpty={[true, true]}
          disabledDate={(d) => d.isAfter(dayjs(), "day")}
        />
        {preset?.label && (
          <Tag closable={!!onClearPreset} onClose={onClearPreset} color="blue" style={{ padding: "4px 8px" }}>
            {preset.label}
          </Tag>
        )}
        <Tooltip title="Tải lại">
          <Button icon={<ReloadOutlined />} onClick={() => refetch()} loading={isFetching} />
        </Tooltip>
        {exporter && (
          <Tooltip title="Tải về tệp Excel theo đúng bộ lọc đang chọn (tối đa 50.000 dòng mới nhất)">
            <Button
              icon={<FileExcelOutlined />}
              loading={exporting}
              disabled={!data?.total}
              onClick={async () => {
                setExporting(true);
                try {
                  await exporter(params);
                } catch {
                  message.error("Không xuất được nhật ký, vui lòng thử lại.");
                } finally {
                  setExporting(false);
                }
              }}
            >
              Xuất Excel
            </Button>
          </Tooltip>
        )}
      </Space>

      <Table<AuditLogRow>
        rowKey="id"
        size="small"
        tableLayout="fixed"
        loading={isFetching && !data}
        dataSource={data?.items}
        pagination={{
          current: page,
          pageSize: PAGE_SIZE,
          total: data?.total ?? 0,
          showSizeChanger: false,
          onChange: setPage,
          showTotal: (total) => `${total} thao tác`,
          hideOnSinglePage: true,
          size: wide ? undefined : "small",
        }}
        locale={{ emptyText: "Chưa có thao tác nào" }}
        columns={wide ? wideColumns : compactColumns}
      />
    </div>
  );
}
