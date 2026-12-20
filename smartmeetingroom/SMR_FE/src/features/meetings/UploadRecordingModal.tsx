import { useState } from "react";
import { InboxOutlined } from "@ant-design/icons";
import { App, Form, InputNumber, Modal, Upload, type UploadFile } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { meetingRecordingService } from "@/services/meetingRecordingService";

interface UploadRecordingModalProps {
  open: boolean;
  meetingId: number;
  onClose: () => void;
}

interface FormValues {
  thoi_luong_giay?: number;
}

export function UploadRecordingModal({ open, meetingId, onClose }: UploadRecordingModalProps) {
  const [form] = Form.useForm<FormValues>();
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: (values: FormValues) => {
      const file = fileList[0]?.originFileObj as File;
      return meetingRecordingService.upload(meetingId, file, values.thoi_luong_giay);
    },
    onSuccess: () => {
      messageApi.success("Đã tải ghi âm lên.");
      queryClient.invalidateQueries({ queryKey: ["recordings", meetingId] });
      form.resetFields();
      setFileList([]);
      onClose();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Tải lên thất bại.");
    },
  });

  const handleFinish = (values: FormValues) => {
    if (fileList.length === 0) {
      messageApi.error("Vui lòng chọn file ghi âm.");
      return;
    }
    mutation.mutate(values);
  };

  const handleClose = () => {
    form.resetFields();
    setFileList([]);
    onClose();
  };

  return (
    <Modal
      title="Tải ghi âm cuộc họp lên"
      open={open}
      onCancel={handleClose}
      onOk={() => form.submit()}
      confirmLoading={mutation.isPending}
      okText="Tải lên"
      cancelText="Huỷ"
      destroyOnHidden
    >
      <Form<FormValues> form={form} layout="vertical" requiredMark={false} onFinish={handleFinish}>
        <Form.Item label="File ghi âm" required>
          <Upload.Dragger
            fileList={fileList}
            beforeUpload={() => false}
            onChange={({ fileList: fl }) => setFileList(fl.slice(-1))}
            maxCount={1}
            accept="audio/*"
          >
            <p className="ant-upload-drag-icon">
              <InboxOutlined />
            </p>
            <p>Kéo thả hoặc bấm để chọn file ghi âm</p>
          </Upload.Dragger>
        </Form.Item>
        <Form.Item name="thoi_luong_giay" label="Thời lượng (giây, tuỳ chọn)">
          <InputNumber style={{ width: "100%" }} min={0} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
