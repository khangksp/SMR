import { useEffect } from "react";
import { Form, Input, InputNumber, Modal, Select } from "antd";

import { ROOM_STATUS_LABEL } from "@/constants/roomStatus";
import type { RoomInput } from "@/services/roomService";
import { TrangThaiPhong, type Room } from "@/types";

interface RoomFormModalProps {
  open: boolean;
  room: Room | null;
  confirmLoading?: boolean;
  onClose: () => void;
  onSubmit: (values: RoomInput) => void;
}

export function RoomFormModal({ open, room, confirmLoading, onClose, onSubmit }: RoomFormModalProps) {
  const [form] = Form.useForm<RoomInput>();

  useEffect(() => {
    if (open) {
      form.setFieldsValue(
        room
          ? { ...room, ghi_chu: room.ghi_chu ?? undefined }
          : { ten_phong: "", suc_chua: 10, vi_tri: "", trang_thai: TrangThaiPhong.SAN_SANG, ghi_chu: "" },
      );
    }
  }, [open, room, form]);

  return (
    <Modal
      title={room ? "Sửa phòng họp" : "Thêm phòng họp"}
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      confirmLoading={confirmLoading}
      okText={room ? "Lưu" : "Thêm"}
      cancelText="Huỷ"
      destroyOnHidden
    >
      <Form<RoomInput>
        form={form}
        layout="vertical"
        requiredMark={false}
        onFinish={(values) => onSubmit(values)}
      >
        <Form.Item
          name="ten_phong"
          label="Tên phòng"
          rules={[{ required: true, message: "Vui lòng nhập tên phòng." }]}
        >
          <Input placeholder="Phòng họp A1..." />
        </Form.Item>
        <Form.Item
          name="suc_chua"
          label="Sức chứa (người)"
          rules={[{ required: true, message: "Vui lòng nhập sức chứa." }]}
        >
          <InputNumber min={1} style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item
          name="vi_tri"
          label="Vị trí"
          rules={[{ required: true, message: "Vui lòng nhập vị trí." }]}
        >
          <Input placeholder="Tầng 2 - Toà A..." />
        </Form.Item>
        <Form.Item name="trang_thai" label="Trạng thái" rules={[{ required: true }]}>
          <Select
            options={Object.entries(ROOM_STATUS_LABEL).map(([value, label]) => ({ value, label }))}
          />
        </Form.Item>
        <Form.Item name="ghi_chu" label="Ghi chú (tuỳ chọn)">
          <Input.TextArea rows={2} placeholder="Trang thiết bị, lưu ý..." />
        </Form.Item>
      </Form>
    </Modal>
  );
}
