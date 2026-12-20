import { useMemo, useState } from "react";
import { EyeInvisibleOutlined } from "@ant-design/icons";
import { Card, Col, Row, Select, Table, Tag, Tooltip, Typography } from "antd";
import dayjs from "dayjs";
import { Link } from "react-router-dom";

import type { AccessDay, AccessSummary, OnlineUser } from "@/services/adminService";

import { DailyBars, RankedBars, WeekHourHeatmap } from "./charts";
import { CLIENT_LABEL, DEVICE_LABEL, formatMinutes, pageLabel } from "./labels";
import { ago, dayTitle, DeviceCell, LiveDot, Tile, TileGrid } from "./parts";

const { Text } = Typography;

type MeasureKey = "nguoi_dung" | "luot_truy_cap" | "dang_nhap" | "luot_xem" | "cao_nhat" | "nguoi_moi";

const MEASURES: { key: MeasureKey; label: string; unit: string; extra?: (d: AccessDay) => string | undefined }[] = [
  { key: "nguoi_dung", label: "Người dùng", unit: "người dùng" },
  { key: "luot_truy_cap", label: "Lượt truy cập", unit: "lượt truy cập" },
  {
    key: "dang_nhap",
    label: "Đăng nhập",
    unit: "lần đăng nhập",
    extra: (d) => (d.dang_nhap_loi ? `${d.dang_nhap_loi} lần thất bại` : undefined),
  },
  { key: "luot_xem", label: "Lượt xem trang", unit: "lượt xem trang" },
  { key: "cao_nhat", label: "Cùng lúc cao nhất", unit: "người cùng lúc" },
  { key: "nguoi_moi", label: "Tài khoản mới", unit: "tài khoản mới" },
];

function Delta({ now, before, days }: { now: number; before: number; days: number }) {
  const diff = now - before;
  if (!before && !now) return null;
  const text = diff === 0 ? "bằng" : `${diff > 0 ? "▲" : "▼"} ${Math.abs(diff)}`;
  return (
    <span>
      {text} so với {days} ngày trước đó
    </span>
  );
}

function OnlineTable({ users }: { users: OnlineUser[] }) {
  return (
    <Table<OnlineUser>
      rowKey="user_id"
      size="small"
      dataSource={users}
      pagination={users.length > 8 ? { pageSize: 8, size: "small", showSizeChanger: false } : false}
      locale={{ emptyText: "Hiện không có ai đang dùng hệ thống" }}
      scroll={{ x: "max-content" }}
      columns={[
        {
          title: "Người dùng",
          render: (_, u) => (
            <div style={{ minWidth: 180 }}>
              <LiveDot on={u.dang_hien} />{" "}
              <Text strong>{u.ho_va_ten}</Text>
              {u.is_guest && (
                <Tag style={{ marginLeft: 6 }} color="orange">
                  Khách
                </Tag>
              )}
              <Text type="secondary" style={{ display: "block", fontSize: 12 }}>
                {u.don_vi ?? u.email}
              </Text>
            </div>
          ),
        },
        {
          title: "Đang xem",
          render: (_, u) => (
            <div style={{ display: "grid", gap: 4, minWidth: 200 }}>
              {u.ket_noi.map((c, i) => (
                <div key={i}>
                  {!c.dang_hien && (
                    <Tooltip title="Tab / app đang mở nhưng không ở trên màn hình">
                      <EyeInvisibleOutlined style={{ color: "#999", marginRight: 5 }} />
                    </Tooltip>
                  )}
                  <span style={{ color: c.dang_hien ? undefined : "#888" }}>{pageLabel(c.trang_key ?? c.trang)}</span>
                  {c.cuoc_hop && (
                    <Text type="secondary" style={{ display: "block", fontSize: 12, maxWidth: 320 }} ellipsis>
                      {c.cuoc_hop}
                    </Text>
                  )}
                </div>
              ))}
            </div>
          ),
        },
        {
          title: "Thiết bị",
          render: (_, u) => (
            <div style={{ display: "grid", gap: 4 }}>
              {u.ket_noi.map((c, i) => (
                <DeviceCell key={i} client={c.client} device={c.thiet_bi} browser={c.trinh_duyet} os={c.he_dieu_hanh} />
              ))}
            </div>
          ),
        },
        {
          title: "Vào lúc",
          render: (_, u) => (
            <Tooltip title={dayjs(u.tu_luc).format("HH:mm:ss DD/MM/YYYY")}>
              <span style={{ whiteSpace: "nowrap" }}>
                {dayjs(u.tu_luc).format("HH:mm")}
                <Text type="secondary" style={{ display: "block", fontSize: 12 }}>
                  {formatMinutes(dayjs().diff(dayjs(u.tu_luc), "second") / 60)}
                </Text>
              </span>
            </Tooltip>
          ),
        },
        {
          title: "Thao tác cuối",
          render: (_, u) => <span style={{ whiteSpace: "nowrap" }}>{ago(u.hoat_dong)}</span>,
        },
        {
          title: "IP",
          responsive: ["lg"],
          render: (_, u) => (
            <Text type="secondary" style={{ fontSize: 12, whiteSpace: "nowrap" }}>
              {[...new Set(u.ket_noi.map((c) => c.ip).filter(Boolean))].join(", ") || "—"}
            </Text>
          ),
        },
      ]}
    />
  );
}

