import { useState } from "react";
import { ArrowLeftOutlined, LockOutlined } from "@ant-design/icons";
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Descriptions,
  Empty,
  Result,
  Row,
  Skeleton,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useNavigate, useParams } from "react-router-dom";

import { ApiClientError } from "@/api/client";
import { ROUTES } from "@/constants/routes";
import { PollBoard } from "@/features/opinionPolls/PollBoard";
import { PollFormModal } from "@/features/opinionPolls/PollFormModal";
import { useOpinionPoll, usePollResults } from "@/hooks/useOpinionPolls";
import { opinionPollService } from "@/services/opinionPollService";
import type { PollResults } from "@/types";
import { formatRemaining } from "@/utils/documentDeadline";

import { MyVoteTag, POLL_ROLE_LABEL, PollStatusTag } from "./OpinionPollListPage";

const { Title, Text, Paragraph } = Typography;
const FMT = "HH:mm DD/MM/YYYY";

/** Tình hình trả lời: ai đã / chưa trả lời, đại diện đơn vị nào, lúc gửi. Phiếu mật không có cột lựa chọn. */
function ResponsesCard({ results }: { results: PollResults }) {
  const others = results.cac_y_kien_khac ?? [];
  return (
    <Card title="Tình hình trả lời" style={{ marginBottom: 16 }}>
      {results.don_vi_khong_co_truong.length > 0 && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message={`Đơn vị chưa có trưởng nên không ai trả lời thay: ${results.don_vi_khong_co_truong.join(", ")}`}
        />
      )}
      <Table
        size="small"
        rowKey="user_id"
        pagination={false}
        dataSource={results.chi_tiet}
        locale={{ emptyText: "Chưa ai trả lời." }}
        scroll={{ x: 560 }}
        columns={[
          { title: "Người trả lời", dataIndex: "ho_va_ten" },
          {
            title: "Đơn vị",
            key: "dv",
            render: (_, c) =>
              c.dai_dien_don_vi.length ? (
                <Text>Đại diện: {c.dai_dien_don_vi.join(", ")}</Text>
              ) : (
                <Text type="secondary">{c.don_vi ?? "—"}</Text>
              ),
          },
          ...(results.an_danh
            ? []
            : [
                {
                  title: "Lựa chọn",
                  key: "lc",
                  render: (_: unknown, c: PollResults["chi_tiet"][number]) =>
                    c.lua_chon.join(", ") || <Text type="secondary">—</Text>,
                },
              ]),
          {
            title: "Lúc gửi",
            key: "at",
            width: 120,
            render: (_, c) => (c.submitted_at ? dayjs(c.submitted_at).format("HH:mm DD/MM") : "—"),
          },
        ]}
      />

      {results.chua_bau.length > 0 && (
        <>
          <Title level={5} style={{ marginTop: 18 }}>
            Chưa trả lời ({results.chua_bau.length})
          </Title>
          <Space size={6} wrap>
            {results.chua_bau.map((c) => (
              <Tag key={c.user_id}>
                {c.ho_va_ten}
                {c.dai_dien_don_vi.length ? ` (${c.dai_dien_don_vi.join(", ")})` : ""}
              </Tag>
            ))}
          </Space>
        </>
      )}

      {others.length > 0 && (
        <>
          <Title level={5} style={{ marginTop: 18 }}>
            Ý kiến khác (gửi trước khi đổi sang thêm lựa chọn)
          </Title>
          <Space orientation="vertical" size={8} style={{ width: "100%" }}>
            {others.map((c, i) => (
              <div key={i} style={{ background: "#fafafa", borderRadius: 8, padding: "8px 12px" }}>
                {c.ho_va_ten && <Text strong>{c.ho_va_ten}</Text>}
                <Paragraph style={{ margin: 0 }}>{c.noi_dung}</Paragraph>
              </div>
            ))}
          </Space>
        </>
      )}
    </Card>
  );
}

