import { CloseOutlined, PlusOutlined } from "@ant-design/icons";
import { App, Button, Form, Input, InputNumber, Modal, Space } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { votingSessionService } from "@/services/votingSessionService";

interface CreateVotingSessionModalProps {
  open: boolean;
  meetingId: number;
  onClose: () => void;
}

interface FormValues {
  tieu_de: string;
  cac_lua_chon: string[];
  thoi_luong_giay?: number;
}

export function CreateVotingSessionModal({
  open,
  meetingId,
  onClose,
}: CreateVotingSessionModalProps) {
  const [form] = Form.useForm<FormValues>();
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: (values: FormValues) =>
      votingSessionService.create(
        meetingId,
        values.tieu_de,
        values.cac_lua_chon,
        values.thoi_luong_giay,
      ),
    onSuccess: () => {
      messageApi.success("Đã khởi tạo phiên biểu quyết.");
      queryClient.invalidateQueries({ queryKey: ["voting-sessions", meetingId] });
      form.resetFields();
      onClose();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Khởi tạo thất bại.");
    },
  });

  return (
    <Modal
      title="Khởi tạo phiên biểu quyết"
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      confirmLoading={mutation.isPending}
      okText="Khởi tạo"
      cancelText="Huỷ"
      destroyOnHidden
    >
      <Form<FormValues>
        form={form}
        layout="vertical"
        requiredMark={false}
        initialValues={{ cac_lua_chon: ["Đồng ý", "Không đồng ý"], thoi_luong_giay: 60 }}
        onFinish={(values) => mutation.mutate(values)}
      >
        <Form.Item
          name="tieu_de"
          label="Nội dung biểu quyết"
          rules={[{ required: true, message: "Vui lòng nhập nội dung." }]}
        >
          <Input placeholder="Thông qua kế hoạch..." />
        </Form.Item>
        <Form.List
          name="cac_lua_chon"
          rules={[
            {
              validator: async (_, value: string[]) => {
                if (!value || value.length < 2) {
                  throw new Error("Cần tối thiểu 2 lựa chọn.");
                }
              },
            },
          ]}
        >
          {(fields, { add, remove }, { errors }) => (
            <Form.Item label="Các lựa chọn" required>
              {fields.map((field, index) => (
                <Space key={field.key} style={{ display: "flex", marginBottom: 8 }} align="baseline">
                  <Form.Item
                    {...field}
                    rules={[{ required: true, message: "Nhập lựa chọn." }]}
                    noStyle
                  >
                    <Input placeholder={`Lựa chọn ${index + 1}`} style={{ width: 300 }} />
                  </Form.Item>
                  {fields.length > 2 && <CloseOutlined onClick={() => remove(field.name)} />}
                </Space>
              ))}
              <Button type="dashed" onClick={() => add()} icon={<PlusOutlined />}>
                Thêm lựa chọn
              </Button>
              <Form.ErrorList errors={errors} />
            </Form.Item>
          )}
        </Form.List>
        <Form.Item name="thoi_luong_giay" label="Thời lượng (giây)">
          <InputNumber style={{ width: "100%" }} min={10} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
