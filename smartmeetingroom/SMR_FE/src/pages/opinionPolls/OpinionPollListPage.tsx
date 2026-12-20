import { useMemo, useState } from "react";
import { LockOutlined, PlusOutlined } from "@ant-design/icons";
import { Button, Card, Empty, Segmented, Space, Table, Tag, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";
import { useNavigate } from "react-router-dom";

import { ROUTES } from "@/constants/routes";
import { PollFormModal } from "@/features/opinionPolls/PollFormModal";
import { useAuth } from "@/hooks/useAuth";
import { needsMyAnswer, useOpinionPolls } from "@/hooks/useOpinionPolls";
import type { OpinionPollListItem, PollRole } from "@/types";
import { formatRemaining } from "@/utils/documentDeadline";

const { Title, Text } = Typography;

export const POLL_ROLE_LABEL: Record<PollRole, string> = {
  NGUOI_TAO: "Người tạo",
  NGUOI_CHO_Y_KIEN: "Cho ý kiến",
  NGUOI_THEO_DOI: "Theo dõi",
};

export function PollStatusTag({ poll }: { poll: Pick<OpinionPollListItem, "dang_mo" | "trang_thai"> }) {
  if (poll.dang_mo) return <Tag color="green">Đang mở</Tag>;
  return <Tag>{poll.trang_thai === "DA_DONG" ? "Đã đóng" : "Quá hạn"}</Tag>;
}

export function MyVoteTag({ poll }: { poll: OpinionPollListItem }) {
  if (!poll.duoc_bau) return <Text type="secondary">—</Text>;
  const v = poll.phieu_cua_toi;
  if (v?.trang_thai === "DA_GUI") return <Tag color="green">Đã gửi</Tag>;
  if (v?.trang_thai === "NHAP") return <Tag color="gold">Bản nháp, chưa gửi</Tag>;
  return poll.dang_mo ? <Tag color="orange">Chưa trả lời</Tag> : <Tag>Không trả lời</Tag>;
}

type View = "todo" | "all" | "mine";

/** Lấy ý kiến / biểu quyết NGOÀI cuộc họp — mọi nội dung mình tạo, được hỏi hoặc được theo dõi. */
export function OpinionPollListPage() {
  const { data: polls, isLoading } = useOpinionPolls();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [createOpen, setCreateOpen] = useState(false);

  const todo = useMemo(() => (polls ?? []).filter(needsMyAnswer), [polls]);
  const [view, setView] = useState<View | null>(null);
  // Mặc định mở thẳng tab "Cần tôi trả lời" nếu có việc, không thì "Tất cả".
  const effectiveView: View = view ?? (todo.length ? "todo" : "all");

  const rows = useMemo(() => {
    const all = polls ?? [];
    if (effectiveView === "todo") return todo;
    if (effectiveView === "mine") return all.filter((p) => p.created_by === user?.id);
    return all;
  }, [polls, todo, effectiveView, user?.id]);

  const columns: ColumnsType<OpinionPollListItem> = [
    {
      title: "Nội dung",
      key: "tieu_de",
      render: (_, p) => (
        <Space orientation="vertical" size={0}>
          <Text strong>
            {p.bi_mat && <LockOutlined style={{ marginRight: 6, color: "#8c8c8c" }} />}
            {p.tieu_de}
          </Text>
          <Text type="secondary" style={{ fontSize: 12.5 }}>
            {p.creator?.ho_va_ten ?? "—"} · {dayjs(p.created_at).format("DD/MM/YYYY")}
          </Text>
        </Space>
      ),
    },
    {
      title: "Hạn chót",
      key: "han_chot",
      width: 190,
      render: (_, p) =>
        p.han_chot ? (
          <Space orientation="vertical" size={0}>
            <Text>{dayjs(p.han_chot).format("HH:mm DD/MM/YYYY")}</Text>
            {p.dang_mo && (
              <Text type="secondary" style={{ fontSize: 12.5 }}>
                còn {formatRemaining(dayjs(p.han_chot))}
              </Text>
            )}
          </Space>
        ) : (
          <Text type="secondary">Không giới hạn</Text>
        ),
    },
    { title: "Trạng thái", key: "status", width: 110, render: (_, p) => <PollStatusTag poll={p} /> },
    {
      title: "Tư cách của tôi",
      key: "roles",
      width: 190,
      render: (_, p) => (
        <Space size={4} wrap>
          {p.vai_tro_cua_toi.map((r) => (
            <Tag key={r} style={{ marginInlineEnd: 0 }}>
              {POLL_ROLE_LABEL[r]}
            </Tag>
          ))}
        </Space>
      ),
    },
    { title: "Phiếu của tôi", key: "vote", width: 150, render: (_, p) => <MyVoteTag poll={p} /> },
  ];

  return (
    <div>
      <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 16 }} wrap>
        <Title level={4} style={{ margin: 0 }}>
          Lấy ý kiến
        </Title>
        {!user?.is_guest && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
            Tạo nội dung lấy ý kiến
          </Button>
        )}
      </Space>

      <Card
        title={
          <Segmented<View>
            value={effectiveView}
            onChange={setView}
            options={[
              { label: `Cần tôi trả lời${todo.length ? ` (${todo.length})` : ""}`, value: "todo" },
              { label: "Tất cả", value: "all" },
              { label: "Tôi tạo", value: "mine" },
            ]}
          />
        }
      >
        <Table<OpinionPollListItem>
          rowKey="id"
          loading={isLoading}
          dataSource={rows}
          columns={columns}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          onRow={(p) => ({ onClick: () => navigate(ROUTES.OPINION_POLL_DETAIL(p.id)), style: { cursor: "pointer" } })}
          locale={{
            emptyText: (
              <Empty
                description={
                  effectiveView === "todo" ? "Không có nội dung nào đang chờ bạn cho ý kiến." : "Chưa có nội dung lấy ý kiến nào."
                }
              />
            ),
          }}
          scroll={{ x: 800 }}
        />
      </Card>

      <PollFormModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(id) => navigate(ROUTES.OPINION_POLL_DETAIL(id))}
      />
    </div>
  );
}
