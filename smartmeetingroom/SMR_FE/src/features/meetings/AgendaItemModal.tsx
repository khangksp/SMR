import { useEffect, useState } from "react";
import { InboxOutlined } from "@ant-design/icons";
import { App, Form, Input, InputNumber, Modal, Typography, Upload, type UploadFile } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { MeetingParticipantSelect } from "@/components/common/MeetingParticipantSelect";
import { agendaItemService, type AgendaItemPayload } from "@/services/agendaItemService";
import type { AgendaItem } from "@/types";

const { Text } = Typography;

interface AgendaItemModalProps {
  open: boolean;
  meetingId: number;
  item?: AgendaItem | null;
  /** Thứ tự gợi ý khi tạo mới (vd items.length) — tránh mọi mục mới đều mặc định thu_tu=0. */
  defaultThuTu?: number;
  onClose: () => void;
}

interface FormValues {
  tieu_de: string;
  thu_tu?: number;
  mo_ta?: string;
  thoi_luong_phut?: number;
  nguoi_trinh_bay_user_id?: number;
}

export function AgendaItemModal({
  open,
  meetingId,
  item,
  defaultThuTu,
  onClose,
}: AgendaItemModalProps) {
  const [form] = Form.useForm<FormValues>();
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();
  const isEdit = !!item;

  useEffect(() => {
    if (open) {
      form.setFieldsValue(
        item
          ? {
              tieu_de: item.tieu_de,
              thu_tu: item.thu_tu,
              mo_ta: item.mo_ta ?? undefined,
              thoi_luong_phut: item.thoi_luong_phut ?? undefined,
              nguoi_trinh_bay_user_id: item.nguoi_trinh_bay_user_id ?? undefined,
            }
          : { thu_tu: defaultThuTu },
      );
      setFileList([]);
    }
  }, [open, item, defaultThuTu, form]);

  const mutation = useMutation({
    mutationFn: (payload: AgendaItemPayload) =>
      isEdit
        ? agendaItemService.update(meetingId, item.id, payload)
        : agendaItemService.create(meetingId, payload),
    onSuccess: () => {
      messageApi.success(isEdit ? "Cập nhật thành công." : "Thêm chương trình họp thành công.");
      queryClient.invalidateQueries({ queryKey: ["agenda-items", meetingId] });
      onClose();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Thao tác thất bại.");
    },
  });

  const handleFinish = (values: FormValues) => {
    mutation.mutate({
      ...values,
      // null (khác undefined) để phân biệt "không đổi" (undefined, key không gửi lên) với
      // "chủ động bỏ chọn người trình bày" (null, key gửi rỗng) — xem agendaItemService.ts.
      nguoi_trinh_bay_user_id: values.nguoi_trinh_bay_user_id ?? null,
      file: fileList[0]?.originFileObj as File | undefined,
    });
  };

  const handleClose = () => {
    setFileList([]);
    onClose();
  };

  return (
    <Modal
      title={isEdit ? "Sửa chương trình họp" : "Thêm chương trình họp"}
      open={open}
      onCancel={handleClose}
      onOk={() => form.submit()}
      confirmLoading={mutation.isPending}
      okText={isEdit ? "Lưu" : "Thêm"}
      cancelText="Huỷ"
      destroyOnHidden
    >
      <Form<FormValues>
        form={form}
        layout="vertical"
        requiredMark={false}
        onFinish={handleFinish}
      >
        <Form.Item
          name="tieu_de"
          label="Tiêu đề"
          rules={[{ required: true, message: "Vui lòng nhập tiêu đề." }]}
        >
          <Input />
        </Form.Item>
        <Form.Item name="thu_tu" label="Thứ tự">
          <InputNumber style={{ width: "100%" }} min={0} />
        </Form.Item>
        <Form.Item name="mo_ta" label="Mô tả">
          <Input.TextArea rows={3} />
        </Form.Item>
        <Form.Item name="thoi_luong_phut" label="Thời lượng (phút)">
          <InputNumber style={{ width: "100%" }} min={0} />
        </Form.Item>
        <Form.Item name="nguoi_trinh_bay_user_id" label="Người trình bày">
          <MeetingParticipantSelect meetingId={meetingId} placeholder="Chọn người trình bày..." />
        </Form.Item>
        <Form.Item label="Tài liệu đính kèm">
          <Upload.Dragger
            fileList={fileList}
            beforeUpload={() => false}
            onChange={({ fileList: fl }) => setFileList(fl.slice(-1))}
            maxCount={1}
          >
            <p className="ant-upload-drag-icon">
              <InboxOutlined />
            </p>
            <p>Kéo thả hoặc bấm để chọn file</p>
          </Upload.Dragger>
          {isEdit && item?.file_path && fileList.length === 0 && (
            <Text type="secondary">
              Đã có file đính kèm — chọn file mới ở trên để thay thế.
            </Text>
          )}
        </Form.Item>
      </Form>
    </Modal>
  );
}
