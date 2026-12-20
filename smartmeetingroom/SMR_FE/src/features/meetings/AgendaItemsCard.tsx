import { useState } from "react";
import { DeleteOutlined, EditOutlined, PaperClipOutlined, PlusOutlined, UserOutlined } from "@ant-design/icons";
import { App, Button, Card, Empty, List, Skeleton, Space, Typography } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { useAgendaItems } from "@/hooks/useAgendaItems";
import { useMyMeetingRoles } from "@/hooks/useMyMeetingRoles";
import { agendaItemService } from "@/services/agendaItemService";
import { VaiTro, type AgendaItem } from "@/types";

import { AgendaItemModal } from "./AgendaItemModal";

const { Text } = Typography;

interface AgendaItemsCardProps {
  meetingId: number;
}

export function AgendaItemsCard({ meetingId }: AgendaItemsCardProps) {
  const { data: items, isLoading } = useAgendaItems(meetingId);
  const { hasRole } = useMyMeetingRoles(meetingId);
  const canManage = hasRole(VaiTro.THU_KY);
  const { message: messageApi, modal } = App.useApp();
  const queryClient = useQueryClient();
  const [modalState, setModalState] = useState<{ open: boolean; item: AgendaItem | null }>({
    open: false,
    item: null,
  });

  const deleteMutation = useMutation({
    mutationFn: (itemId: number) => agendaItemService.remove(meetingId, itemId),
    onSuccess: () => {
      messageApi.success("Đã xoá.");
      queryClient.invalidateQueries({ queryKey: ["agenda-items", meetingId] });
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Xoá thất bại.");
    },
  });

  const handleDownload = async (item: AgendaItem) => {
    try {
      await agendaItemService.downloadFile(meetingId, item.id, item.tieu_de);
    } catch (err) {
      messageApi.error(err instanceof ApiClientError ? err.message : "Tải file thất bại.");
    }
  };

  const handleDelete = (item: AgendaItem) => {
    modal.confirm({
      title: "Xoá mục chương trình họp?",
      content: `Bạn có chắc chắn muốn xoá "${item.tieu_de}"?`,
      okText: "Xoá",
      okButtonProps: { danger: true },
      cancelText: "Đóng",
      onOk: () => deleteMutation.mutateAsync(item.id),
    });
  };

  return (
    <Card
      title="Chương trình họp"
      extra={
        canManage && (
          <Button
            type="link"
            icon={<PlusOutlined />}
            onClick={() => setModalState({ open: true, item: null })}
          >
            Thêm
          </Button>
        )
      }
    >
      {isLoading ? (
        <Skeleton active />
      ) : !items || items.length === 0 ? (
        <Empty description="Chưa có chương trình họp." />
      ) : (
        <List
          dataSource={items}
          renderItem={(item) => (
            <List.Item
              actions={
                canManage
                  ? [
                      <Button
                        key="edit"
                        type="text"
                        size="large"
                        icon={<EditOutlined />}
                        onClick={() => setModalState({ open: true, item })}
                      />,
                      <Button
                        key="delete"
                        type="text"
                        size="large"
                        danger
                        icon={<DeleteOutlined />}
                        onClick={() => handleDelete(item)}
                      />,
                    ]
                  : []
              }
            >
              <List.Item.Meta
                title={item.tieu_de}
                description={
                  <Space orientation="vertical" size={4}>
                    {item.mo_ta && <div>{item.mo_ta}</div>}
                    <Space size={12} wrap>
                      {item.thoi_luong_phut != null && (
                        <Text type="secondary">{item.thoi_luong_phut} phút</Text>
                      )}
                      {item.nguoi_trinh_bay && (
                        <Text type="secondary">
                          <UserOutlined /> {item.nguoi_trinh_bay.ho_va_ten}
                        </Text>
                      )}
                      {item.file_path && (
                        <Button
                          type="link"
                          size="small"
                          icon={<PaperClipOutlined />}
                          style={{ padding: 0, height: "auto" }}
                          onClick={() => handleDownload(item)}
                        >
                          Tài liệu đính kèm
                        </Button>
                      )}
                    </Space>
                  </Space>
                }
              />
            </List.Item>
          )}
        />
      )}

      {canManage && (
        <AgendaItemModal
          open={modalState.open}
          meetingId={meetingId}
          item={modalState.item}
          defaultThuTu={items?.length ?? 0}
          onClose={() => setModalState({ open: false, item: null })}
        />
      )}
    </Card>
  );
}
