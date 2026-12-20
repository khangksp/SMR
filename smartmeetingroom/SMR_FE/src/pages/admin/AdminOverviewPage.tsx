import type { ReactNode } from "react";
import {
  ApartmentOutlined,
  CalendarOutlined,
  CheckCircleFilled,
  CheckSquareOutlined,
  ClusterOutlined,
  ExclamationCircleFilled,
  TeamOutlined,
  WifiOutlined,
} from "@ant-design/icons";
import { Card, Col, List, Row, Skeleton, Tag, Typography } from "antd";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Link } from "react-router-dom";

import { MEETING_STATUS_COLOR, MEETING_STATUS_LABEL } from "@/constants/meetingStatus";
import { ROUTES } from "@/constants/routes";
import { adminService } from "@/services/adminService";
import type { TrangThaiCuocHop } from "@/types";

const { Title, Text } = Typography;

function Stat({ icon, label, value, sub, to }: { icon: ReactNode; label: string; value: number; sub?: ReactNode; to?: string }) {
  const body = (
    <Card size="small" hoverable={!!to} styles={{ body: { padding: "12px 14px" } }} style={{ height: "100%" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div
          style={{
            width: 38,
            height: 38,
            borderRadius: 10,
            background: "#FEF2F2",
            color: "#B91C1C",
            display: "grid",
            placeItems: "center",
            fontSize: 18,
            flexShrink: 0,
          }}
        >
          {icon}
        </div>
        <div style={{ minWidth: 0 }}>
          <Text type="secondary" style={{ fontSize: 12.5 }}>
            {label}
          </Text>
          <div style={{ fontSize: 22, fontWeight: 700, lineHeight: 1.15 }}>{value.toLocaleString("vi-VN")}</div>
          {sub && <div style={{ fontSize: 12, color: "#6B7280" }}>{sub}</div>}
        </div>
      </div>
    </Card>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

/** Tổng quan khu quản trị: số liệu chính, tình trạng các dịch vụ đi kèm, thao tác gần đây. */
export function AdminOverviewPage() {
  const { data, isLoading } = useQuery({ queryKey: ["admin", "overview"], queryFn: () => adminService.overview() });
  if (isLoading || !data) return <Skeleton active />;
  const u = data.nguoi_dung;

  return (
    <div>
      <Title level={4} style={{ marginTop: 0, marginBottom: 14 }}>
        Tổng quan hệ thống
      </Title>
      {/* lưới tự chia cột: 6 ô một hàng trên màn rộng, 2 ô trên điện thoại */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
        <Stat
          icon={<WifiOutlined />}
          label="Đang trực tuyến"
          value={data.truc_tuyen}
          to={ROUTES.ADMIN_ACCESS}
        />
        <div>
          <Stat
            icon={<TeamOutlined />}
            label="Người dùng"
            value={u.tong}
            sub={`${u.bi_khoa} đã khoá · ${u.khach} khách`}
            to={ROUTES.ADMIN_USERS}
          />
        </div>
        <div>
          <Stat icon={<ClusterOutlined />} label="Đơn vị" value={data.don_vi} to={ROUTES.ADMIN_UNITS} />
        </div>
        <div>
          <Stat icon={<ApartmentOutlined />} label="Phòng họp" value={data.phong_hop} to={ROUTES.ADMIN_ROOMS} />
        </div>
        <div>
          <Stat icon={<CalendarOutlined />} label="Cuộc họp" value={data.cuoc_hop.tong} sub={`${data.cuoc_hop.thang_nay} trong tháng này`} />
        </div>
        <div>
          <Stat
            icon={<CheckSquareOutlined />}
            label="Việc chưa xong"
            value={data.cong_viec.chua_xong}
            sub={
              data.cong_viec.qua_han ? (
                <span style={{ color: "#DC2626" }}>{data.cong_viec.qua_han} quá hạn</span>
              ) : (
                `trên ${data.cong_viec.tong} việc`
              )
            }
          />
        </div>
      </div>

      <Row gutter={[12, 12]} style={{ marginTop: 12 }}>
        <Col xs={24} lg={10}>
          <Card size="small" title="Dịch vụ đi kèm" style={{ height: "100%" }}>
            <List
              size="small"
              dataSource={data.dich_vu}
              renderItem={(s) => (
                <List.Item style={{ paddingInline: 0 }}>
                  <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                    {s.ok ? (
                      <CheckCircleFilled style={{ color: "#16A34A", marginTop: 4 }} />
                    ) : (
                      <ExclamationCircleFilled style={{ color: "#D97706", marginTop: 4 }} />
                    )}
                    <div>
                      <div style={{ fontWeight: 500 }}>{s.ten}</div>
                      <Text type="secondary" style={{ fontSize: 12.5, wordBreak: "break-all" }}>
                        {s.mo_ta}
                      </Text>
                    </div>
                  </div>
                </List.Item>
              )}
            />
            <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", gap: 6 }}>
              {Object.entries(data.cuoc_hop.theo_trang_thai).map(([status, n]) => (
                <Tag key={status} color={MEETING_STATUS_COLOR[status as TrangThaiCuocHop]}>
                  {MEETING_STATUS_LABEL[status as TrangThaiCuocHop] ?? status}: {n}
                </Tag>
              ))}
              <Tag>{u.co_app} người đã cài app</Tag>
            </div>
          </Card>
        </Col>
        <Col xs={24} lg={14}>
          <Card
            size="small"
            title={`Thao tác gần đây · ${data.thao_tac_hom_nay} hôm nay`}
            extra={<Link to={ROUTES.ADMIN_LOGS}>Xem tất cả</Link>}
            style={{ height: "100%" }}
          >
            <List
              size="small"
              dataSource={data.gan_day}
              locale={{ emptyText: "Chưa có thao tác nào" }}
              renderItem={(r) => (
                <List.Item style={{ paddingInline: 0 }}>
                  <div style={{ minWidth: 0 }}>
                    <div>
                      <Text strong>{r.ten_nguoi ?? "Hệ thống"}</Text> {r.mo_ta}
                    </div>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {dayjs(r.created_at).format("HH:mm DD/MM")}
                      {r.meeting_id && (
                        <>
                          {" · "}
                          <Link to={ROUTES.MEETING_DETAIL(r.meeting_id)}>Cuộc họp #{r.meeting_id}</Link>
                        </>
                      )}
                    </Text>
                  </div>
                </List.Item>
              )}
            />
          </Card>
        </Col>
      </Row>
    </div>
  );
}
