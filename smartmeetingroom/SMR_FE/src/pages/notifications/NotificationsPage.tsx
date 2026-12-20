import { App, Badge, Button, Card, Empty, List, Skeleton, Tag, Typography } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useNavigate } from "react-router-dom";

import { ApiClientError } from "@/api/client";
import { useNotifications } from "@/hooks/useNotifications";
import { notificationService } from "@/services/notificationService";
import type { AppNotification } from "@/types";

const { Title } = Typography;

// Loại thông báo → tab mở khi bấm vào (mặc định Tổng quan — nơi có nút Chấp nhận/Từ chối thư mời)
const TAB_BY_TYPE: Record<string, string> = {
  BIEN_BAN_CONG_BO: "minutes",
  BIEN_BAN_DUYET: "minutes",
  GIAO_VIEC: "tasks",
  TAI_LIEU_CHOT: "documents",
  YEU_CAU_HO_TRO: "support",
  TAI_LIEU: "documents",
  BAT_DAU_HOP: "attendance",
};

const TYPE_LABEL: Record<string, string> = {
  THU_MOI: "Thư mời",
  NHAC_LICH: "Nhắc lịch",
  TAI_LIEU_CHOT: "Tài liệu đã chốt",
  BIEN_BAN_CONG_BO: "Biên bản công bố",
  YEU_CAU_HO_TRO: "Yêu cầu hỗ trợ",
  BAT_DAU_HOP: "Bắt đầu họp",
  THAY_DOI_LICH: "Đổi lịch họp",
  HUY_HOP: "Huỷ họp",
  TAI_LIEU: "Tài liệu",
  LAY_Y_KIEN: "Lấy ý kiến",
  GIAO_VIEC: "Giao việc",
  BIEN_BAN_DUYET: "Duyệt biên bản",
};

export function NotificationsPage() {
  const { data: notifications, isLoading } = useNotifications();
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();

  const markReadMutation = useMutation({
    mutationFn: (id: number) => notificationService.markAsRead(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notifications"] }),
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Thao tác thất bại.");
    },
  });

  const navigate = useNavigate();
  const unreadCount = notifications?.filter((n) => !n.is_read).length ?? 0;

  const openNotification = (n: AppNotification) => {
    if (!n.is_read) markReadMutation.mutate(n.id);
    const taskId = n.du_lieu?.task_id;
    const pollId = n.du_lieu?.poll_id;
    if (n.meeting_id) {
      const tab = TAB_BY_TYPE[n.loai];
      // Thông báo việc: mở tab Công việc VÀ bật luôn popup đúng việc đó
      const extra = tab === "tasks" && taskId ? `&task=${taskId}` : "";
      navigate(`/meetings/${n.meeting_id}${tab ? `?tab=${tab}${extra}` : ""}`);
    } else if (n.loai === "LAY_Y_KIEN") {
      navigate(pollId ? `/opinion-polls/${pollId}` : "/opinion-polls");
    }
  };
  const markAllMutation = useMutation({
    mutationFn: () => notificationService.markAllAsRead(),
    onSuccess: ({ updated }) => {
      messageApi.success(`Đã đánh dấu ${updated} thông báo là đã đọc.`);
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Thao tác thất bại.");
    },
  });

  return (
    <div>
      <Title level={4}>Thông báo</Title>
      <Card
        extra={
          unreadCount > 0 && (
            <Button type="link" loading={markAllMutation.isPending} onClick={() => markAllMutation.mutate()}>
              Đọc tất cả ({unreadCount})
            </Button>
          )
        }
      >
        {isLoading ? (
          <Skeleton active />
        ) : !notifications || notifications.length === 0 ? (
          <Empty description="Chưa có thông báo nào." />
        ) : (
          <List
            dataSource={notifications}
            renderItem={(n: AppNotification) => (
              <List.Item
                style={{
                  background: n.is_read ? undefined : "#F5F8FF",
                  padding: 12,
                  cursor: n.meeting_id || n.loai === "LAY_Y_KIEN" ? "pointer" : undefined,
                }}
                onClick={() => openNotification(n)}
                actions={[
                  ...(n.meeting_id
                    ? [
                        <Button
                          key="open"
                          type="link"
                          onClick={(e) => {
                            e.stopPropagation();
                            openNotification(n);
                          }}
                        >
                          Mở cuộc họp
                        </Button>,
                      ]
                    : []),
                  ...(!n.is_read
                    ? [
                        <Button
                          key="read"
                          type="link"
                          onClick={(e) => {
                            e.stopPropagation();
                            markReadMutation.mutate(n.id);
                          }}
                        >
                          Đánh dấu đã đọc
                        </Button>,
                      ]
                    : []),
                ]}
              >
                <List.Item.Meta
                  avatar={!n.is_read ? <Badge status="processing" /> : undefined}
                  title={<Tag>{TYPE_LABEL[n.loai] ?? n.loai}</Tag>}
                  description={
                    <>
                      <div>{n.noi_dung}</div>
                      <span style={{ fontSize: 12, color: "#999" }}>
                        {dayjs(n.created_at).format("DD/MM/YYYY HH:mm")}
                      </span>
                    </>
                  }
                />
              </List.Item>
            )}
          />
        )}
      </Card>
    </div>
  );
}
