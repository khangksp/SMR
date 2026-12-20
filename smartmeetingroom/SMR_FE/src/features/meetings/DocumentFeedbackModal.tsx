import { useState } from "react";
import { InboxOutlined } from "@ant-design/icons";
import { App, Form, Input, Modal, Upload, type UploadFile } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { documentService } from "@/services/documentService";
import type { DocumentItem } from "@/types";

interface DocumentFeedbackModalProps {
  open: boolean;
  meetingId: number;
  document: DocumentItem | null;
  onClose: () => void;
}

interface FormValues {
  noi_dung: string;
}

export function DocumentFeedbackModal({
  open,
  meetingId,
  document,
  onClose,
}: DocumentFeedbackModalProps) {
  const [form] = Form.useForm<FormValues>();
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: (values: FormValues) => {
      const file = fileList[0]?.originFileObj as File | undefined;
      return documentService.submitFeedback(meetingId, document!.id, values.noi_dung, file);
    },
    onSuccess: () => {
      messageApi.success("Đã gửi góp ý.");
      queryClient.invalidateQueries({ queryKey: ["documents", meetingId] });
      form.resetFields();
      setFileList([]);
      onClose();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Gửi góp ý thất bại.");
    },
  });

  const handleClose = () => {
    form.resetFields();
    setFileList([]);
    onClose();
  };

  return (
    <Modal
      title={`Góp ý tài liệu${document ? `: ${document.tieu_de}` : ""}`}
      open={open}
      onCancel={handleClose}
      onOk={() => form.submit()}
      confirmLoading={mutation.isPending}
      okText="Gửi góp ý"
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
          name="noi_dung"
          label="Nội dung góp ý"
          rules={[{ required: true, message: "Vui lòng nhập nội dung góp ý." }]}
        >
          <Input.TextArea rows={4} placeholder="Ý kiến góp ý cho tài liệu..." />
        </Form.Item>
        <Form.Item label="File đính kèm (tuỳ chọn)">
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
