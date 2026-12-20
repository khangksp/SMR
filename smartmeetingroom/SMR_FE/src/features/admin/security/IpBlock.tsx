import { useState } from "react";
import { StopOutlined } from "@ant-design/icons";
import { Button, Input, Popconfirm, Select, Tag, Tooltip, Typography } from "antd";

import { BAN_DURATIONS, useIpBlockActions } from "@/features/admin/security/ipActions";
import type { IpState } from "@/services/adminService";

const { Text } = Typography;

interface Props {
  ip: string | null | undefined;
  /** Không có = chưa biết (chỉ hiện IP, không có nút) */
  state?: IpState;
  /** Bấm vào IP (vd lọc theo IP này) */
  onPick?: (ip: string) => void;
}

/** IP + nút Chặn / Gỡ chặn ngay tại chỗ. Không cho chặn IP mình đang dùng hay IP miễn chặn. */
export function IpBlock({ ip, state, onPick }: Props) {
  const { ban, unban } = useIpBlockActions();
  const [hours, setHours] = useState(168);
  const [reason, setReason] = useState("");
  if (!ip) return <Text type="secondary">—</Text>;

  const ipText = onPick ? (
    <Tooltip title="Xem mọi hoạt động của IP này">
      <Typography.Link onClick={() => onPick(ip)} style={{ fontVariantNumeric: "tabular-nums", wordBreak: "break-all" }}>
        {ip}
      </Typography.Link>
    </Tooltip>
  ) : (
    <Text style={{ fontVariantNumeric: "tabular-nums", wordBreak: "break-all" }}>{ip}</Text>
  );

  let action = null;
  if (state === "self")
    action = (
      <Tooltip title="Máy bạn đang dùng — không tự chặn được">
        <Tag style={{ marginInlineEnd: 0 }}>máy bạn</Tag>
      </Tooltip>
    );
  else if (state === "protected")
    action = (
      <Tooltip title="Nằm trong danh sách miễn chặn của máy chủ (mạng nội bộ / IP chung của trường)">
        <Tag style={{ marginInlineEnd: 0 }}>miễn chặn</Tag>
      </Tooltip>
    );
  else if (state === "banned")
    action = (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
        <Tag color="red" style={{ marginInlineEnd: 0 }}>
          đang chặn
        </Tag>
        <Popconfirm title={`Gỡ chặn ${ip}?`} okText="Gỡ chặn" cancelText="Thôi" onConfirm={() => unban.mutateAsync(ip).catch(() => undefined)}>
          <Button size="small" type="link" style={{ paddingInline: 2 }} loading={unban.isPending && unban.variables === ip}>
            Gỡ chặn
          </Button>
        </Popconfirm>
      </span>
    );
  else if (state === "ok")
    action = (
      <Popconfirm
        title={`Chặn ${ip}?`}
        description={
          <div style={{ display: "grid", gap: 6, width: 230, marginTop: 4 }}>
            <Select size="small" value={hours} onChange={setHours} options={BAN_DURATIONS} aria-label="Chặn trong" />
            <Input
              size="small"
              maxLength={200}
              placeholder="Lý do (không bắt buộc)"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
        }
        okText="Chặn"
        okButtonProps={{ danger: true }}
        cancelText="Thôi"
        icon={<StopOutlined style={{ color: "#cf1322" }} />}
        onConfirm={() =>
          ban
            .mutateAsync({ ip, hours, reason: reason.trim() || "Quản trị viên chặn từ trang Hoạt động" })
            .then(() => setReason(""))
            .catch(() => undefined)
        }
      >
        <Button size="small" danger type="text" icon={<StopOutlined />} loading={ban.isPending && ban.variables?.ip === ip}>
          Chặn
        </Button>
      </Popconfirm>
    );

  return (
    <span style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: "2px 6px", minWidth: 0 }}>
      {ipText}
      {action}
    </span>
  );
}
