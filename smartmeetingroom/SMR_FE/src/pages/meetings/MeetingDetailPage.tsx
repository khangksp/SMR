import { useEffect, useState } from "react";
import {
  ArrowLeftOutlined,
  ClockCircleOutlined,
  CopyOutlined,
  DownOutlined,
  EditOutlined,
  EnvironmentOutlined,
  FileTextOutlined,
  MailOutlined,
  PlayCircleOutlined,
  StopOutlined,
} from "@ant-design/icons";
import {
  App,
  Alert,
  Badge,
  Button,
  Col,
  Descriptions,
  Dropdown,
  Row,
  Skeleton,
  Space,
  Tabs,
  Tag,
  Typography,
} from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { ApiClientError } from "@/api/client";
import { MEETING_STATUS_COLOR, MEETING_STATUS_LABEL } from "@/constants/meetingStatus";
import { ROUTES } from "@/constants/routes";
import { AuditLogTable } from "@/features/admin/AuditLogTable";
import { AgendaItemsCard } from "@/features/meetings/AgendaItemsCard";
import { AiMeetingTab } from "@/features/meetings/AiMeetingTab";
import { prefetchRoom3D } from "@/features/room3d/lazyRoom3D";
import { useDocuments } from "@/hooks/useDocuments";
import { AttendanceTab } from "@/features/meetings/AttendanceTab";
import { DocumentsTab } from "@/features/meetings/DocumentsTab";
import { CloneMeetingModal } from "@/features/meetings/CloneMeetingModal";
import { EditMeetingModal } from "@/features/meetings/EditMeetingModal";
import { InMeetingTab } from "@/features/meetings/InMeetingTab";
import { MinutesTab } from "@/features/meetings/MinutesTab";
import { NotesTab } from "@/features/meetings/NotesTab";
import { OpinionsTab } from "@/features/meetings/OpinionsTab";
import { ParticipantsCard } from "@/features/meetings/ParticipantsCard";
import { RecordingTab } from "@/features/meetings/RecordingTab";
import { SeatingTab } from "@/features/meetings/SeatingTab";
import { SpeakingTurnRecorderBar } from "@/features/meetings/SpeakingTurnRecorderBar";
import { CAN_CAPTURE_SCREEN, useStageActions } from "@/features/meetings/stageActions";
import { TurnNotice } from "@/features/meetings/TurnNotice";
import { SupportRequestsCard } from "@/features/meetings/SupportRequestsCard";
import { TasksTab } from "@/features/meetings/TasksTab";
import { VotingTab } from "@/features/meetings/VotingTab";
import { useAuth } from "@/hooks/useAuth";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useMeeting } from "@/hooks/useMeeting";
import { useMeetingRoom } from "@/hooks/useMeetingRoom";
import { useMyMeetingRoles } from "@/hooks/useMyMeetingRoles";
import { useSocketEvent } from "@/hooks/useSocketEvent";
import { useSupportRequests } from "@/hooks/useSupportRequests";
import { adminService } from "@/services/adminService";
import { meetingService } from "@/services/meetingService";
import { LoaiCuocHop, TrangThaiCuocHop, TrangThaiYeuCauHoTro, VaiTro } from "@/types";

const { Title, Text } = Typography;

