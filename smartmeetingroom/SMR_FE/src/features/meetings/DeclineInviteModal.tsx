import { useEffect, useState } from "react";
import { Input, Modal, Typography } from "antd";

const { Text } = Typography;

/** Lý do hay gặp — bấm 1 cái là xong, khỏi gõ; vẫn sửa lại được trong ô bên dưới. */
const GOI_Y = ["Trùng lịch họp khác", "Đi công tác", "Nghỉ phép", "Bận việc đột xuất"];

interface DeclineInviteModalProps {
  open: boolean;
  /** Lý do đã khai trước đó (khi đổi lại lý do) — để sẵn trong ô cho khỏi gõ lại. */
  initialReason?: string | null;
  loading?: boolean;
  onCancel: () => void;
  onSubmit: (lyDo: string) => void;
}

/**
 * Từ chối lời mời thì phải nêu lý do. Bắt nhập ngay tại đây thay
 * vì để BE trả lỗi sau khi bấm — người dùng không phải bấm hai lần mới biết là cần lý do.
 */
export function DeclineInviteModal({
  open,
  initialReason,
  loading,
  onCancel,
  onSubmit,
}: DeclineInviteModalProps) {
  const [lyDo, setLyDo] = useState("");

  useEffect(() => {
    if (open) setLyDo(initialReason ?? "");
  }, [open, initialReason]);

  const trimmed = lyDo.trim();

  return (
    <Modal
      open={open}
      title="Khai báo vắng mặt"
      okText="Gửi"
      cancelText="Huỷ"
      okButtonProps={{ danger: true, disabled: !trimmed, loading }}
      onOk={() => onSubmit(trimmed)}
      onCancel={onCancel}
      destroyOnHidden
    >
      <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>
        Lý do sẽ hiện trong danh sách vắng mặt để Chủ trì và Thư ký nắm được.
      </Text>
      <div style={{ marginBottom: 8 }}>
        {GOI_Y.map((g) => (
          <Text
            key={g}
            style={{
              display: "inline-block",
              marginInlineEnd: 8,
              marginBottom: 8,
              padding: "2px 10px",
              border: `1px solid ${trimmed === g ? "#cf1322" : "#d9d9d9"}`,
              borderRadius: 999,
              cursor: "pointer",
              fontSize: 13,
              background: trimmed === g ? "#FFF1F0" : undefined,
              color: trimmed === g ? "#cf1322" : undefined,
            }}
            onClick={() => setLyDo(g)}
          >
            {g}
          </Text>
        ))}
      </div>
      {/* showCount vẽ số đếm NGOÀI ô nhập, không chừa chỗ thì nó đè lên hàng nút Huỷ/Gửi. */}
      <div style={{ marginBottom: 22 }}>
        <Input.TextArea
          autoFocus
          rows={3}
          maxLength={500}
          showCount
          value={lyDo}
          onChange={(e) => setLyDo(e.target.value)}
          placeholder="Nhập lý do vắng mặt…"
        />
      </div>
    </Modal>
  );
}
