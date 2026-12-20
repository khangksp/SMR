import { useState } from "react";
import { InboxOutlined } from "@ant-design/icons";
import { Alert, App, Form, Input, Modal, Space, Upload, type UploadFile } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { documentService } from "@/services/documentService";
import type { DocumentItem } from "@/types";

interface ReviseDocumentModalProps {
  open: boolean;
  meetingId: number;
  document: DocumentItem | null;
  onClose: () => void;
}

interface FormValues {
  tieu_de?: string;
  ghi_chu?: string;
}

export function ReviseDocumentModal({
  open,
  meetingId,
  document,
  onClose,
}: ReviseDocumentModalProps) {
  const [form] = Form.useForm<FormValues>();
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: (values: FormValues) => {
      const file = fileList[0]?.originFileObj as File | undefined;
      return documentService.revise(meetingId, document!.id, values.tieu_de, file, values.ghi_chu?.trim());
    },
    onSuccess: () => {
      messageApi.success("Đã hoàn thiện tài liệu, gửi chờ Chủ trì duyệt cuối.");
      queryClient.invalidateQueries({ queryKey: ["documents", meetingId] });
      form.resetFields();
      setFileList([]);
      onClose();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Hoàn thiện tài liệu thất bại.");
    },
  });

  const handleClose = () => {
    form.resetFields();
    setFileList([]);
    onClose();
  };

  return (
    <Modal
      title={`Hoàn thiện tài liệu${document ? `: ${document.tieu_de}` : ""}`}
      open={open}
      onCancel={handleClose}
      onOk={() => form.submit()}
      confirmLoading={mutation.isPending}
      okText="Hoàn thiện"
      cancelText="Huỷ"
      destroyOnHidden
    >
      {document && document.feedbacks.length > 0 && (
        <Space orientation="vertical" size={8} style={{ width: "100%", marginBottom: 16 }}>
          {document.feedbacks.map((fb) => (
            <Alert
              key={fb.id}
              type="info"
              message={`Góp ý từ ${fb.don_vi_tham_van?.ho_va_ten ?? `đơn vị tham vấn #${fb.don_vi_tham_van_id ?? "?"}`}`}
              description={fb.noi_dung}
            />
          ))}
        </Space>
      )}
      <Form<FormValues>
        form={form}
        layout="vertical"
        requiredMark={false}
        onFinish={(values) => mutation.mutate(values)}
      >
        <Form.Item name="ghi_chu" label="Lời nhắn cho Chủ trì (tuỳ chọn)">
          <Input.TextArea rows={2} maxLength={1000} placeholder="VD: Đã tiếp thu góp ý mục 2, giữ nguyên mục 3 vì…" />
        </Form.Item>
        <Form.Item name="tieu_de" label="Đổi tiêu đề (tuỳ chọn)">
          <Input placeholder={document?.tieu_de} />
        </Form.Item>
        <Form.Item label="File bản chỉnh sửa (tuỳ chọn — không chọn sẽ giữ file cũ)">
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
        </Form.Item>
      </Form>
    </Modal>
  );
}
