import { CalendarOutlined, ClockCircleOutlined, EnvironmentOutlined, FileDoneOutlined } from "@ant-design/icons";
import { Alert, Button, Card, Col, Empty, List, Row, Skeleton, Space, Statistic, Tag, Typography } from "antd";
import dayjs from "dayjs";
import { useNavigate } from "react-router-dom";

import { MEETING_STATUS_COLOR, MEETING_STATUS_LABEL } from "@/constants/meetingStatus";
import { ROUTES } from "@/constants/routes";
import { useMeetings } from "@/hooks/useMeetings";
import { TrangThaiCuocHop, type Meeting } from "@/types";

const { Title, Text } = Typography;

export function DashboardPage() {
  const { data: meetings, isLoading, isError } = useMeetings();
  const navigate = useNavigate();
  // Cuộc họp đang diễn ra thì vào thẳng màn "Trong cuộc họp" (trước đây mở tab Tổng quan của cuộc họp, người
  // dùng tưởng bấm không ăn); chưa diễn ra thì mở Tổng quan như cũ.
  const openMeeting = (m: Meeting) =>
    navigate(
      m.trang_thai === TrangThaiCuocHop.DANG_DIEN_RA
        ? ROUTES.MEETING_DETAIL(m.id, "in-meeting")
        : ROUTES.MEETING_DETAIL(m.id),
    );

  const upcoming = (meetings ?? []).filter(
    (m) => m.trang_thai !== TrangThaiCuocHop.DA_HUY && m.trang_thai !== TrangThaiCuocHop.DA_KET_THUC,
  );
  const finished = (meetings ?? []).filter((m) => m.trang_thai === TrangThaiCuocHop.DA_KET_THUC);

  // Cuộc họp nổi bật để bấm vào ngay — giống "Lịch cá nhân" của HDSD (nút "Truy cập" nổi bật thay
  // vì phải bấm vào dòng chữ nhỏ trong danh sách). Ưu tiên cuộc đang diễn ra; không có thì lấy cuộc
  // đã lên lịch gần nhất. Bỏ qua DANG_CHUAN_BI_TAI_LIEU vì chưa thật sự "vào họp" được.
  const joinable = (meetings ?? []).filter(
    (m) =>
      m.trang_thai === TrangThaiCuocHop.DA_LEN_LICH || m.trang_thai === TrangThaiCuocHop.DANG_DIEN_RA,
  );
  const ongoingMeeting = joinable.find((m) => m.trang_thai === TrangThaiCuocHop.DANG_DIEN_RA);
  const featuredMeeting =
    ongoingMeeting ??
    [...joinable].sort(
      (a, b) => dayjs(a.thoi_gian_bat_dau).valueOf() - dayjs(b.thoi_gian_bat_dau).valueOf(),
    )[0];

  return (
    <div>
      <Title level={4}>Tổng quan</Title>

      {isError && (
        <Alert
          type="error"
          message="Không tải được dữ liệu cuộc họp."
          showIcon
          style={{ marginBottom: 16 }}
        />
      )}

      {!isLoading && featuredMeeting && (
        <Card
          style={{
            marginBottom: 16,
            borderLeft: `4px solid ${ongoingMeeting ? "#cf1322" : "#1677ff"}`,
          }}
        >
          <Space style={{ width: "100%", justifyContent: "space-between" }} wrap align="center">
            <Space orientation="vertical" size={4}>
              <Space>
                <Tag color={ongoingMeeting ? "red" : "blue"}>
                  {ongoingMeeting ? "ĐANG DIỄN RA" : "SẮP DIỄN RA"}
                </Tag>
                <Text strong style={{ fontSize: 16 }}>
                  {featuredMeeting.tieu_de}
                </Text>
              </Space>
              <Space size={16} wrap>
                <Text type="secondary">
                  <ClockCircleOutlined /> {dayjs(featuredMeeting.thoi_gian_bat_dau).format("HH:mm DD/MM/YYYY")}
                </Text>
                {featuredMeeting.dia_diem && (
                  <Text type="secondary">
                    <EnvironmentOutlined /> {featuredMeeting.dia_diem}
                  </Text>
                )}
              </Space>
            </Space>
            <Button
              type="primary"
              size="large"
              onClick={() => openMeeting(featuredMeeting)}
            >
              {ongoingMeeting ? "Vào phòng họp" : "Xem cuộc họp"}
            </Button>
          </Space>
        </Card>
      )}

      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col xs={24} sm={8}>
          <Card>
            <Statistic
              title="Tổng số cuộc họp"
              value={meetings?.length ?? 0}
              prefix={<CalendarOutlined />}
              loading={isLoading}
            />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card>
            <Statistic
              title="Sắp diễn ra / đang chuẩn bị"
              value={upcoming.length}
              prefix={<ClockCircleOutlined />}
              loading={isLoading}
            />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card>
            <Statistic
              title="Đã kết thúc"
              value={finished.length}
              prefix={<FileDoneOutlined />}
              loading={isLoading}
            />
          </Card>
        </Col>
      </Row>

      <Card title="Cuộc họp gần đây">
        {isLoading ? (
          <Skeleton active />
        ) : !meetings || meetings.length === 0 ? (
          <Empty description="Chưa có cuộc họp nào." />
        ) : (
          <List
            dataSource={meetings.slice(0, 8)}
            renderItem={(meeting) => (
              <List.Item
                style={{ cursor: "pointer" }}
                onClick={() => openMeeting(meeting)}
                actions={[
                  <Tag key="status" color={MEETING_STATUS_COLOR[meeting.trang_thai]}>
                    {MEETING_STATUS_LABEL[meeting.trang_thai]}
                  </Tag>,
                ]}
              >
                <List.Item.Meta
                  title={meeting.tieu_de}
                  description={dayjs(meeting.thoi_gian_bat_dau).format("DD/MM/YYYY HH:mm")}
                />
              </List.Item>
            )}
          />
        )}
      </Card>
    </div>
  );
}