export function MeetingDetailPage() {
  const { id } = useParams();
  const meetingId = Number(id);
  const navigate = useNavigate();
  const { data: meeting, isLoading, isError } = useMeeting(meetingId);

  // Join room socket của cuộc họp ngay khi mở trang chi tiết (không chờ mở tab "Trong cuộc họp")
  // để mọi tab đều nhận được broadcast (yêu cầu hỗ trợ, điểm danh, biểu quyết...).
  useMeetingRoom(meetingId);

  // Tải sẵn phần 3D lúc trình duyệt rảnh — bấm sang Sơ đồ chỗ ngồi / Trong cuộc họp là có ngay.
  useEffect(() => {
    prefetchRoom3D();
  }, []);

  // ?tab=<key> để link thẳng tới 1 tab (vd toast "Yêu cầu hỗ trợ mới" → tab support).
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get("tab") ?? "overview";
  const setActiveTab = (key: string) => {
    setSearchParams(key === "overview" ? {} : { tab: key }, { replace: true });
  };

  // Đã mở thẻ Trong cuộc họp (thẻ giữ nguyên khi sang thẻ khác) thì popup "Tới lượt bạn" bấm thẳng được mic / chia sẻ
  const stage = useStageActions();

  const { hasRole, roles } = useMyMeetingRoles(meetingId);
  const { message: messageApi, modal } = App.useApp();
  const queryClient = useQueryClient();
  const [editOpen, setEditOpen] = useState(false);
  const canEdit =
    hasRole(VaiTro.THU_KY) &&
    meeting != null &&
    meeting.trang_thai !== TrangThaiCuocHop.DA_HUY &&
    meeting.trang_thai !== TrangThaiCuocHop.DA_KET_THUC;
  const canRunMeeting = hasRole(VaiTro.CHU_TRI, VaiTro.THU_KY);
  const canClone = hasRole(VaiTro.CHU_TRI, VaiTro.THU_KY);
  // Họp không có tài liệu (họp trao đổi, giao ban...) thì không có lúc "chốt xong tài liệu" để thư mời tự gửi —
  // cho Thư ký / Chủ trì gửi thư mời ngay.
  const { data: documents } = useDocuments(meetingId);
  const canSendInvitesWithoutDocs =
    hasRole(VaiTro.CHU_TRI, VaiTro.THU_KY) &&
    meeting?.trang_thai === TrangThaiCuocHop.DANG_CHUAN_BI_TAI_LIEU &&
    documents !== undefined &&
    documents.length === 0;
  const [cloneOpen, setCloneOpen] = useState(false);

  // Badge số yêu cầu hỗ trợ đang chờ trên tab "Hỗ trợ" — chỉ người có quyền xử lý mới thấy.
  const { data: supportRequests } = useSupportRequests(meetingId);
  const canManageSupport = hasRole(VaiTro.CHU_TRI, VaiTro.THU_KY, VaiTro.HO_TRO_DIEU_HANH);
  // Nhật ký xử lý phiên họp: người điều hành phiên + quản trị viên hệ thống
  const { user } = useAuth();
  // Điện thoại: thông tin cuộc họp gộp thành 1–2 dòng ngắn thay cho 4 dòng nhãn–giá trị (đỡ ~120px trước các tab)
  const mobile = useIsMobile();
  const canSeeLog = canManageSupport || !!user?.is_admin;
  const pendingSupportCount =
    supportRequests?.filter((r) => r.trang_thai === TrangThaiYeuCauHoTro.CHO_XU_LY).length ?? 0;
  useSocketEvent<{ meeting_id: number }>("support_request_updated", (data) => {
    if (data.meeting_id === meetingId) {
      queryClient.invalidateQueries({ queryKey: ["support-requests", meetingId] });
    }
  });

  const invalidateMeeting = () => {
    queryClient.invalidateQueries({ queryKey: ["meeting", meetingId] });
    queryClient.invalidateQueries({ queryKey: ["meetings"] });
  };

  const startMutation = useMutation({
    mutationFn: () => meetingService.start(meetingId),
    onSuccess: () => {
      messageApi.success("Đã bắt đầu cuộc họp.");
      invalidateMeeting();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Thao tác thất bại.");
    },
  });

  const endMutation = useMutation({
    mutationFn: () => meetingService.end(meetingId),
    onSuccess: () => {
      messageApi.success("Đã kết thúc cuộc họp.");
      invalidateMeeting();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Thao tác thất bại.");
    },
  });

  const sendInvitesMutation = useMutation({
    mutationFn: () => meetingService.sendInvitations(meetingId),
    onSuccess: () => {
      messageApi.success("Đã gửi thư mời. Cuộc họp chuyển sang Đã lên lịch.");
      invalidateMeeting();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Gửi thư mời thất bại.");
    },
  });

  const confirmSendInvites = () => {
    modal.confirm({
      title: "Gửi thư mời cho cuộc họp không có tài liệu?",
      content:
        "Cuộc họp này chưa có tài liệu nào. Gửi thư mời ngay thì mọi người được báo lịch họp và có thể bắt đầu " +
        "họp. Nếu cần tài liệu, hãy tải tài liệu lên trước — thư mời sẽ tự gửi khi tài liệu được chốt.",
      okText: "Gửi thư mời",
      cancelText: "Đóng",
      onOk: () => sendInvitesMutation.mutateAsync(),
    });
  };

  const confirmStart = () => {
    modal.confirm({
      title: "Bắt đầu cuộc họp?",
      content: "Các tab Điểm danh, Trong cuộc họp, Biểu quyết, Ghi âm sẽ hiện ra cho mọi người.",
      okText: "Bắt đầu",
      cancelText: "Đóng",
      onOk: () => startMutation.mutateAsync(),
    });
  };

  const confirmEnd = () => {
    modal.confirm({
      title: "Kết thúc cuộc họp?",
      content: "Tab \"Trong cuộc họp\" (mic/chia sẻ màn hình) sẽ ẩn đi sau khi kết thúc.",
      okText: "Kết thúc",
      okButtonProps: { danger: true },
      cancelText: "Đóng",
      onOk: () => endMutation.mutateAsync(),
    });
  };

  // Cuộc họp chưa diễn ra (DANG_CHUAN_BI_TAI_LIEU/DA_LEN_LICH) thì các tab chỉ có ý nghĩa
  // LÚC HỌP hoặc SAU KHI HỌP (điểm danh, trong cuộc họp, biểu quyết, ghi âm, biên bản) chưa có gì
  // để xem — ẩn đi cho gọn, áp dụng chung cho mọi vai trò chứ không riêng Thành viên. Hiện lại từ
  // lúc cuộc họp bắt đầu diễn ra, và (trừ "Trong cuộc họp" — chỉ có ý nghĩa lúc đang họp) vẫn giữ
  // hiện sau khi kết thúc để tra cứu lại (đúng tinh thần mục 6.1 "Tra cứu lịch sử" của spec).
  const isLive = meeting?.trang_thai === TrangThaiCuocHop.DANG_DIEN_RA;
  const isFinished = meeting?.trang_thai === TrangThaiCuocHop.DA_KET_THUC;
  const hasHappenedOrHappening = isLive || isFinished;
  // Tab "AI Meeting" (transcript cả phiên, nhiệm vụ BCTM, tạo biên bản AI) chỉ dành cho người điều hành.
  const canSeeAiTab = hasHappenedOrHappening && hasRole(VaiTro.CHU_TRI, VaiTro.THU_KY);

  if (isLoading) {
    return <Skeleton active />;
  }

  if (isError || !meeting) {
    return (
      <Alert
        type="error"
        showIcon
        message="Không tìm thấy cuộc họp"
        description="Cuộc họp không tồn tại hoặc bạn không có quyền truy cập."
        action={
          <Button size="small" onClick={() => navigate(ROUTES.MEETINGS)}>
            Về danh sách
          </Button>
        }
      />
    );
  }

  return (
    <div>
      <Button
        type="link"
        icon={<ArrowLeftOutlined />}
        onClick={() => navigate(ROUTES.MEETINGS)}
        style={{ paddingLeft: 0, marginBottom: 8 }}
      >
        Danh sách cuộc họp
      </Button>

      {/* Tên dài thì hàng nút rớt xuống dòng dưới: chừa khoảng để không dính vào tên */}
      <Row justify="space-between" align="top" style={{ marginBottom: 16, rowGap: 14, columnGap: 16 }}>
        <Col>
          <Space align="center" wrap>
            <Title level={4} style={{ margin: 0 }}>
              {meeting.tieu_de}
            </Title>
            <Tag color={MEETING_STATUS_COLOR[meeting.trang_thai]}>
              {MEETING_STATUS_LABEL[meeting.trang_thai]}
            </Tag>
          </Space>
        </Col>
        <Col>
          <Space wrap className="tour-meeting-actions">
            {canSendInvitesWithoutDocs && (
              <Button icon={<MailOutlined />} loading={sendInvitesMutation.isPending} onClick={confirmSendInvites}>
                Gửi thư mời (họp không có tài liệu)
              </Button>
            )}
            {canRunMeeting && meeting.trang_thai === TrangThaiCuocHop.DA_LEN_LICH && (
              <Button
                type="primary"
                icon={<PlayCircleOutlined />}
                loading={startMutation.isPending}
                onClick={confirmStart}
              >
                Bắt đầu họp
              </Button>
            )}
            {canRunMeeting && meeting.trang_thai === TrangThaiCuocHop.DANG_DIEN_RA && (
              <Button
                danger
                icon={<StopOutlined />}
                loading={endMutation.isPending}
                onClick={confirmEnd}
              >
                Kết thúc họp
              </Button>
            )}
            {canEdit && (
              <Button icon={<EditOutlined />} onClick={() => setEditOpen(true)}>
                Chỉnh sửa
              </Button>
            )}
            {/* Nhân bản được cả cuộc họp đã kết thúc — họp định kỳ hay nhân bản từ buổi trước */}
            {canClone && (
              <Button icon={<CopyOutlined />} onClick={() => setCloneOpen(true)}>
                Nhân bản
              </Button>
            )}
            {/* Giấy mời theo mẫu thư mời: người điều hành tải bản chung, người dự tải bản riêng của mình */}
            {(roles.length > 0 || user?.is_admin) && (
              <Dropdown
                trigger={["click"]}
                menu={{
                  items: [
                    { key: "docx", label: "Tải bản Word (.docx)" },
                    { key: "pdf", label: "Tải bản PDF" },
                  ],
                  onClick: ({ key }) =>
                    adminService
                      .downloadInvitation(meetingId, key as "docx" | "pdf")
                      .catch((err) =>
                        messageApi.error(err instanceof ApiClientError ? err.message : "Không tải được giấy mời."),
                      ),
                }}
              >
                <Button icon={<FileTextOutlined />}>
                  Giấy mời <DownOutlined />
                </Button>
              </Dropdown>
            )}
          </Space>
        </Col>
      </Row>

      {mobile ? (
        <div className="meeting-meta-compact">
          <span>
            <ClockCircleOutlined /> {dayjs(meeting.thoi_gian_bat_dau).format("DD/MM/YYYY HH:mm")}
            {meeting.thoi_gian_ket_thuc &&
              ` – ${dayjs(meeting.thoi_gian_ket_thuc).format(
                dayjs(meeting.thoi_gian_ket_thuc).isSame(meeting.thoi_gian_bat_dau, "day") ? "HH:mm" : "DD/MM/YYYY HH:mm",
              )}`}
          </span>
          <span>
            <EnvironmentOutlined /> {meeting.dia_diem || "Chưa xác định địa điểm"}
          </span>
          <span>{meeting.loai_cuoc_hop === LoaiCuocHop.CO_BIEU_QUYET ? "Có biểu quyết" : "Không biểu quyết"}</span>
        </div>
      ) : (
        <Descriptions column={{ xs: 1, sm: 2, md: 3 }} style={{ marginBottom: 16 }}>
          <Descriptions.Item label="Thời gian bắt đầu">
            {dayjs(meeting.thoi_gian_bat_dau).format("DD/MM/YYYY HH:mm")}
          </Descriptions.Item>
          <Descriptions.Item label="Thời gian kết thúc">
            {meeting.thoi_gian_ket_thuc
              ? dayjs(meeting.thoi_gian_ket_thuc).format("DD/MM/YYYY HH:mm")
              : "—"}
          </Descriptions.Item>
          <Descriptions.Item label="Địa điểm">
            {meeting.dia_diem ? (
              <>
                <EnvironmentOutlined /> {meeting.dia_diem}
              </>
            ) : (
              <Text type="secondary">Chưa xác định</Text>
            )}
          </Descriptions.Item>
          <Descriptions.Item label="Loại cuộc họp">
            {meeting.loai_cuoc_hop === LoaiCuocHop.CO_BIEU_QUYET ? "Có biểu quyết" : "Không biểu quyết"}
          </Descriptions.Item>
        </Descriptions>
      )}

      {/* Popup báo sắp tới lượt / tới lượt phát biểu, ở thẻ nào cũng thấy */}
      {isLive && (
        <TurnNotice
          meetingId={meetingId}
          onMic={stage?.openMic}
          onShare={CAN_CAPTURE_SCREEN ? stage?.startShare : undefined}
          onEnter={() => setActiveTab("in-meeting")}
        />
      )}

      {/* Lượt phát biểu của mình được duyệt → tự ghi âm, ở tab nào cũng vậy */}
      <SpeakingTurnRecorderBar meetingId={meetingId} enabled={isLive} />

      {/* Nút trong thư mở sớm: chờ ở Tổng quan, họp bắt đầu là trang tự vào phòng họp. */}
      {activeTab === "in-meeting" && meeting.trang_thai === TrangThaiCuocHop.DA_LEN_LICH && (
        <Alert
          style={{ marginBottom: 12 }}
          type="info"
          showIcon
          message="Cuộc họp chưa bắt đầu. Cứ mở trang này, khi họp bắt đầu sẽ tự vào phòng họp."
        />
      )}

      <Tabs
        // Tab chưa mở được (link không có quyền, họp chưa bắt đầu) → về Tổng quan thay vì một tab trống.
        activeKey={
          (activeTab === "ai" && !canSeeAiTab) ||
          (activeTab === "in-meeting" && !isLive) ||
          (activeTab === "attendance" && !hasHappenedOrHappening) ||
          (activeTab === "log" && !canSeeLog)
            ? "overview"
            : activeTab
        }
        onChange={setActiveTab}
        items={[
          {
            key: "overview",
            label: "Tổng quan",
            children: (
              <Row gutter={[16, 16]}>
                <Col xs={24} lg={12}>
                  <AgendaItemsCard meetingId={meetingId} />
                </Col>
                <Col xs={24} lg={12}>
                  <ParticipantsCard meetingId={meetingId} />
                </Col>
              </Row>
            ),
          },
          {
            key: "documents",
            label: "Tài liệu",
            children: <DocumentsTab meetingId={meetingId} />,
          },
          hasHappenedOrHappening && {
            key: "attendance",
            label: "Điểm danh",
            children: <AttendanceTab meetingId={meetingId} />,
          },
          {
            key: "seating",
            label: "Sơ đồ chỗ ngồi",
            children: <SeatingTab meetingId={meetingId} />,
          },
          isLive && {
            key: "in-meeting",
            label: "Trong cuộc họp",
            children: <InMeetingTab meetingId={meetingId} />,
          },
          meeting.loai_cuoc_hop === LoaiCuocHop.CO_BIEU_QUYET &&
            hasHappenedOrHappening && {
              key: "voting",
              label: "Biểu quyết",
              children: <VotingTab meetingId={meetingId} />,
            },
          hasHappenedOrHappening && {
            key: "recordings",
            label: "Ghi âm",
            children: <RecordingTab meetingId={meetingId} />,
          },
          {
            key: "support",
            label: (
              <Badge count={canManageSupport ? pendingSupportCount : 0} size="small" offset={[8, -2]}>
                Hỗ trợ
              </Badge>
            ),
            children: <SupportRequestsCard meetingId={meetingId} />,
          },
          {
            key: "notes",
            label: "Ghi chú",
            children: <NotesTab meetingId={meetingId} />,
          },
          {
            key: "opinions",
            label: "Ý kiến",
            children: <OpinionsTab meetingId={meetingId} />,
          },
          hasHappenedOrHappening && {
            key: "minutes",
            label: "Biên bản",
            children: <MinutesTab meetingId={meetingId} />,
          },
          hasHappenedOrHappening && {
            key: "tasks",
            label: "Công việc",
            children: <TasksTab meetingId={meetingId} />,
          },
          canSeeAiTab && {
            key: "ai",
            label: "AI Meeting",
            children: <AiMeetingTab meetingId={meetingId} />,
          },
          canSeeLog && {
            key: "log",
            label: "Nhật ký",
            children: (
              <AuditLogTable
                queryKey={["audit", "meeting", meetingId]}
                fetcher={(p) => adminService.meetingAuditLogs(meetingId, p)}
              />
            ),
          },
        ].filter((item): item is Exclude<typeof item, false> => !!item)}
      />

      <EditMeetingModal open={editOpen} meeting={meeting} onClose={() => setEditOpen(false)} />
      <CloneMeetingModal open={cloneOpen} meeting={meeting} onClose={() => setCloneOpen(false)} />
    </div>
  );
}