export function OpinionPollDetailPage() {
  const { id } = useParams();
  const pollId = Number(id);
  const navigate = useNavigate();
  const { message: messageApi, modal } = App.useApp();
  const queryClient = useQueryClient();
  const { data: poll, isLoading, isError, error } = useOpinionPoll(pollId);
  const { data: results } = usePollResults(pollId, !!poll?.xem_duoc_ket_qua);
  const [editOpen, setEditOpen] = useState(false);

  const isOwner = !!poll?.vai_tro_cua_toi.includes("NGUOI_TAO");

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["opinion-poll", pollId] });
    queryClient.invalidateQueries({ queryKey: ["opinion-polls"] });
  };
  const closeMutation = useMutation({
    mutationFn: () => opinionPollService.close(pollId),
    onSuccess: () => {
      messageApi.success("Đã đóng — không nhận thêm ý kiến.");
      refresh();
    },
    onError: (err) => messageApi.error(err instanceof ApiClientError ? err.message : "Thao tác thất bại."),
  });
  const deleteMutation = useMutation({
    mutationFn: () => opinionPollService.remove(pollId),
    onSuccess: () => {
      messageApi.success("Đã xoá.");
      queryClient.invalidateQueries({ queryKey: ["opinion-polls"] });
      navigate(ROUTES.OPINION_POLLS);
    },
    onError: (err) => messageApi.error(err instanceof ApiClientError ? err.message : "Xoá thất bại."),
  });

  if (isLoading) return <Skeleton active />;
  if (isError || !poll) {
    return (
      <Result
        status="403"
        title="Không mở được nội dung này"
        subTitle={error instanceof ApiClientError ? error.message : "Bạn không nằm trong danh sách của nội dung này."}
        extra={<Button onClick={() => navigate(ROUTES.OPINION_POLLS)}>Về danh sách</Button>}
      />
    );
  }

  const asked = poll.targets.filter((t) => t.vai_tro === "NGUOI_CHO_Y_KIEN");
  const followers = poll.targets.filter((t) => t.vai_tro === "NGUOI_THEO_DOI");

  return (
    <div>
      <Button type="link" icon={<ArrowLeftOutlined />} style={{ padding: 0 }} onClick={() => navigate(ROUTES.OPINION_POLLS)}>
        Danh sách lấy ý kiến
      </Button>
      <Space style={{ width: "100%", justifyContent: "space-between", margin: "8px 0 16px" }} align="start" wrap>
        <Space size={10} align="center" wrap>
          <Title level={4} style={{ margin: 0 }}>
            {poll.bi_mat && <LockOutlined style={{ marginRight: 8, color: "#8c8c8c" }} />}
            {poll.tieu_de}
          </Title>
          <PollStatusTag poll={poll} />
        </Space>
        {isOwner && (
          <Space wrap>
            <Button onClick={() => setEditOpen(true)}>Sửa</Button>
            {poll.dang_mo && (
              <Button
                onClick={() =>
                  modal.confirm({
                    title: "Đóng nội dung lấy ý kiến?",
                    content: "Đóng rồi sẽ không ai gửi hay sửa ý kiến được nữa.",
                    okText: "Đóng lấy ý kiến",
                    cancelText: "Huỷ",
                    onOk: () => closeMutation.mutateAsync(),
                  })
                }
              >
                Đóng lấy ý kiến
              </Button>
            )}
            <Button
              danger
              onClick={() =>
                modal.confirm({
                  title: "Xoá nội dung này?",
                  content: "Chỉ xoá được khi chưa ai gửi ý kiến. Đã có người gửi thì hãy Đóng.",
                  okText: "Xoá",
                  okButtonProps: { danger: true },
                  cancelText: "Huỷ",
                  onOk: () => deleteMutation.mutateAsync(),
                })
              }
            >
              Xoá
            </Button>
          </Space>
        )}
      </Space>

      <Row gutter={16}>
        <Col xs={24} lg={14}>
          <Card style={{ marginBottom: 16 }}>
            <Descriptions
              column={1}
              size="small"
              items={[
                { key: "c", label: "Người tạo", children: poll.creator?.ho_va_ten ?? "—" },
                {
                  key: "h",
                  label: "Hạn chót",
                  children: poll.han_chot ? (
                    <span>
                      {dayjs(poll.han_chot).format(FMT)}
                      {poll.dang_mo && <Text type="secondary"> · còn {formatRemaining(dayjs(poll.han_chot))}</Text>}
                    </span>
                  ) : (
                    "Không giới hạn"
                  ),
                },
                {
                  key: "f",
                  label: "Hình thức",
                  children: [
                    poll.cho_chon_nhieu ? "Chọn nhiều đáp án" : "Chọn một đáp án",
                    poll.cho_y_kien_khac ? "được thêm lựa chọn" : null,
                    poll.bi_mat ? "biểu quyết mật (ẩn người chọn)" : null,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                },
                {
                  key: "r",
                  label: "Tư cách của bạn",
                  children: (
                    <Space size={4} wrap>
                      {poll.vai_tro_cua_toi.map((r) => (
                        <Tag key={r} style={{ marginInlineEnd: 0 }}>
                          {POLL_ROLE_LABEL[r]}
                        </Tag>
                      ))}
                      {poll.duoc_bau && <MyVoteTag poll={poll} />}
                    </Space>
                  ),
                },
              ]}
            />
            {poll.noi_dung && <Paragraph style={{ marginTop: 12, whiteSpace: "pre-wrap", marginBottom: 0 }}>{poll.noi_dung}</Paragraph>}
          </Card>

          <PollBoard poll={poll} results={results} />

          {/* Người được hỏi chỉ thấy bảng này sau khi đã trả lời (giống thanh %) */}
          {results && (!poll.duoc_bau || poll.phieu_cua_toi?.trang_thai === "DA_GUI" || !poll.dang_mo) && (
            <ResponsesCard results={results} />
          )}
        </Col>

        <Col xs={24} lg={10}>
          <Card title={`Được xin ý kiến (${asked.length})`} style={{ marginBottom: 16 }}>
            {asked.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <Space orientation="vertical" size={8} style={{ width: "100%" }}>
                {asked.map((t) =>
                  t.user ? (
                    <div key={t.id}>
                      <Text strong>{t.user.ho_va_ten}</Text>
                      <Text type="secondary" style={{ fontSize: 12.5 }}>
                        {" "}
                        · {t.user.email}
                      </Text>
                    </div>
                  ) : (
                    <div key={t.id}>
                      <Text strong>{t.don_vi?.ten_don_vi}</Text>
                      <Text type={t.don_vi?.truong_don_vi ? "secondary" : "warning"} style={{ fontSize: 12.5 }}>
                        {" "}
                        · {t.don_vi?.truong_don_vi ? `trưởng: ${t.don_vi.truong_don_vi.ho_va_ten}` : "chưa có trưởng đơn vị"}
                      </Text>
                    </div>
                  ),
                )}
              </Space>
            )}
          </Card>
          {followers.length > 0 && (
            <Card title={`Người theo dõi (${followers.length})`}>
              <Space size={6} wrap>
                {followers.map((t) => (
                  <Tag key={t.id}>{t.user?.ho_va_ten}</Tag>
                ))}
              </Space>
            </Card>
          )}
        </Col>
      </Row>

      {isOwner && <PollFormModal open={editOpen} poll={poll} onClose={() => setEditOpen(false)} />}
    </div>
  );
}
