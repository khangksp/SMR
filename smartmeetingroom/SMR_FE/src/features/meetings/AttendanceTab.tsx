import { useState } from "react";
import { FileExcelOutlined, GlobalOutlined, LockOutlined, UnlockOutlined } from "@ant-design/icons";
import { Alert, App, Button, Card, Col, Popconfirm, Row, Segmented, Select, Space, Statistic, Table, Tag, Typography } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";

import { ApiClientError } from "@/api/client";
import {
  ATTENDANCE_STATUS_COLOR,
  ATTENDANCE_STATUS_LABEL,
  HINH_THUC_COLOR,
  HINH_THUC_LABEL,
  VAI_TRO_LABEL,
} from "@/constants/enumLabels";
import { invalidateAttendanceViews } from "@/hooks/useMeetingParticipants";
import { useAbsentees } from "@/hooks/useAbsentees";
import { useAttendanceStats } from "@/hooks/useAttendanceStats";
import { useAuth } from "@/hooks/useAuth";
import { useMeetingRoom } from "@/hooks/useMeetingRoom";
import { useMyMeetingRoles } from "@/hooks/useMyMeetingRoles";
import { useSocketEvent } from "@/hooks/useSocketEvent";
import { attendanceService } from "@/services/attendanceService";
import { meetingParticipantService } from "@/services/meetingParticipantService";
import {
  HinhThucThamDu,
  TrangThaiDiemDanh,
  VaiTro,
  type AttendanceStats,
  type MeetingParticipant,
} from "@/types";

import { MyPassButton } from "./MyPassButton";

const { Text } = Typography;

interface AttendanceTabProps {
  meetingId: number;
}

