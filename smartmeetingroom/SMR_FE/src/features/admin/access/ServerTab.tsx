import { useMemo } from "react";
import { Card, Col, Progress, Row, Skeleton, Table, Typography } from "antd";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";

import { adminService, type ApiStat } from "@/services/adminService";

import { CHART, TimeLine } from "./charts";
import { formatBytesShort, formatMinutes } from "./labels";
import { Tile, TileGrid } from "./parts";

const { Text } = Typography;

function ApiTable({ rows, sortBy }: { rows: ApiStat[]; sortBy: "tb_ms" | "so" }) {
  return (
    <Table<ApiStat>
      rowKey="api"
      size="small"
      pagination={false}
      dataSource={rows}
      scroll={{ x: "max-content" }}
      locale={{ emptyText: "Chưa có dữ liệu" }}
      columns={[
        {
          title: "API",
          dataIndex: "api",
          render: (v: string) => <code style={{ fontSize: 12, whiteSpace: "nowrap" }}>{v}</code>,
        },
        { title: "Số lần", dataIndex: "so", align: "right", render: (v: number) => (sortBy === "so" ? <b>{v.toLocaleString("vi-VN")}</b> : v.toLocaleString("vi-VN")) },
        {
          title: "TB",
          dataIndex: "tb_ms",
          align: "right",
          render: (v: number) => <span style={{ whiteSpace: "nowrap", fontWeight: sortBy === "tb_ms" ? 600 : undefined }}>{v} ms</span>,
        },
        ...(sortBy === "tb_ms"
          ? [{ title: "Lâu nhất", dataIndex: "max_ms", align: "right" as const, render: (v: number) => <span style={{ whiteSpace: "nowrap" }}>{v} ms</span> }]
          : []),
        {
          title: "Lỗi",
          dataIndex: "loi",
          align: "right",
          render: (v: number) => (v ? <span style={{ color: CHART.critical }}>{v}</span> : <Text type="secondary">0</Text>),
        },
      ]}
    />
  );
}

/** Tình trạng máy chủ từ lúc khởi động — tự cập nhật mỗi 15 giây khi đang mở tab này. */
export function ServerTab() {
  const { data, isLoading } = useQuery({
    queryKey: ["admin", "access", "server"],
    queryFn: () => adminService.accessServer(),
    refetchInterval: 15_000,
  });
  const points = useMemo(
    () =>
      (data?.theo_phut ?? []).map((p) => ({
        key: p.luc,
        label: dayjs(p.luc).format("HH:mm"),
        value: p.so,
        flagged: p.loi > 0,
        extra: [p.tb_ms !== null ? `trung bình ${p.tb_ms} ms` : null, p.loi ? `${p.loi} lỗi máy chủ` : null].filter(Boolean).join(" · ") || undefined,
      })),
    [data],
  );
  if (isLoading || !data) return <Skeleton active />;

  const uptimeMin = dayjs().diff(dayjs(data.khoi_dong_luc), "second") / 60;
  const disk = data.luu_tru.o_dia;
  const diskUsed = disk ? Math.round(((disk.tong - disk.trong) / disk.tong) * 100) : 0;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>
      <TileGrid>
        <Tile label="Đã chạy liên tục" value={formatMinutes(uptimeMin)} sub={`từ ${dayjs(data.khoi_dong_luc).format("HH:mm DD/MM/YYYY")}`} />
        <Tile
          label="Yêu cầu trong 60 phút"
          value={data.yeu_cau_60_phut.toLocaleString("vi-VN")}
          sub={`${data.yeu_cau_24_gio.toLocaleString("vi-VN")} trong 24 giờ`}
        />
        <Tile
          label="Thời gian xử lý"
          value={data.tb_ms !== null ? `${data.tb_ms} ms` : "—"}
          sub={data.p95_ms !== null ? `95% yêu cầu dưới ${data.p95_ms} ms` : undefined}
          hint="Tính trên 2.000 yêu cầu gần nhất"
        />
        <Tile
          label="Lỗi máy chủ (5xx)"
          value={
            data.loi_5xx ? <span style={{ color: CHART.critical }}>⚠ {data.loi_5xx}</span> : <span>0</span>
          }
          sub={`${data.loi_60_phut} trong 60 phút · ${data.loi_4xx} yêu cầu bị từ chối (4xx)`}
          hint="4xx thường là bình thường: phiên hết hạn tự gia hạn, không có quyền, nhập thiếu..."
        />
        <Tile label="Kết nối realtime" value={data.ket_noi_socket} sub="tab web + app đang mở" />
        <Tile
          label="Tệp đã tải lên"
          value={formatBytesShort(data.luu_tru.tai_len)}
          sub={
            disk ? (
              <span>
                {data.luu_tru.so_file.toLocaleString("vi-VN")} tệp · ổ đĩa còn trống {formatBytesShort(disk.trong)}
                <Progress percent={diskUsed} size="small" showInfo={false} strokeColor={diskUsed >= 90 ? CHART.critical : CHART.bar} style={{ margin: 0 }} />
              </span>
            ) : (
              `${data.luu_tru.so_file} tệp`
            )
          }
        />
      </TileGrid>

      <Card size="small" title="Yêu cầu mỗi phút" extra={<Text type="secondary">60 phút gần nhất</Text>}>
        <TimeLine points={points} unit="yêu cầu" flagLabel="Phút có lỗi máy chủ" />
      </Card>

      <Row gutter={[12, 12]}>
        <Col xs={24} xl={12}>
          <Card size="small" title="API chậm nhất" extra={<Text type="secondary">từ 3 lần gọi trở lên</Text>} styles={{ body: { padding: "4px 8px 8px" } }} style={{ height: "100%" }}>
            <ApiTable rows={data.cham_nhat} sortBy="tb_ms" />
          </Card>
        </Col>
        <Col xs={24} xl={12}>
          <Card size="small" title="API gọi nhiều nhất" styles={{ body: { padding: "4px 8px 8px" } }} style={{ height: "100%" }}>
            <ApiTable rows={data.goi_nhieu} sortBy="so" />
          </Card>
        </Col>
      </Row>

      <Card size="small" title="Lỗi máy chủ gần đây" styles={{ body: { padding: "4px 8px 8px" } }}>
        <Table
          rowKey={(r) => `${r.luc}-${r.duong_dan}`}
          size="small"
          pagination={false}
          dataSource={data.loi_gan_day}
          scroll={{ x: "max-content" }}
          locale={{ emptyText: "Không có lỗi nào từ lúc máy chủ khởi động" }}
          columns={[
            { title: "Lúc", dataIndex: "luc", render: (v: string) => dayjs(v).format("HH:mm:ss DD/MM") },
            { title: "Mã", dataIndex: "ma", render: (v: number) => <span style={{ color: CHART.critical }}>{v}</span> },
            { title: "API", dataIndex: "api", render: (v: string) => <code style={{ fontSize: 12 }}>{v}</code> },
            { title: "Đường dẫn", dataIndex: "duong_dan", render: (v: string) => <Text type="secondary">{v}</Text> },
          ]}
        />
        <Text type="secondary" style={{ display: "block", fontSize: 12, padding: "6px 8px 0" }}>
          Số liệu máy chủ chỉ lưu trong bộ nhớ và bắt đầu lại từ 0 mỗi lần khởi động lại. Chi tiết lỗi xem trong log của
          máy chủ.
        </Text>
      </Card>
    </div>
  );
}
