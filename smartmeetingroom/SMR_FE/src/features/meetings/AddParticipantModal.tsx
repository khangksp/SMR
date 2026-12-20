import { useState } from "react";
import { CloseOutlined } from "@ant-design/icons";
import { App, Alert, Avatar, Button, List, Modal, Select, Space, Tag, Typography } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { AddByDonViSelect } from "@/components/common/AddByDonViSelect";
import { MultiUserSelect } from "@/components/common/MultiUserSelect";
import { VAI_TRO_LABEL } from "@/constants/enumLabels";
import { meetingParticipantService } from "@/services/meetingParticipantService";
import { VaiTro, type User, type VaiTro as VaiTroType } from "@/types";

const { Text } = Typography;

interface AddParticipantModalProps {
  open: boolean;
  meetingId: number;
  onClose: () => void;
}

// "Hỗ trợ điều hành" là quyền tạm thời Chủ trì gán cho người ĐANG tham dự (xem ParticipantsCard.tsx)
// — không phải lựa chọn khi mời người mới vào cuộc họp. Chủ trì/Thư ký cũng không: mỗi cuộc họp đúng một
// người mỗi vai, đổi người thì Chủ trì dùng "Giao vai" ở danh sách người tham dự.
const ADDABLE_ROLE_OPTIONS = Object.entries(VAI_TRO_LABEL)
  .filter(([value]) => value !== VaiTro.HO_TRO_DIEU_HANH && value !== VaiTro.CHU_TRI && value !== VaiTro.THU_KY)
  .map(([value, label]) => ({ value, label }));

/** Thêm NHIỀU người tham dự cùng lúc thay vì lặp lại mở modal cho từng người: gom vào 1 danh sách
 * chờ (staged) qua MultiUserSelect (tìm nhiều người có sẵn + mời email mới), chọn 1 vai trò chung
 * cho cả đợt, rồi xác nhận 1 lần. Tài khoản khách trong danh sách luôn nhận Thành viên bất kể vai
 * trò chọn chung (xem BE services/meetingParticipant.py::add_participant), vì họ không được giữ vai
 * trò cao hơn — không cần khoá cả ô chọn vai trò như trước (giờ danh sách có thể có cả khách lẫn
 * người thường muốn vai trò khác Thành viên trong cùng 1 đợt). */
export function AddParticipantModal({ open, meetingId, onClose }: AddParticipantModalProps) {
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();
  const [staged, setStaged] = useState<User[]>([]);
  const [role, setRole] = useState<VaiTroType>(VaiTro.THANH_VIEN);

  const hasGuest = staged.some((u) => u.is_guest);

  const handleAdd = (users: User[]) => {
    setStaged((prev) => {
      const existingIds = new Set(prev.map((u) => u.id));
      return [...prev, ...users.filter((u) => !existingIds.has(u.id))];
    });
  };

  const handleRemoveStaged = (userId: number) => {
    setStaged((prev) => prev.filter((u) => u.id !== userId));
  };

  const handleClose = () => {
    setStaged([]);
    setRole(VaiTro.THANH_VIEN);
    onClose();
  };

  const mutation = useMutation({
    mutationFn: async () => {
      const settled = await Promise.allSettled(
        staged.map((u) =>
          meetingParticipantService.add(meetingId, {
            user_id: u.id,
            role: u.is_guest ? VaiTro.THANH_VIEN : role,
          }),
        ),
      );
      const failedUsers = staged.filter((_, i) => settled[i].status === "rejected");
      return { succeededCount: staged.length - failedUsers.length, failedUsers };
    },
    onSuccess: ({ succeededCount, failedUsers }) => {
      if (succeededCount > 0) {
        messageApi.success(`Đã thêm ${succeededCount} người tham dự.`);
        queryClient.invalidateQueries({ queryKey: ["meeting-participants", meetingId] });
      }
      if (failedUsers.length > 0) {
        messageApi.error(
          `${failedUsers.length} người thêm thất bại (có thể đã có trong cuộc họp): ` +
            failedUsers.map((u) => u.ho_va_ten).join(", "),
        );
        // Giữ lại đúng những người thất bại để thử lại, bỏ những người đã thêm thành công.
        setStaged(failedUsers);
      } else {
        handleClose();
      }
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Thêm thất bại.");
    },
  });

  const handleSubmit = () => {
    if (staged.length === 0) {
      messageApi.error("Vui lòng chọn ít nhất 1 người.");
      return;
    }
    mutation.mutate();
  };

  return (
    <Modal
      title="Thêm người tham dự"
      open={open}
      onCancel={handleClose}
      onOk={handleSubmit}
      confirmLoading={mutation.isPending}
      okText={staged.length > 0 ? `Thêm (${staged.length})` : "Thêm"}
      cancelText="Huỷ"
      destroyOnHidden
    >
      <Text strong>Người dùng</Text>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 6, marginBottom: 12 }}>
        <div style={{ flex: "2 1 220px" }}>
          <MultiUserSelect allowInvite onAdd={handleAdd} />
        </div>
        <div style={{ flex: "1 1 180px" }}>
          <AddByDonViSelect onAdd={handleAdd} />
        </div>
      </div>

      {staged.length > 0 && (
        <List
          size="small"
          bordered
          style={{ marginBottom: 12 }}
          dataSource={staged}
          renderItem={(u) => (
            <List.Item
              actions={[
                <Button
                  key="remove"
                  type="text"
                  size="small"
                  icon={<CloseOutlined />}
                  onClick={() => handleRemoveStaged(u.id)}
                />,
              ]}
            >
              <List.Item.Meta
                avatar={<Avatar size="small">{u.ho_va_ten.charAt(0)}</Avatar>}
                title={
                  <Space size={6}>
                    <span>{u.ho_va_ten}</span>
                    {u.is_guest && <Tag color="orange">Khách</Tag>}
                  </Space>
                }
                description={<Text type="secondary">{u.email}</Text>}
              />
            </List.Item>
          )}
        />
      )}

      {hasGuest && (
        <Alert
          type="info"
          showIcon
          message="Tài khoản khách trong danh sách trên luôn được thêm với vai trò Thành viên, không theo vai trò chọn bên dưới."
          style={{ marginBottom: 16 }}
        />
      )}

      <Text strong>Vai trò (áp dụng cho người không phải khách)</Text>
      <Select
        style={{ width: "100%", marginTop: 6 }}
        value={role}
        onChange={setRole}
        options={ADDABLE_ROLE_OPTIONS}
        placeholder="Chọn vai trò..."
      />
    </Modal>
  );
}