export function AttendanceTab({ meetingId }: AttendanceTabProps) {
  useMeetingRoom(meetingId);
  const { data: stats, isLoading } = useAttendanceStats(meetingId);
  const { hasRole } = useMyMeetingRoles(meetingId);
  // Chủ trì/Thư ký/người giữ quyền tạm thời Hỗ trợ điều hành đều điểm danh hộ được
  // (xem services/attendance.py).
  const canMarkOthers = hasRole(VaiTro.CHU_TRI, VaiTro.THU_KY, VaiTro.HO_TRO_DIEU_HANH);
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const me = stats?.participants.find((p) => p.user_id === user?.id);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  // "Vắng mặt" = từ chối lời mời HOẶC bị đánh dấu vắng lúc điểm danh — lấy thẳng từ BE để web và
  // app hiểu giống nhau (xem hooks/useAbsentees.ts).
  const [view, setView] = useState<"all" | "absent">("all");
  // Nạp sẵn cả khi đang xem "Tất cả" để hiện được số lượng ngay trên nút.
  const { data: absentees, isLoading: absenteesLoading } = useAbsentees(meetingId);

  useSocketEvent<AttendanceStats>("attendance_updated", (data) => {
    queryClient.setQueryData(["attendance", meetingId], data);
  });

  const checkInMutation = useMutation({
    mutationFn: ({ status, hinhThuc }: { status: TrangThaiDiemDanh; hinhThuc?: HinhThucThamDu }) =>
      attendanceService.checkIn(meetingId, status, hinhThuc),
    onSuccess: (_, { status, hinhThuc }) => {
      messageApi.success(
        status === TrangThaiDiemDanh.CO_MAT && hinhThuc === HinhThucThamDu.TRUC_TUYEN
          ? "Đã điểm danh trực tuyến."
          : "Đã điểm danh.",
      );
      invalidateAttendanceViews(queryClient, meetingId);
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Điểm danh thất bại.");
    },
  });

  const setForParticipantMutation = useMutation({
    mutationFn: ({ participantId, status }: { participantId: number; status: TrangThaiDiemDanh }) =>
      attendanceService.setForParticipant(meetingId, participantId, status),
    onSuccess: () => {
      messageApi.success("Đã cập nhật điểm danh.");
      invalidateAttendanceViews(queryClient, meetingId);
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Cập nhật điểm danh thất bại.");
    },
  });

  // Thư ký/Chủ trì sửa giúp hình thức tham dự (vd người dự gọi báo đang ở xa nhưng lỡ bấm tại phòng).
  const modeMutation = useMutation({
    mutationFn: ({ participantId, hinhThuc }: { participantId: number; hinhThuc: HinhThucThamDu }) =>
      meetingParticipantService.setAttendanceMode(meetingId, participantId, hinhThuc),
    onSuccess: () => {
      messageApi.success("Đã đổi hình thức tham dự.");
      invalidateAttendanceViews(queryClient, meetingId);
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Đổi hình thức thất bại.");
    },
  });

  // Khoá điểm danh: chỉ Chủ trì/Thư ký. Khoá rồi thì không ai tự điểm danh được (kể cả mình), nhưng
  // vẫn sửa hộ được trong danh sách bên dưới để chốt sĩ số.
  const canLock = hasRole(VaiTro.CHU_TRI, VaiTro.THU_KY);
  const locked = !!stats?.khoa_diem_danh;
  const lockMutation = useMutation({
    mutationFn: (value: boolean) => attendanceService.setLock(meetingId, value),
    onSuccess: (_, value) => {
      messageApi.success(value ? "Đã khoá điểm danh." : "Đã mở lại điểm danh.");
      invalidateAttendanceViews(queryClient, meetingId);
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Không đổi được trạng thái khoá điểm danh.");
    },
  });
  const [exporting, setExporting] = useState(false);
  const exportExcel = async () => {
    setExporting(true);
    try {
      await attendanceService.exportExcel(meetingId);
    } catch (err) {
      messageApi.error(err instanceof ApiClientError ? err.message : "Không xuất được danh sách điểm danh.");
    } finally {
      setExporting(false);
    }
  };

  const bulkMutation = useMutation({
    mutationFn: (status: TrangThaiDiemDanh) =>
      attendanceService.bulkSetAttendance(meetingId, selectedIds, status),
    onSuccess: (_, status) => {
      messageApi.success(
        `Đã điểm danh ${status === TrangThaiDiemDanh.CO_MAT ? "có mặt" : "vắng mặt"} cho ${selectedIds.length} người.`,
      );
      setSelectedIds([]);
      invalidateAttendanceViews(queryClient, meetingId);
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Điểm danh hàng loạt thất bại.");
    },
  });

  const columns = [
    {
      title: "Họ tên",
      key: "name",
      render: (_: unknown, p: MeetingParticipant) => p.user?.ho_va_ten ?? `User #${p.user_id}`,
    },
    {
      title: "Vai trò",
      key: "role",
      render: (_: unknown, p: MeetingParticipant) =>
        p.roles.map((role) => VAI_TRO_LABEL[role]).join(", "),
    },
    {
      title: "Trạng thái điểm danh",
      key: "attendance_status",
      render: (_: unknown, p: MeetingParticipant) => (
        <Tag color={ATTENDANCE_STATUS_COLOR[p.attendance_status]}>
          {ATTENDANCE_STATUS_LABEL[p.attendance_status]}
        </Tag>
      ),
    },
    {
      title: "Giờ đến",
      key: "arrival",
      render: (_: unknown, p: MeetingParticipant) =>
        p.attendance_status === TrangThaiDiemDanh.CO_MAT && p.checked_in_at ? (
          <Space size={6}>
            <Text>{dayjs(p.checked_in_at).format("HH:mm")}</Text>
            {p.arrival_status === "TRE" && <Tag color="red">Trễ {p.arrival_minutes} phút</Tag>}
            {p.arrival_status === "SOM" && <Tag color="blue">Sớm {p.arrival_minutes} phút</Tag>}
            {p.arrival_status === "DUNG_GIO" && <Tag color="green">Đúng giờ</Tag>}
          </Space>
        ) : (
          <Text type="secondary">—</Text>
        ),
    },
    {
      title: "Hình thức",
      key: "hinh_thuc_tham_du",
      render: (_: unknown, p: MeetingParticipant) =>
        canMarkOthers ? (
          <Select
            size="small"
            style={{ width: 130 }}
            value={p.hinh_thuc_tham_du}
            loading={modeMutation.isPending && modeMutation.variables?.participantId === p.id}
            onChange={(v) => modeMutation.mutate({ participantId: p.id, hinhThuc: v })}
            options={[
              { value: HinhThucThamDu.TRUC_TIEP, label: HINH_THUC_LABEL[HinhThucThamDu.TRUC_TIEP] },
              { value: HinhThucThamDu.TRUC_TUYEN, label: HINH_THUC_LABEL[HinhThucThamDu.TRUC_TUYEN] },
            ]}
          />
        ) : (
          <Tag
            color={HINH_THUC_COLOR[p.hinh_thuc_tham_du]}
            icon={p.hinh_thuc_tham_du === HinhThucThamDu.TRUC_TUYEN ? <GlobalOutlined /> : undefined}
          >
            {HINH_THUC_LABEL[p.hinh_thuc_tham_du]}
          </Tag>
        ),
    },
    ...(view === "absent"
      ? [
          {
            title: "Lý do vắng",
            key: "ly_do_vang_mat",
            render: (_: unknown, p: MeetingParticipant) =>
              p.ly_do_vang_mat ? (
                <Text>{p.ly_do_vang_mat}</Text>
              ) : (
                <Text type="secondary">Không khai báo (bị đánh dấu vắng lúc điểm danh)</Text>
              ),
          },
        ]
      : []),
    ...(canMarkOthers
      ? [
          {
            title: "Điểm danh",
            key: "mark",
            render: (_: unknown, p: MeetingParticipant) => (
              <Space>
                <Button
                  size="small"
                  disabled={p.attendance_status === TrangThaiDiemDanh.CO_MAT}
                  loading={setForParticipantMutation.isPending}
                  onClick={() =>
                    setForParticipantMutation.mutate({
                      participantId: p.id,
                      status: TrangThaiDiemDanh.CO_MAT,
                    })
                  }
                >
                  Có mặt
                </Button>
                <Button
                  size="small"
                  danger
                  disabled={p.attendance_status === TrangThaiDiemDanh.VANG_MAT}
                  loading={setForParticipantMutation.isPending}
                  onClick={() =>
                    setForParticipantMutation.mutate({
                      participantId: p.id,
                      status: TrangThaiDiemDanh.VANG_MAT,
                    })
                  }
                >
                  Vắng mặt
                </Button>
              </Space>
            ),
          },
        ]
      : []),
  ];

  return (
    <div>
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col xs={12} sm={6}>
          <Card style={{ height: "100%" }}>
            <Statistic title="Tổng số" value={stats?.total ?? 0} loading={isLoading} />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card style={{ height: "100%" }}>
            <Statistic
              title="Có mặt"
              value={stats?.by_status.CO_MAT ?? 0}
              loading={isLoading}
              valueStyle={{ color: "#3f8600" }}
            />
            {/* Tách người tại phòng / người dự từ xa — Chủ trì biết ngay cần chờ ai trên kết nối. */}
            {!!stats?.by_status.CO_MAT && (
              <Text type="secondary" style={{ fontSize: 12 }}>
                {stats.present_by_mode?.TRUC_TIEP ?? 0} tại phòng · {stats.present_by_mode?.TRUC_TUYEN ?? 0} trực tuyến
              </Text>
            )}
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card style={{ height: "100%" }}>
            <Statistic
              title="Vắng mặt"
              value={stats?.by_status.VANG_MAT ?? 0}
              loading={isLoading}
              valueStyle={{ color: "#cf1322" }}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card style={{ height: "100%" }}>
            <Statistic title="Chưa điểm danh" value={stats?.by_status.CHUA_DIEM_DANH ?? 0} loading={isLoading} />
          </Card>
        </Col>
      </Row>

      <Card
        title="Điểm danh của bạn"
        style={{ marginBottom: 16 }}
        extra={
          me && (
            <Space size={6}>
              <Text type="secondary">Hình thức:</Text>
              <Tag
                color={HINH_THUC_COLOR[me.hinh_thuc_tham_du]}
                icon={me.hinh_thuc_tham_du === HinhThucThamDu.TRUC_TUYEN ? <GlobalOutlined /> : undefined}
                style={{ marginInlineEnd: 0 }}
              >
                {HINH_THUC_LABEL[me.hinh_thuc_tham_du]}
              </Tag>
            </Space>
          )
        }
      >
        {locked && (
          <Alert
            type="warning"
            showIcon
            icon={<LockOutlined />}
            style={{ marginBottom: 12 }}
            message="Điểm danh đã khoá"
            description={
              canMarkOthers
                ? "Không ai tự điểm danh được nữa. Cần sửa thì điểm danh hộ trong danh sách bên dưới, hoặc mở khoá."
                : "Không tự điểm danh được nữa. Nếu bạn đến muộn, nhờ Thư ký hoặc Chủ trì điểm danh hộ."
            }
          />
        )}
        <Space wrap>
          {/* Thành viên dự tại phòng chỉ được tính khi đưa thẻ cho Thư ký quét. Người điều hành giữ nút này
              để tự xác nhận, phòng khi điện thoại trục trặc. */}
          {canMarkOthers && (
            <Button
              type="primary"
              disabled={locked}
              loading={checkInMutation.isPending && checkInMutation.variables?.hinhThuc === HinhThucThamDu.TRUC_TIEP}
              onClick={() =>
                checkInMutation.mutate({ status: TrangThaiDiemDanh.CO_MAT, hinhThuc: HinhThucThamDu.TRUC_TIEP })
              }
            >
              Có mặt tại phòng
            </Button>
          )}
          {/* Người đi công tác / ở cơ sở khác: điểm danh ngay trên web, không cần quét QR trong phòng.
              Nghe, nói, xem chia sẻ màn hình ở tab "Trong cuộc họp". */}
          <Button
            icon={<GlobalOutlined />}
            disabled={locked}
            loading={checkInMutation.isPending && checkInMutation.variables?.hinhThuc === HinhThucThamDu.TRUC_TUYEN}
            onClick={() =>
              checkInMutation.mutate({ status: TrangThaiDiemDanh.CO_MAT, hinhThuc: HinhThucThamDu.TRUC_TUYEN })
            }
          >
            Điểm danh trực tuyến
          </Button>
          <Button danger disabled={locked} onClick={() => checkInMutation.mutate({ status: TrangThaiDiemDanh.VANG_MAT })}>
            Vắng mặt
          </Button>
          {/* Thẻ QR trong thư mời — đưa Thư ký quét ở cửa; vẫn dùng được khi điểm danh đã khoá */}
          <MyPassButton meetingId={meetingId} />
        </Space>
      </Card>

      <Card
        title={
          <Space size={12}>
            <span>Danh sách điểm danh</span>
            <Segmented
              size="small"
              value={view}
              onChange={(v) => {
                setView(v as "all" | "absent");
                setSelectedIds([]);
              }}
              options={[
                { label: "Tất cả", value: "all" },
                { label: `Vắng mặt${absentees ? ` (${absentees.length})` : ""}`, value: "absent" },
              ]}
            />
          </Space>
        }
        extra={
          canMarkOthers &&
          (selectedIds.length === 0 ? (
            <Space>
              <Button size="small" icon={<FileExcelOutlined />} loading={exporting} onClick={exportExcel}>
                Xuất Excel
              </Button>
              {canLock &&
                (locked ? (
                  <Button
                    size="small"
                    icon={<UnlockOutlined />}
                    loading={lockMutation.isPending}
                    onClick={() => lockMutation.mutate(false)}
                  >
                    Mở khoá điểm danh
                  </Button>
                ) : (
                  <Popconfirm
                    title="Khoá điểm danh?"
                    description="Sau khi khoá, không ai tự điểm danh được nữa (Thư ký vẫn điểm danh hộ được)."
                    okText="Khoá"
                    cancelText="Huỷ"
                    onConfirm={() => lockMutation.mutate(true)}
                  >
                    <Button size="small" icon={<LockOutlined />} loading={lockMutation.isPending}>
                      Khoá điểm danh
                    </Button>
                  </Popconfirm>
                ))}
            </Space>
          ) : (
            <Space>
              <Text>{selectedIds.length} người đã chọn</Text>
              <Button
                size="small"
                loading={bulkMutation.isPending}
                onClick={() => bulkMutation.mutate(TrangThaiDiemDanh.CO_MAT)}
              >
                Có mặt hàng loạt
              </Button>
              <Button
                size="small"
                danger
                loading={bulkMutation.isPending}
                onClick={() => bulkMutation.mutate(TrangThaiDiemDanh.VANG_MAT)}
              >
                Vắng mặt hàng loạt
              </Button>
            </Space>
          ))
        }
      >
        <Table
          rowKey="id"
          columns={columns}
          dataSource={view === "absent" ? (absentees ?? []) : (stats?.participants ?? [])}
          loading={view === "absent" ? absenteesLoading : isLoading}
          pagination={false}
          locale={{
            emptyText: view === "absent" ? "Không có ai vắng mặt." : "Chưa có dữ liệu.",
          }}
          scroll={{ x: "max-content" }}
          rowSelection={
            canMarkOthers
              ? {
                  selectedRowKeys: selectedIds,
                  onChange: (keys) => setSelectedIds(keys as number[]),
                }
              : undefined
          }
        />
      </Card>

    </div>
  );
}
