import { useEffect } from "react";
import { App, Form, Input, Modal, Select } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { MeetingParticipantSelect } from "@/components/common/MeetingParticipantSelect";
import { seatingChartService } from "@/services/seatingChartService";
import type { SeatingLayout } from "@/types";

interface AssignSeatModalProps {
  open: boolean;
  meetingId: number;
  /** Danh sách vị trí hợp lệ theo sơ đồ (mục "Thiết kế sơ đồ phòng họp") — rỗng nếu chưa thiết lập. */
  seats: SeatingLayout["seats"];
  takenSeatLabels: string[];
  /** Ghế đang tự xếp: vẫn chọn được, người đang ngồi đó sẽ được xếp sang ghế khác. */
  autoSeatLabels: string[];
  /** Bấm thẳng vào 1 ghế trống trên sơ đồ trực quan để mở form này — điền sẵn đúng ghế đó. */
  initialSeatLabel?: string;
  onClose: () => void;
}

interface FormValues {
  user_id: number;
  vi_tri: string;
}

export function AssignSeatModal({
  open,
  meetingId,
  seats,
  takenSeatLabels,
  autoSeatLabels,
  initialSeatLabel,
  onClose,
}: AssignSeatModalProps) {
  const [form] = Form.useForm<FormValues>();
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (open && initialSeatLabel) {
      form.setFieldsValue({ vi_tri: initialSeatLabel });
    }
  }, [open, initialSeatLabel, form]);

  const mutation = useMutation({
    mutationFn: (values: FormValues) =>
      seatingChartService.assign(meetingId, values.user_id, values.vi_tri),
    onSuccess: () => {
      messageApi.success("Đã gán vị trí.");
      queryClient.invalidateQueries({ queryKey: ["seating-chart", meetingId] });
      form.resetFields();
      onClose();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Gán vị trí thất bại.");
    },
  });

  return (
    <Modal
      title="Gán vị trí chỗ ngồi"
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      confirmLoading={mutation.isPending}
      okText="Gán"
      cancelText="Huỷ"
      destroyOnHidden
    >
      <Form<FormValues>
        form={form}
        layout="vertical"
        requiredMark={false}
        onFinish={(values) => mutation.mutate(values)}
      >
        <Form.Item
          name="user_id"
          label="Người dùng"
          rules={[{ required: true, message: "Vui lòng chọn người dùng." }]}
        >
          <MeetingParticipantSelect meetingId={meetingId} placeholder="Tìm theo tên hoặc email..." />
        </Form.Item>
        <Form.Item
          name="vi_tri"
          label="Vị trí"
          rules={[{ required: true, message: "Vui lòng chọn vị trí." }]}
        >
          {seats.length > 0 ? (
            <Select
              placeholder="Chọn vị trí trong sơ đồ..."
              options={seats.map((s) => ({
                value: s.label,
                label: autoSeatLabels.includes(s.label) ? `${s.label} (đang tự xếp, người đó sẽ đổi ghế)` : s.label,
                disabled: takenSeatLabels.includes(s.label),
              }))}
            />
          ) : (
            <Input placeholder="Vd: A1, B3... (chưa có sơ đồ, nhập tay)" />
          )}
        </Form.Item>
      </Form>
    </Modal>
  );
}