export function OverviewTab({ data, onShowSessions }: { data: AccessSummary; onShowSessions: (name: string) => void }) {
  const [measure, setMeasure] = useState<MeasureKey>("nguoi_dung");
  const m = MEASURES.find((x) => x.key === measure)!;
  const bars = useMemo(
    () =>
      data.theo_ngay.map((d) => ({
        key: d.ngay,
        label: dayjs(d.ngay).format("DD/MM"),
        value: d[measure],
        title: dayTitle(d.ngay),
        extra: m.extra?.(d),
      })),
    [data.theo_ngay, measure, m],
  );
  const t = data.hom_nay;
  const k = data.ky;
  const online = data.truc_tuyen;
  const named = (list: { ten: string; so: number }[], map?: Record<string, string>) =>
    list.map((x) => ({ key: x.ten, label: map?.[x.ten] ?? x.ten, value: x.so }));

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>
      <TileGrid>
        <Tile
          label="Đang trực tuyến"
          value={<LiveDot on={online.nguoi > 0} label={String(online.nguoi)} />}
          sub={`Web ${online.web} · App ${online.app}`}
          hint="Số người đang mở web hoặc app ngay lúc này (tự cập nhật mỗi 30 giây)"
        />
        <Tile
          label="Người dùng hôm nay"
          value={t.nguoi_dung.toLocaleString("vi-VN")}
          sub={`${t.luot_truy_cap} lượt truy cập · ${t.luot_xem} lượt xem`}
        />
        <Tile
          label="Đăng nhập hôm nay"
          value={t.dang_nhap.toLocaleString("vi-VN")}
          sub={t.dang_nhap_loi ? <span style={{ color: "#B91C1C" }}>⚠ {t.dang_nhap_loi} lần thất bại</span> : "Không có lần thất bại"}
          hint="Số lần bấm đăng nhập Google. Phần lớn người dùng vẫn giữ phiên cũ nên không phải đăng nhập lại mỗi ngày."
        />
        <Tile
          label="Cùng lúc cao nhất hôm nay"
          value={t.cao_nhat.toLocaleString("vi-VN")}
          sub={t.cao_nhat_luc ? `lúc ${dayjs(t.cao_nhat_luc).format("HH:mm")}` : "—"}
          hint="Số người dùng hệ thống cùng một thời điểm, cao nhất trong ngày"
        />
        <Tile
          label={`Người dùng trong ${data.so_ngay} ngày`}
          value={k.nguoi_dung.toLocaleString("vi-VN")}
          sub={<Delta now={k.nguoi_dung} before={k.nguoi_dung_ky_truoc} days={data.so_ngay} />}
          hint={`Trên tổng ${k.tong_nguoi_dung} tài khoản đang hoạt động`}
        />
        <Tile
          label="Mỗi lượt dùng trung bình"
          value={formatMinutes(k.tb_phut_phien)}
          sub={k.trung_vi_phut_phien !== null ? `Trung vị ${formatMinutes(k.trung_vi_phut_phien)}` : undefined}
          hint="Từ lúc mở web / app đến lúc đóng, tính trên các lượt truy cập trong kỳ"
        />
      </TileGrid>

      <Card size="small" title={`Đang trực tuyến (${online.nguoi})`} styles={{ body: { padding: "4px 8px 8px" } }}>
        <OnlineTable users={online.danh_sach} />
      </Card>

      <Row gutter={[12, 12]}>
        <Col xs={24} xl={14}>
          <Card
            size="small"
            title="Theo ngày"
            style={{ height: "100%" }}
            extra={
              <Select
                size="small"
                value={measure}
                onChange={setMeasure}
                options={MEASURES.map((x) => ({ value: x.key, label: x.label }))}
                style={{ width: 170 }}
                aria-label="Chọn số liệu"
              />
            }
          >
            <DailyBars data={bars} unit={m.unit} />
          </Card>
        </Col>
        <Col xs={24} xl={10}>
          <Card size="small" title="Giờ cao điểm" extra={<Text type="secondary">lượt truy cập theo thứ & giờ</Text>} style={{ height: "100%" }}>
            <WeekHourHeatmap grid={data.gio_cao_diem} unit="lượt truy cập" />
          </Card>
        </Col>
      </Row>

      <Row gutter={[12, 12]}>
        <Col xs={24} lg={12}>
          <Card size="small" title="Trang xem nhiều" extra={<Text type="secondary">lượt xem · tỉ lệ</Text>} style={{ height: "100%" }}>
            <RankedBars
              unit="lượt xem"
              limit={10}
              items={data.trang_xem_nhieu.map((p) => ({
                key: p.trang,
                label: pageLabel(p.trang),
                value: p.so,
                hint: `${p.nguoi} người xem`,
              }))}
            />
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card size="small" title="Thiết bị & trình duyệt" extra={<Text type="secondary">theo lượt truy cập</Text>} style={{ height: "100%" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "14px 20px" }}>
              {(
                [
                  ["Nền tảng", named(data.nen_tang, CLIENT_LABEL)],
                  ["Loại thiết bị", named(data.thiet_bi, DEVICE_LABEL)],
                  ["Trình duyệt / app", named(data.trinh_duyet)],
                  ["Hệ điều hành", named(data.he_dieu_hanh)],
                ] as const
              ).map(([title, items]) => (
                <div key={title}>
                  <Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 6 }}>
                    {title}
                  </Text>
                  <RankedBars unit="lượt truy cập" limit={4} items={[...items]} />
                </div>
              ))}
            </div>
          </Card>
        </Col>
      </Row>

      <Card size="small" title={`Dùng nhiều nhất trong ${data.so_ngay} ngày`} styles={{ body: { padding: "4px 8px 8px" } }}>
        <Table
          rowKey="user_id"
          size="small"
          pagination={false}
          dataSource={data.nguoi_dung_tich_cuc}
          locale={{ emptyText: "Chưa có dữ liệu" }}
          scroll={{ x: "max-content" }}
          columns={[
            {
              title: "Người dùng",
              render: (_, u) => (
                <div style={{ minWidth: 180 }}>
                  <LiveDot on={u.dang_truc_tuyen} />{" "}
                  <Tooltip title="Xem các lượt truy cập của người này">
                    <a onClick={() => onShowSessions(u.ho_va_ten)}>{u.ho_va_ten}</a>
                  </Tooltip>
                  {u.don_vi && (
                    <Text type="secondary" style={{ display: "block", fontSize: 12 }}>
                      {u.don_vi}
                    </Text>
                  )}
                </div>
              ),
            },
            { title: "Tổng thời gian", render: (_, u) => formatMinutes(u.so_phut) },
            { title: "Lượt truy cập", dataIndex: "so_phien", align: "right" },
            { title: "Trang đã xem", dataIndex: "so_trang", align: "right", responsive: ["md"] },
            {
              title: "Lần cuối",
              render: (_, u) => (u.dang_truc_tuyen ? <LiveDot on label="Đang dùng" /> : ago(u.lan_cuoi)),
            },
          ]}
        />
        <div style={{ padding: "6px 8px 0", fontSize: 12 }}>
          <Text type="secondary">
            Lần cuối từng người dùng hệ thống xem ở <Link to="/admin/users">Người dùng</Link>.
          </Text>
        </div>
      </Card>
    </div>
  );
}
