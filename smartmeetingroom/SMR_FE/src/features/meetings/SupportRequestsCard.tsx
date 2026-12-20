import { useState } from "react";
import { PlusOutlined } from "@ant-design/icons";
import { App, Button, Card, Empty, Form, Input, List, Modal, Skeleton, Space, Tag } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { SUPPORT_REQUEST_STATUS_COLOR, SUPPORT_REQUEST_STATUS_LABEL } from "@/constants/enumLabels";
import { useAuth } from "@/hooks/useAuth";
import { useMyMeetingRoles } from "@/hooks/useMyMeetingRoles";
import { useSeatingChart } from "@/hooks/useSeatingChart";
import { useSocketEvent } from "@/hooks/useSocketEvent";
import { useSupportRequests } from "@/hooks/useSupportRequests";
import { supportRequestService } from "@/services/supportRequestService";
import { TrangThaiYeuCauHoTro, VaiTro } from "@/types";

interface SupportRequestsCardProps {
  meetingId: number;
}

interface CreateFormValues {
  noi_dung: string;
  dia_diem?: string;
}

export function SupportRequestsCard({ meetingId }: SupportRequestsCardProps) {
  const { user } = useAuth();
  const { hasRole } = useMyMeetingRoles(meetingId);
  const canManage = hasRole(VaiTro.CHU_TRI, VaiTro.THU_KY, VaiTro.HO_TRO_DIEU_HANH);
  const { data: requests, isLoading } = useSupportRequests(meetingId);
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [form] = Form.useForm<CreateFormValues>();
  // Ghế đã đặt của người dùng → tự điền vào ô "Địa điểm" khi mở form (vẫn sửa được)
  const { data: chart } = useSeatingChart(meetingId);
  const mySeat = chart?.assignments.find((a) => a.user_id === user?.id)?.vi_tri;

  const openCreate = () => setCreateOpen(true);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["support-requests", meetingId] });

  useSocketEvent<{ meeting_id: number }>("support_request_updated", (data) => {
    if (data.meeting_id === meetingId) invalidate();
  });

  const createMutation = useMutation({
    mutationFn: (values: CreateFormValues) =>
      supportRequestService.create(meetingId, values.noi_dung, values.dia_diem),
    onSuccess: () => {
      messageApi.success("Đã gửi yêu cầu hỗ trợ.");
      form.resetFields();
      setCreateOpen(false);
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Gửi yêu cầu thất bại.");
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (requestId: number) => supportRequestService.cancel(meetingId, requestId),
    onSuccess: () => {
      messageApi.success("Đã huỷ yêu cầu hỗ trợ.");
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Huỷ thất bại.");
    },
  });

  const resolveMutation = useMutation({
    mutationFn: (requestId: number) => supportRequestService.resolve(meetingId, requestId),
    onSuccess: () => {
      messageApi.success("Đã xử lý yêu cầu hỗ trợ.");
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Thao tác thất bại.");
    },
  });

  return (
    <Card
      title="Yêu cầu hỗ trợ"
      extra={
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
          Gửi yêu cầu
        </Button>
      }
    >
      {isLoading ? (
        <Skeleton active />
      ) : !requests || requests.length === 0 ? (
        <Empty description="Chưa có yêu cầu hỗ trợ nào." />
      ) : (
        <List
          dataSource={requests}
          renderItem={(r) => {
            const isMine = r.user_id === user?.id;
            return (
              <List.Item
                actions={[
                  ...(r.trang_thai === TrangThaiYeuCauHoTro.CHO_XU_LY && isMine
                    ? [
                        <Button
                          key="cancel"
                          type="link"
                          danger
                          loading={cancelMutation.isPending}
                          onClick={() => cancelMutation.mutate(r.id)}
                        >
                          Huỷ
                        </Button>,
                      ]
                    : []),
                  ...(r.trang_thai === TrangThaiYeuCauHoTro.CHO_XU_LY && canManage
                    ? [
                        <Button
                          key="resolve"
                          type="link"
                          loading={resolveMutation.isPending}
                          onClick={() => resolveMutation.mutate(r.id)}
                        >
                          Đánh dấu đã xử lý
                        </Button>,
                      ]
                    : []),
                ]}
              >
                <List.Item.Meta
                  title={
                    <Space size={8} wrap>
                      <span>{isMine ? "Bạn" : (r.user?.ho_va_ten ?? `User #${r.user_id}`)}</span>
                      <Tag color={SUPPORT_REQUEST_STATUS_COLOR[r.trang_thai]}>
                        {SUPPORT_REQUEST_STATUS_LABEL[r.trang_thai]}
                      </Tag>
                    </Space>
                  }
                  description={
                    <Space orientation="vertical" size={2}>
                      <span>{r.noi_dung}</span>
                      {r.dia_diem && <span>Địa điểm: {r.dia_diem}</span>}
                    </Space>
                  }
                />
              </List.Item>
            );
          }}
        />
      )}

      <Modal
        title="Gửi yêu cầu hỗ trợ"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        onOk={() => form.submit()}
        confirmLoading={createMutation.isPending}
        okText="Gửi"
        cancelText="Huỷ"
        destroyOnHidden
      >
        <Form<CreateFormValues>
          form={form}
          layout="vertical"
          requiredMark={false}
          // Modal destroyOnHidden → Form mount lại mỗi lần mở, initialValues luôn được áp dụng
          initialValues={{ dia_diem: mySeat ? `Ghế ${mySeat}` : undefined }}
          onFinish={(values) => createMutation.mutate(values)}
        >
          <Form.Item
            name="noi_dung"
            label="Nội dung cần hỗ trợ"
            rules={[{ required: true, message: "Vui lòng nhập nội dung." }]}
          >
            <Input.TextArea rows={3} placeholder="VD: Máy chiếu không lên hình..." />
          </Form.Item>
          <Form.Item name="dia_diem" label="Địa điểm (không bắt buộc)">
            <Input placeholder="VD: Phòng họp A1" />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
}
