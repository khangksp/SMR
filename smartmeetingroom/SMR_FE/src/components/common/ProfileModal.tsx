import { MailOutlined, PhoneOutlined, TeamOutlined, UserOutlined } from "@ant-design/icons";
import { App, Alert, Avatar, Descriptions, Modal, Select } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";

import { ApiClientError } from "@/api/client";
import { BRAND_COLORS } from "@/constants/brand";
import { useAuth } from "@/hooks/useAuth";
import { authService } from "@/services/authService";
import { donViService } from "@/services/donViService";

interface ProfileModalProps {
  open: boolean;
  onClose: () => void;
}

export function ProfileModal({ open, onClose }: ProfileModalProps) {
  const { user, setUser } = useAuth();
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();

  const { data: donViList, isFetching: isDonViLoading } = useQuery({
    queryKey: ["don-vi"],
    queryFn: () => donViService.list(),
    enabled: open,
  });

  const updateDonViMutation = useMutation({
    mutationFn: (don_vi_id: number | null) => authService.updateMe({ don_vi_id }),
    onSuccess: (updated) => {
      setUser(updated);
      queryClient.invalidateQueries({ queryKey: ["users-search"] });
      messageApi.success("Đã cập nhật đơn vị.");
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Cập nhật đơn vị thất bại.");
    },
  });

  return (
    <Modal open={open} onCancel={onClose} onOk={onClose} title="Thông tin cá nhân" footer={null}>
      <div style={{ textAlign: "center", marginBottom: 24 }}>
        <Avatar size={72} icon={<UserOutlined />} style={{ backgroundColor: BRAND_COLORS.primary }} />
        <div style={{ marginTop: 12, fontSize: 16, fontWeight: 600 }}>{user?.ho_va_ten}</div>
        <div style={{ color: "rgba(0, 0, 0, 0.45)" }}>
          {user?.don_vi?.ten_don_vi || "Chưa cập nhật đơn vị"}
        </div>
      </div>

      {user?.is_guest && (
        <Alert
          type="warning"
          showIcon
          message="Tài khoản khách"
          description="Bạn chỉ có thể tham dự cuộc họp khi được mời, không tự tạo được cuộc họp."
          style={{ marginBottom: 16 }}
        />
      )}

      <Descriptions column={1} bordered size="small">
        <Descriptions.Item label={<><MailOutlined /> Email</>}>{user?.email}</Descriptions.Item>
        <Descriptions.Item label={<><PhoneOutlined /> Số điện thoại</>}>
          {user?.so_dien_thoai || "—"}
        </Descriptions.Item>
        <Descriptions.Item label={<><TeamOutlined /> Đơn vị</>}>
          <Select
            allowClear
            placeholder="Chọn đơn vị..."
            style={{ width: "100%" }}
            value={user?.don_vi_id ?? undefined}
            loading={isDonViLoading}
            disabled={updateDonViMutation.isPending}
            options={(donViList ?? []).map((d) => ({ value: d.id, label: d.ten_don_vi }))}
            onChange={(value) => updateDonViMutation.mutate(value ?? null)}
          />
        </Descriptions.Item>
        <Descriptions.Item label="Ngày tham gia">
          {user?.created_at ? dayjs(user.created_at).format("DD/MM/YYYY") : "—"}
        </Descriptions.Item>
      </Descriptions>
    </Modal>
  );
}
