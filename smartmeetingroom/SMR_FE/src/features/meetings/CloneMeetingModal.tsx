import { useEffect } from "react";
import { App, Button, DatePicker, Form, Input, Modal, Space, Typography } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import dayjs, { type Dayjs } from "dayjs";
import { useNavigate } from "react-router-dom";

import { ApiClientError } from "@/api/client";
import { ROUTES } from "@/constants/routes";
import { meetingService } from "@/services/meetingService";
import type { Meeting } from "@/types";
import { endAfterStartRule } from "@/utils/meetingTime";

const { Text } = Typography;

interface FormValues {
  tieu_de: string;
  thoi_gian_bat_dau: Dayjs;
  thoi_gian_ket_thuc?: Dayjs;
}

/**
 * Nhân bản cuộc họp — họp định kỳ khỏi nhập lại người tham dự và
 * chương trình. Mặc định lùi đúng 1 tuần, giữ nguyên giờ và thời lượng (giao ban tuần là trường hợp
 * hay gặp nhất). Tài liệu, biểu quyết, ghi âm, biên bản, điểm danh không chép sang.
 */
export function CloneMeetingModal({ open, meeting, onClose }: { open: boolean; meeting: Meeting; onClose: () => void }) {
  const [form] = Form.useForm<FormValues>();
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const duration = meeting.thoi_gian_ket_thuc
    ? dayjs(meeting.thoi_gian_ket_thuc).diff(dayjs(meeting.thoi_gian_bat_dau), "minute")
    : null;

  const shiftTo = (start: Dayjs) => {
    form.setFieldsValue({
      thoi_gian_bat_dau: start,
      thoi_gian_ket_thuc: duration != null ? start.add(duration, "minute") : undefined,
    });
  };

  useEffect(() => {
    if (!open) return;
    form.setFieldsValue({ tieu_de: meeting.tieu_de });
    shiftTo(dayjs(meeting.thoi_gian_bat_dau).add(1, "week"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, meeting]);

  const mutation = useMutation({
    mutationFn: (values: FormValues) =>
      meetingService.clone(meeting.id, {
        tieu_de: values.tieu_de.trim(),
        thoi_gian_bat_dau: values.thoi_gian_bat_dau.toISOString(),
        thoi_gian_ket_thuc: values.thoi_gian_ket_thuc?.toISOString(),
      }),
    onSuccess: (created) => {
      messageApi.success("Đã nhân bản cuộc họp.");
      queryClient.invalidateQueries({ queryKey: ["meetings"] });
      onClose();
      navigate(ROUTES.MEETING_DETAIL(created.id));
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Không nhân bản được cuộc họp.");
    },
  });

  return (
    <Modal
      open={open}
      title="Nhân bản cuộc họp"
      okText="Nhân bản"
      cancelText="Huỷ"
      confirmLoading={mutation.isPending}
      onCancel={onClose}
      onOk={() => form.submit()}
    >
      <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>
        Chép sang cuộc họp mới: người tham dự kèm vai trò, chương trình họp, phòng họp. Không chép tài liệu, biểu
        quyết, ghi âm, biên bản và điểm danh — cuộc họp mới bắt đầu từ "Đang chuẩn bị tài liệu".
      </Text>
      <Form<FormValues>
        form={form}
        layout="vertical"
        onFinish={(v) => mutation.mutate(v)}
        onValuesChange={(changed) => {
          // Đổi giờ bắt đầu thì giờ kết thúc chạy theo, giữ nguyên thời lượng cuộc họp gốc.
          if (changed.thoi_gian_bat_dau && duration != null) {
            form.setFieldValue("thoi_gian_ket_thuc", (changed.thoi_gian_bat_dau as Dayjs).add(duration, "minute"));
          }
        }}
      >
        <Form.Item name="tieu_de" label="Tiêu đề" rules={[{ required: true, whitespace: true, message: "Nhập tiêu đề." }]}>
          <Input maxLength={500} />
        </Form.Item>
        <Space style={{ marginBottom: 8 }}>
          <Text type="secondary">Chọn nhanh:</Text>
          <Button size="small" onClick={() => shiftTo(dayjs(meeting.thoi_gian_bat_dau).add(1, "week"))}>
            +1 tuần
          </Button>
          <Button size="small" onClick={() => shiftTo(dayjs(meeting.thoi_gian_bat_dau).add(1, "month"))}>
            +1 tháng
          </Button>
        </Space>
        <Form.Item
          name="thoi_gian_bat_dau"
          label="Thời gian bắt đầu"
          rules={[{ required: true, message: "Chọn thời gian bắt đầu." }]}
        >
          <DatePicker needConfirm={false} showTime={{ format: "HH:mm" }} format="DD/MM/YYYY HH:mm" style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item
          name="thoi_gian_ket_thuc"
          label="Thời gian kết thúc"
          dependencies={["thoi_gian_bat_dau"]}
          rules={[endAfterStartRule]}
        >
          <DatePicker needConfirm={false} showTime={{ format: "HH:mm" }} format="DD/MM/YYYY HH:mm" style={{ width: "100%" }} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
