import { useEffect, useMemo, useState } from "react";
import { CheckCircleFilled, CheckOutlined, ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { App, Button, Card, Empty, Input, Segmented, Select, Skeleton, Tag, theme, Tooltip, Typography } from "antd";
import { keepPreviousData, useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Link } from "react-router-dom";

import { ApiClientError } from "@/api/client";
import { ROUTES } from "@/constants/routes";
import { TimeCell } from "@/features/admin/AuditLogTable";
import { GROUP_COLOR } from "@/features/admin/groupColors";
import { pageLabel } from "@/features/admin/access/labels";
import { ago, DeviceCell, LiveDot } from "@/features/admin/access/parts";
import { IpBlock } from "@/features/admin/security/IpBlock";
import { useElementWidth } from "@/hooks/useElementWidth";
import {
  adminService,
  type ActivityFilter,
  type ActivityItem,
  type IpState,
  type OnlineUser,
} from "@/services/adminService";

const { Text } = Typography;

const AUTO_BAN = "security.auto_ban";
const REFRESH_MS = 15_000;
const ONLINE_PREVIEW = 6;
/** Dòng cần lưu ý chưa xem: nền vàng nhạt + vạch cam bên trái (không chỉ dựa vào màu — còn có nút "Đã xem") */
const NOTABLE_BG = "#FFFBE6";
const NOTABLE_BAR = "inset 3px 0 0 #FAAD14";

const wrap = { whiteSpace: "normal", overflowWrap: "anywhere" } as const;

export interface ActivityMeta {
  unacked: number;
  bans: number;
}

/** Ai đang trực tuyến, đang ở trang nào. */
function OnlineCard({
  users,
  states,
  wide,
  onPickIp,
}: {
  users: OnlineUser[];
  states: Record<string, IpState>;
  wide: boolean;
  onPickIp: (ip: string) => void;
}) {
  const { token } = theme.useToken();
  const [all, setAll] = useState(false);
  const shown = all ? users : users.slice(0, ONLINE_PREVIEW);
  return (
    <Card
      size="small"
      title={
        <span>
          Đang trực tuyến <Tag style={{ marginInlineStart: 4 }}>{users.length}</Tag>
        </span>
      }
      styles={{ body: { padding: users.length ? "0 12px" : 12 } }}
      style={{ marginBottom: 12 }}
    >
      {!users.length && <Text type="secondary">Không có ai đang mở web hay app.</Text>}
      {shown.map((u, i) => (
        <div
          key={u.user_id}
          style={{
            display: "grid",
            gridTemplateColumns: wide ? "minmax(150px, 220px) minmax(0, 1fr)" : "minmax(0, 1fr)",
            gap: "2px 16px",
            padding: "8px 0",
            borderTop: i ? `1px solid ${token.colorSplit}` : undefined,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <Text strong style={wrap}>
              {u.ho_va_ten}
            </Text>
            {u.is_guest && <Tag style={{ marginInlineStart: 6 }}>Khách</Tag>}
            {u.don_vi && (
              <Text type="secondary" style={{ display: "block", fontSize: 12, ...wrap }}>
                {u.don_vi}
              </Text>
            )}
          </div>
          <div style={{ display: "grid", gap: 4, minWidth: 0 }}>
            {u.ket_noi.map((c, j) => (
              <div key={j} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2px 12px", minWidth: 0 }}>
                <LiveDot on={c.dang_hien} />
                <span style={{ minWidth: 0, ...wrap }}>
                  <Text>{pageLabel(c.trang_key ?? c.trang)}</Text>
                  {c.cuoc_hop && <Text type="secondary"> — {c.cuoc_hop}</Text>}
                </span>
                <DeviceCell client={c.client} device={c.thiet_bi} browser={c.trinh_duyet} os={c.he_dieu_hanh} />
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {c.dang_hien ? ago(c.hoat_dong) : "tab đang ẩn"}
                </Text>
                <IpBlock ip={c.ip} state={c.ip ? states[c.ip] : undefined} onPick={onPickIp} />
              </div>
            ))}
          </div>
        </div>
      ))}
      {users.length > ONLINE_PREVIEW && (
        <div style={{ padding: "4px 0 8px" }}>
          <Button size="small" type="link" style={{ paddingInline: 0 }} onClick={() => setAll(!all)}>
            {all ? "Thu gọn" : `Xem cả ${users.length} người`}
          </Button>
        </div>
      )}
    </Card>
  );
}

/** Bảo mật → Hoạt động: ai đang làm gì, ở đâu (trộn nhật ký thao tác với dấu hiệu tấn công), chặn ngay trên dòng.
 * Dòng cần lưu ý (tự chặn IP, dò quét, thao tác nhạy cảm của người khác) tô vàng tới khi bấm "Đã xem". */
export function ActivityTab({ onMeta }: { onMeta?: (meta: ActivityMeta) => void }) {
  const { message } = App.useApp();
  const { token } = theme.useToken();
  const qc = useQueryClient();
  const [boxRef, width] = useElementWidth<HTMLDivElement>();
  const wide = width === 0 || width >= 860;
  // Khung hẹp (điện thoại): 4 nút lọc không đủ chỗ trên một hàng → đổi thành ô chọn
  const narrow = width > 0 && width < 600;
  const [only, setOnly] = useState<ActivityFilter>("all");
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [ip, setIp] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 350);
    return () => clearTimeout(t);
  }, [text]);

  const { data, isFetching, isLoading, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ["admin", "security", "activity", { only, q, ip }],
    queryFn: ({ pageParam }) =>
      adminService.securityActivity({ only, q: q || undefined, ip: ip ?? undefined, before: pageParam ?? undefined, limit: 60 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_before,
    refetchInterval: REFRESH_MS,
    placeholderData: keepPreviousData,
  });

  const first = data?.pages[0];
  const items = useMemo(() => {
    const seen = new Set<string>();
    return (data?.pages ?? []).flatMap((p) => p.items).filter((i) => !seen.has(i.id) && seen.add(i.id));
  }, [data]);
  const states = useMemo(
    () => Object.assign({}, ...[...(data?.pages ?? [])].reverse().map((p) => p.ips)) as Record<string, IpState>,
    [data],
  );
  const groupNames = first?.nhom ?? {};

  useEffect(() => {
    if (first) onMeta?.({ unacked: first.unacked, bans: first.bans });
  }, [first, onMeta]);

  const ack = useMutation({
    mutationFn: adminService.ackActivity,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "security", "activity"] }),
    onError: (err) => message.error(err instanceof ApiClientError ? err.message : "Không đánh dấu được, vui lòng thử lại."),
  });

  const pickIp = (v: string) => {
    setIp(v);
    setOnly("all");
  };

  const who = (r: ActivityItem) => {
    if (r.source === "signal")
      return r.who ? (
        <>
          <Text strong style={wrap}>
            {r.who}
          </Text>
          <Text type="secondary" style={{ display: "block", fontSize: 12 }}>
            đang đăng nhập
          </Text>
        </>
      ) : (
        <Text type="secondary">Chưa đăng nhập</Text>
      );
    if (r.hanh_dong === AUTO_BAN) return <Text type="secondary">Hệ thống tự chặn</Text>;
    return r.who ? (
      <Text strong style={wrap}>
        {r.who}
      </Text>
    ) : (
      <Text type="secondary">Hệ thống</Text>
    );
  };

  const action = (r: ActivityItem) => (
    <div style={{ display: "grid", gap: 2, minWidth: 0 }}>
      <span style={wrap}>
        <Tag color={GROUP_COLOR[r.nhom] ?? "default"} style={{ marginInlineEnd: 6 }}>
          {r.source === "signal" ? "Tấn công" : (groupNames[r.nhom] ?? r.nhom)}
        </Tag>
        <Tooltip title={r.ua || undefined}>
          <span>{r.action}</span>
        </Tooltip>
        {r.count > 1 && (
          <Tag color="orange" style={{ marginInlineStart: 6 }}>
            {r.count} lần
          </Tag>
        )}
      </span>
      {r.source === "signal" && (r.samples.length > 1 || (r.first_at && r.first_at !== r.at)) && (
        <Text type="secondary" style={{ fontSize: 12, ...wrap }}>
          {r.first_at && r.first_at !== r.at ? `Từ ${dayjs(r.first_at).format("HH:mm")}. ` : ""}
          {r.samples.length > 1 ? `Đã thử: ${r.samples.slice(0, 4).join(", ")}${r.count > 4 ? "…" : ""}` : ""}
        </Text>
      )}
      {r.meeting_id && (
        <Text type="secondary" style={{ fontSize: 12, ...wrap }}>
          Cuộc họp:{" "}
          <Link to={ROUTES.MEETING_DETAIL(r.meeting_id)}>{r.meeting_title ?? `#${r.meeting_id}`}</Link>
        </Text>
      )}
    </div>
  );

  const seenCell = (r: ActivityItem) => {
    if (!r.notable) return null;
    if (r.acked)
      return (
        <Tooltip title="Đã xem">
          <CheckCircleFilled style={{ color: token.colorSuccess, fontSize: 16 }} aria-label="Đã xem" />
        </Tooltip>
      );
    return (
      <Tooltip title="Đánh dấu đã xem — bỏ tô vàng">
        <Button
          size="small"
          icon={<CheckOutlined />}
          loading={ack.isPending && "ids" in (ack.variables ?? {}) && (ack.variables as { ids: string[] }).ids[0] === r.id}
          onClick={() => ack.mutate({ ids: [r.id] })}
        >
          Đã xem
        </Button>
      </Tooltip>
    );
  };

  const ipCell = (r: ActivityItem) => {
    const v = r.target_ip ?? r.ip;
    return <IpBlock ip={v} state={v ? states[v] : undefined} onPick={pickIp} />;
  };

  const cols = wide ? "88px minmax(140px, 200px) minmax(0, 1fr) minmax(150px, 220px) 92px" : "64px minmax(0, 1fr)";
  const filters = [
    { value: "all", label: "Tất cả" },
    { value: "notable", label: first?.unacked ? `Cần lưu ý (${first.unacked})` : "Cần lưu ý" },
    { value: "users", label: "Người dùng" },
    { value: "attacks", label: "Tấn công, chặn IP" },
  ];

  return (
    <div ref={boxRef} style={{ minWidth: 0 }}>
      {first && <OnlineCard users={first.online} states={states} wide={wide} onPickIp={pickIp} />}

      <Card size="small" styles={{ body: { padding: 0 } }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, padding: 12 }}>
          {narrow ? (
            <Select
              value={only}
              onChange={setOnly}
              options={filters}
              aria-label="Lọc hoạt động"
              style={{ flex: "1 1 160px", minWidth: 0 }}
            />
          ) : (
            <Segmented value={only} onChange={(v) => setOnly(v as ActivityFilter)} options={filters} />
          )}
          <Input
            allowClear
            size="middle"
            prefix={<SearchOutlined />}
            placeholder="Tìm tên, nội dung, IP"
            value={text}
            onChange={(e) => setText(e.target.value)}
            style={{ width: 220, maxWidth: "100%", flex: narrow ? "1 1 160px" : undefined }}
          />
          {ip && (
            <Tag closable color="blue" onClose={() => setIp(null)} style={{ padding: "4px 8px", marginInlineEnd: 0 }}>
              IP {ip}
            </Tag>
          )}
          <span style={{ flex: 1 }} />
          {!!first?.unacked && (
            <Button icon={<CheckOutlined />} loading={ack.isPending && "all" in (ack.variables ?? {})} onClick={() => ack.mutate({ all: true })}>
              Đã xem hết
            </Button>
          )}
          <Tooltip title={`Tự cập nhật mỗi ${REFRESH_MS / 1000} giây — bấm để tải ngay`}>
            <Button icon={<ReloadOutlined />} onClick={() => refetch()} loading={isFetching && !isFetchingNextPage} />
          </Tooltip>
        </div>

        {wide && items.length > 0 && (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: cols,
              gap: 12,
              padding: "6px 12px",
              background: "#FAFAFA",
              borderTop: `1px solid ${token.colorSplit}`,
              color: "#3F3F46",
              fontWeight: 600,
              fontSize: 13,
            }}
          >
            <span>Thời gian</span>
            <span>Người</span>
            <span>Làm gì, ở đâu</span>
            <span>IP</span>
            <span>Lưu ý</span>
          </div>
        )}

        {isLoading && <Skeleton active style={{ padding: 12 }} />}
        {!isLoading && !items.length && (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có hoạt động nào" style={{ padding: 16 }} />
        )}
        {items.map((r) => {
          const hot = r.notable && !r.acked;
          return (
            <div
              key={r.id}
              style={{
                display: "grid",
                gridTemplateColumns: cols,
                gap: wide ? 12 : "4px 10px",
                alignItems: "start",
                padding: "8px 12px",
                borderTop: `1px solid ${token.colorSplit}`,
                background: hot ? NOTABLE_BG : undefined,
                boxShadow: hot ? NOTABLE_BAR : undefined,
              }}
            >
              <TimeCell iso={r.at} />
              {wide ? (
                <>
                  <div style={{ minWidth: 0 }}>{who(r)}</div>
                  {action(r)}
                  <div style={{ minWidth: 0 }}>{ipCell(r)}</div>
                  <div>{seenCell(r)}</div>
                </>
              ) : (
                <div style={{ display: "grid", gap: 4, minWidth: 0 }}>
                  <div>{who(r)}</div>
                  {action(r)}
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 12px" }}>
                    {ipCell(r)}
                    {seenCell(r)}
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {hasNextPage && (
          <div style={{ padding: 12, borderTop: `1px solid ${token.colorSplit}`, textAlign: "center" }}>
            <Button onClick={() => fetchNextPage()} loading={isFetchingNextPage}>
              Tải thêm
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
