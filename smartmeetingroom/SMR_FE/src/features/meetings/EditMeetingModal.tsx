import { useEffect, useRef } from "react";
import { App, DatePicker, Form, Input, Modal } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import dayjs, { type Dayjs } from "dayjs";

import { ApiClientError } from "@/api/client";
import { RoomLocationInput } from "@/components/common/RoomLocationInput";
import { meetingService } from "@/services/meetingService";
import type { Meeting } from "@/types";
import { endAfterStartRule } from "@/utils/meetingTime";

interface EditMeetingModalProps {
  open: boolean;
  meeting: Meeting;
  onClose: () => void;
}

interface FormValues {
  tieu_de: string;
  thoi_gian_bat_dau: Dayjs;
  thoi_gian_ket_thuc?: Dayjs;
  dia_diem?: string;
  room_id?: number;
}

export function EditMeetingModal({ open, meeting, onClose }: EditMeetingModalProps) {
  const [form] = Form.useForm<FormValues>();
  const startAt = Form.useWatch("thoi_gian_bat_dau", form);
  const endAt = Form.useWatch("thoi_gian_ket_thuc", form);
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();

  const prevStartRef = useRef<Dayjs | null>(null);

  useEffect(() => {
    if (open) {
      prevStartRef.current = dayjs(meeting.thoi_gian_bat_dau);
      form.setFieldsValue({
        tieu_de: meeting.tieu_de,
        thoi_gian_bat_dau: dayjs(meeting.thoi_gian_bat_dau),
        thoi_gian_ket_thuc: meeting.thoi_gian_ket_thuc ? dayjs(meeting.thoi_gian_ket_thuc) : undefined,
        dia_diem: meeting.dia_diem ?? undefined,
        room_id: meeting.room_id ?? undefined,
      });
    }
  }, [open, meeting, form]);

  const updateMutation = useMutation({
    mutationFn: (values: FormValues) =>
      meetingService.update(meeting.id, {
        tieu_de: values.tieu_de,
        thoi_gian_bat_dau: values.thoi_gian_bat_dau.toISOString(),
        thoi_gian_ket_thuc: values.thoi_gian_ket_thuc?.toISOString(),
        dia_diem: values.dia_diem,
        // ?? null (không phải undefined) — undefined bị JSON.stringify bỏ qua khi gửi lên, khiến
        // BE không thấy "room_id" trong body nên không xoá room_id cũ khi người dùng đổi sang địa
        // điểm tự do (xem services/meeting.py update_meeting: chỉ cập nhật nếu key có mặt trong data).
        room_id: values.room_id ?? null,
      }),
    onSuccess: () => {
      messageApi.success("Cập nhật cuộc họp thành công.");
      queryClient.invalidateQueries({ queryKey: ["meeting", meeting.id] });
      queryClient.invalidateQueries({ queryKey: ["meetings"] });
      onClose();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Cập nhật thất bại.");
    },
  });

  return (
    <Modal
      title="Chỉnh sửa cuộc họp"
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      confirmLoading={updateMutation.isPending}
      okText="Lưu thay đổi"
      cancelText="Huỷ"
      destroyOnHidden
    >
      <Form<FormValues>
        form={form}
        layout="vertical"
        requiredMark={false}
        onFinish={(values) => updateMutation.mutate(values)}
        onValuesChange={(changed: Partial<FormValues>) => {
          // Dời giờ bắt đầu ⇒ dời giờ kết thúc theo, giữ nguyên thời lượng cuộc họp (khỏi quên sửa
          // rồi lưu ra cuộc họp 12:00 → 10:49).
          const newStart = changed.thoi_gian_bat_dau;
          const prevStart = prevStartRef.current;
          const end = form.getFieldValue("thoi_gian_ket_thuc") as Dayjs | undefined;
          if (newStart && prevStart && end) {
            form.setFieldValue("thoi_gian_ket_thuc", end.add(newStart.diff(prevStart, "minute"), "minute"));
          }
          if (newStart) prevStartRef.current = newStart;
        }}
      >
        <Form.Item
          name="tieu_de"
          label="Tiêu đề"
          rules={[{ required: true, message: "Vui lòng nhập tiêu đề." }]}
        >
          <Input />
        </Form.Item>
        <Form.Item
          name="thoi_gian_bat_dau"
          label="Thời gian bắt đầu"
          rules={[{ required: true, message: "Vui lòng chọn thời gian bắt đầu." }]}
        >
          <DatePicker needConfirm={false} showTime format="DD/MM/YYYY HH:mm" style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item
          name="thoi_gian_ket_thuc"
          label="Thời gian kết thúc (tuỳ chọn)"
          dependencies={["thoi_gian_bat_dau"]}
          rules={[endAfterStartRule]}
        >
          <DatePicker needConfirm={false} showTime format="DD/MM/YYYY HH:mm" style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item name="dia_diem" label="Địa điểm">
          <RoomLocationInput
            onRoomIdChange={(roomId) => form.setFieldValue("room_id", roomId)}
            start={startAt}
            end={endAt}
            excludeMeetingId={meeting.id}
          />
        </Form.Item>
        <Form.Item name="room_id" noStyle>
          <input type="hidden" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
