import { useMemo, useState } from "react";
import { PlusOutlined, ReloadOutlined } from "@ant-design/icons";
import { App, Alert, Button, Card, Input, Segmented, Select, Table, Tag, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useNavigate } from "react-router-dom";

import { ApiClientError } from "@/api/client";
import { WeeklyMeetingCalendar } from "@/features/meetings/WeeklyMeetingCalendar";
import { MEETING_STATUS_COLOR, MEETING_STATUS_LABEL } from "@/constants/meetingStatus";
import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/hooks/useAuth";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useMeetings } from "@/hooks/useMeetings";
import { meetingService } from "@/services/meetingService";
import { TrangThaiCuocHop, type Meeting, type TrangThaiCuocHop as TrangThaiCuocHopType } from "@/types";

const { Title } = Typography;

export function MeetingListPage() {
  const { data: meetings, isLoading, isFetching, isError, refetch } = useMeetings();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { message: messageApi, modal } = App.useApp();
  const queryClient = useQueryClient();

  const [keyword, setKeyword] = useState("");
  const [statusFilter, setStatusFilter] = useState<TrangThaiCuocHopType | undefined>();
  const [view, setView] = useState<"list" | "calendar">("list");
  // Điện thoại: bảng chỉ còn cột Tiêu đề (giờ, địa điểm, trạng thái gộp dưới tên) — khỏi phải kéo ngang trong bảng
  const mobile = useIsMobile();

  const cancelMutation = useMutation({
    mutationFn: (id: number) => meetingService.cancel(id),
    onSuccess: () => {
      messageApi.success("Đã huỷ cuộc họp.");
      queryClient.invalidateQueries({ queryKey: ["meetings"] });
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Huỷ cuộc họp thất bại.");
    },
  });

  const handleCancel = (meeting: Meeting) => {
    modal.confirm({
      title: "Huỷ cuộc họp?",
      content: `Bạn có chắc chắn muốn huỷ cuộc họp "${meeting.tieu_de}"?`,
      okText: "Huỷ cuộc họp",
      okButtonProps: { danger: true },
      cancelText: "Đóng",
      onOk: () => cancelMutation.mutateAsync(meeting.id),
    });
  };

  // Huỷ được: Chủ trì / Thư ký của cuộc họp, hoặc quản trị phòng (đúng quyền BE cancel_meeting). Người khác
  // không thấy nút — trước đây ai cũng thấy "Huỷ", bấm vào mới báo không có quyền.
  const canCancel = (m: Meeting) =>
    m.trang_thai !== TrangThaiCuocHop.DA_HUY &&
    m.trang_thai !== TrangThaiCuocHop.DA_KET_THUC &&
    (!!user?.can_manage_rooms || (m.toi?.vai_tro ?? []).some((r) => r === "CHU_TRI" || r === "THU_KY"));

  const filtered = useMemo(() => {
    return (meetings ?? []).filter((m) => {
      const matchKeyword = !keyword || m.tieu_de.toLowerCase().includes(keyword.toLowerCase());
      const matchStatus = !statusFilter || m.trang_thai === statusFilter;
      return matchKeyword && matchStatus;
    });
  }, [meetings, keyword, statusFilter]);

  const columns: ColumnsType<Meeting> = [
    {
      title: "Tiêu đề",
      dataIndex: "tieu_de",
      key: "tieu_de",
      render: (value: string, record) =>
        mobile ? (
          <div style={{ display: "grid", gap: 4 }}>
            <span style={{ fontWeight: 500 }}>{value}</span>
            <span style={{ fontSize: 12, color: "#6b7280" }}>
              {dayjs(record.thoi_gian_bat_dau).format("DD/MM/YYYY HH:mm")}
              {record.dia_diem ? ` · ${record.dia_diem}` : ""}
            </span>
            <span>
              <Tag color={MEETING_STATUS_COLOR[record.trang_thai]} style={{ marginInlineEnd: 0 }}>
                {MEETING_STATUS_LABEL[record.trang_thai]}
              </Tag>
            </span>
          </div>
        ) : (
          value
        ),
    },
    {
      title: "Thời gian bắt đầu",
      responsive: ["md"],
      dataIndex: "thoi_gian_bat_dau",
      key: "thoi_gian_bat_dau",
      render: (value: string) => dayjs(value).format("DD/MM/YYYY HH:mm"),
      sorter: (a, b) => dayjs(a.thoi_gian_bat_dau).valueOf() - dayjs(b.thoi_gian_bat_dau).valueOf(),
    },
    {
      title: "Địa điểm",
      responsive: ["md"],
      dataIndex: "dia_diem",
      key: "dia_diem",
      render: (value: string | null) => value || "—",
    },
    {
      title: "Loại",
      responsive: ["md"],
      dataIndex: "loai_cuoc_hop",
      key: "loai_cuoc_hop",
      render: (value: string) => (value === "CO_BIEU_QUYET" ? "Có biểu quyết" : "Không biểu quyết"),
    },
    {
      title: "Trạng thái",
      responsive: ["md"],
      dataIndex: "trang_thai",
      key: "trang_thai",
      render: (value: TrangThaiCuocHopType) => (
        <Tag color={MEETING_STATUS_COLOR[value]}>{MEETING_STATUS_LABEL[value]}</Tag>
      ),
    },
    {
      title: "Hành động",
      key: "actions",
      render: (_, record) =>
        canCancel(record) && (
          <Button
            type="link"
            danger
            onClick={(e) => {
              e.stopPropagation();
              handleCancel(record);
            }}
          >
            Huỷ
          </Button>
        ),
    },
  ];

  // Không huỷ được cuộc họp nào trong danh sách thì bỏ hẳn cột "Hành động"
  const shownColumns = filtered.some(canCancel) ? columns : columns.filter((c) => c.key !== "actions");

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap", // điện thoại: nhóm nút xuống dòng dưới tiêu đề thay vì tràn ngang
          gap: "8px 12px",
          marginBottom: 16,
        }}
      >
        <Title level={4} style={{ margin: 0 }}>
          Cuộc họp
        </Title>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Button icon={<ReloadOutlined />} loading={isFetching} onClick={() => refetch()}>
            Tải lại
          </Button>
          <Segmented
            data-tour="meetings-view"
            value={view}
            onChange={(value) => setView(value as "list" | "calendar")}
            options={[
              { label: "Danh sách", value: "list" },
              { label: "Lịch tuần", value: "calendar" },
            ]}
          />
          {!user?.is_guest && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate(ROUTES.MEETING_CREATE)}>
              Tạo cuộc họp
            </Button>
          )}
        </div>
      </div>

      {isError && (
        <Alert
          type="error"
          message="Không tải được danh sách cuộc họp."
          showIcon
          style={{ marginBottom: 16 }}
        />
      )}

      {view === "calendar" ? (
        <Card>
          <WeeklyMeetingCalendar
            meetings={meetings ?? []}
            onSelect={(meetingId) => navigate(ROUTES.MEETING_DETAIL(meetingId))}
          />
        </Card>
      ) : (
        <Card data-tour="meetings-list">
          <div data-tour="meetings-filter" style={{ display: "flex", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
            <Input.Search
              placeholder="Tìm theo tiêu đề..."
              allowClear
              style={{ maxWidth: 320 }}
              onSearch={setKeyword}
              onChange={(e) => e.target.value === "" && setKeyword("")}
            />
            <Select<TrangThaiCuocHopType | undefined>
              allowClear
              placeholder="Lọc theo trạng thái"
              style={{ minWidth: 200 }}
              value={statusFilter}
              onChange={setStatusFilter}
              options={Object.entries(MEETING_STATUS_LABEL).map(([value, label]) => ({
                value,
                label,
              }))}
            />
          </div>

          <Table<Meeting>
            rowKey="id"
            columns={shownColumns}
            dataSource={filtered}
            loading={isLoading}
            pagination={{ pageSize: 10, showSizeChanger: false }}
            locale={{ emptyText: "Chưa có cuộc họp nào." }}
            scroll={mobile ? undefined : { x: "max-content" }} // điện thoại: tên dài thì xuống dòng
            onRow={(record) => ({
              onClick: () => navigate(ROUTES.MEETING_DETAIL(record.id)),
              style: { cursor: "pointer" },
            })}
          />
        </Card>
      )}
    </div>
  );
}
