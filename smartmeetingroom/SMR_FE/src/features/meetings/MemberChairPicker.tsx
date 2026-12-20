import { CloseOutlined, EditFilled, EditOutlined, StarFilled, StarOutlined } from "@ant-design/icons";
import { Avatar, Button, Empty, List, Space, Tag, Tooltip, Typography } from "antd";

import { AddByDonViSelect } from "@/components/common/AddByDonViSelect";
import { MultiUserSelect } from "@/components/common/MultiUserSelect";
import type { User } from "@/types";

const { Text } = Typography;

interface MemberChairPickerProps {
  members: User[];
  chairId: number | null;
  /** null = người tạo cuộc họp giữ vai Thư ký (mặc định). */
  secretaryId: number | null;
  onChangeMembers: (members: User[]) => void;
  onChangeChair: (chairId: number | null) => void;
  onChangeSecretary: (secretaryId: number | null) => void;
}

/** Gộp chọn "Thành viên tham dự" + chỉ định Chủ trì/Thư ký vào 1 khối duy nhất: cả hai về bản chất
 * cũng là người tham dự, không cần ô chọn riêng — chỉ cần bấm sao (Chủ trì) hoặc bút (Thư ký) cạnh
 * 1 người trong danh sách thành viên đã chọn. Không bấm bút thì người tạo giữ vai Thư ký như cũ.
 * Hỗ trợ thêm nhiều người/nhiều email mời cùng lúc (MultiUserSelect) hoặc thêm nhanh cả 1 đơn vị
 * (AddByDonViSelect — chọn đơn vị → tự thêm hết người thuộc đơn vị đó). */
export function MemberChairPicker({
  members,
  chairId,
  secretaryId,
  onChangeMembers,
  onChangeChair,
  onChangeSecretary,
}: MemberChairPickerProps) {
  const addMembers = (toAdd: User[]) => {
    const existingIds = new Set(members.map((m) => m.id));
    const newOnes = toAdd.filter((u) => !existingIds.has(u.id));
    if (newOnes.length > 0) {
      onChangeMembers([...members, ...newOnes]);
    }
  };

  const handleRemove = (userId: number) => {
    onChangeMembers(members.filter((m) => m.id !== userId));
    if (chairId === userId) {
      onChangeChair(null);
    }
    if (secretaryId === userId) {
      onChangeSecretary(null);
    }
  };

  const handleToggleChair = (userId: number) => {
    onChangeChair(chairId === userId ? null : userId);
  };

  const handleToggleSecretary = (userId: number) => {
    onChangeSecretary(secretaryId === userId ? null : userId);
  };

  return (
    <div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
        <div style={{ flex: "2 1 260px" }}>
          <MultiUserSelect allowInvite onAdd={addMembers} />
        </div>
        <div style={{ flex: "1 1 200px" }}>
          <AddByDonViSelect onAdd={addMembers} />
        </div>
      </div>

      {members.length === 0 ? (
        <Empty description="Chưa có thành viên nào." image={Empty.PRESENTED_IMAGE_SIMPLE} />
      ) : (
        <List
          size="small"
          bordered
          dataSource={members}
          renderItem={(m) => {
            const isChair = m.id === chairId;
            const isSecretary = m.id === secretaryId;
            return (
              <List.Item
                actions={[
                  <Tooltip
                    key="secretary"
                    title={
                      m.is_guest
                        ? "Tài khoản khách không thể làm thư ký"
                        : isSecretary
                          ? "Bỏ chỉ định thư ký (bạn sẽ làm thư ký)"
                          : "Chỉ định làm thư ký thay bạn"
                    }
                  >
                    <Button
                      type="text"
                      size="small"
                      disabled={m.is_guest}
                      icon={
                        isSecretary ? <EditFilled style={{ color: "#1677ff" }} /> : <EditOutlined />
                      }
                      onClick={() => handleToggleSecretary(m.id)}
                    />
                  </Tooltip>,
                  <Tooltip
                    key="star"
                    title={
                      m.is_guest
                        ? "Tài khoản khách không thể làm chủ trì"
                        : isChair
                          ? "Bỏ chỉ định chủ trì"
                          : "Chỉ định làm chủ trì"
                    }
                  >
                    <Button
                      type="text"
                      size="small"
                      disabled={m.is_guest}
                      icon={
                        isChair ? (
                          <StarFilled style={{ color: "#faad14" }} />
                        ) : (
                          <StarOutlined />
                        )
                      }
                      onClick={() => handleToggleChair(m.id)}
                    />
                  </Tooltip>,
                  <Button
                    key="remove"
                    type="text"
                    size="small"
                    icon={<CloseOutlined />}
                    onClick={() => handleRemove(m.id)}
                  />,
                ]}
              >
                <List.Item.Meta
                  avatar={<Avatar size="small">{m.ho_va_ten.charAt(0)}</Avatar>}
                  title={
                    <Space size={6}>
                      <span>{m.ho_va_ten}</span>
                      {isChair && <Tag color="gold">Chủ trì</Tag>}
                      {isSecretary && <Tag color="blue">Thư ký</Tag>}
                      {m.is_guest && <Tag color="orange">Khách</Tag>}
                    </Space>
                  }
                  description={<Text type="secondary">{m.email}</Text>}
                />
              </List.Item>
            );
          }}
        />
      )}
    </div>
  );
}
