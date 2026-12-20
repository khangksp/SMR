import { useState } from "react";
import { PaperClipOutlined, SendOutlined } from "@ant-design/icons";
import { App, Avatar, Button, Card, Empty, Input, List, Select, Skeleton, Space, Typography } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";

import { ApiClientError } from "@/api/client";
import { useDocuments } from "@/hooks/useDocuments";
import { useOpinions } from "@/hooks/useOpinions";
import { documentService } from "@/services/documentService";
import { opinionService } from "@/services/opinionService";
import type { Opinion } from "@/types";

const { TextArea } = Input;
const { Text } = Typography;

interface OpinionsTabProps {
  meetingId: number;
}

export function OpinionsTab({ meetingId }: OpinionsTabProps) {
  const { data: opinions, isLoading } = useOpinions(meetingId);
  const { data: documents } = useDocuments(meetingId);
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();

  const [content, setContent] = useState("");
  const [documentId, setDocumentId] = useState<number | undefined>();

  const createMutation = useMutation({
    mutationFn: () => opinionService.create(meetingId, { noi_dung: content.trim(), document_id: documentId }),
    onSuccess: () => {
      messageApi.success("Đã gửi ý kiến.");
      setContent("");
      setDocumentId(undefined);
      queryClient.invalidateQueries({ queryKey: ["opinions", meetingId] });
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Gửi ý kiến thất bại.");
    },
  });

  const attachedDoc = (opinion: Opinion) =>
    documents?.find((d) => d.id === opinion.document_id);

  return (
    <div>
      <Card title="Gửi ý kiến" style={{ marginBottom: 16 }}>
        <Space orientation="vertical" style={{ width: "100%" }}>
          <TextArea
            rows={3}
            placeholder="Nhập nội dung ý kiến của bạn..."
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
          <Space wrap style={{ width: "100%", justifyContent: "space-between" }}>
            <Select
              allowClear
              placeholder="Đính kèm tài liệu (tuỳ chọn)"
              style={{ minWidth: 260 }}
              value={documentId}
              onChange={setDocumentId}
              options={(documents ?? []).map((d) => ({ value: d.id, label: d.tieu_de }))}
            />
            <Button
              type="primary"
              icon={<SendOutlined />}
              loading={createMutation.isPending}
              disabled={!content.trim()}
              onClick={() => createMutation.mutate()}
            >
              Gửi
            </Button>
          </Space>
        </Space>
      </Card>

      <Card title="Ý kiến thành viên">
        {isLoading ? (
          <Skeleton active />
        ) : !opinions || opinions.length === 0 ? (
          <Empty description="Chưa có ý kiến nào." />
        ) : (
          <List
            dataSource={opinions}
            renderItem={(opinion) => {
              const doc = attachedDoc(opinion);
              return (
                <List.Item>
                  <List.Item.Meta
                    avatar={<Avatar>{(opinion.user?.ho_va_ten ?? "?").charAt(0)}</Avatar>}
                    title={
                      <Space>
                        {opinion.user?.ho_va_ten ?? `User #${opinion.user_id}`}
                        <Text type="secondary" style={{ fontWeight: 400, fontSize: 12 }}>
                          {dayjs(opinion.created_at).format("DD/MM/YYYY HH:mm")}
                        </Text>
                      </Space>
                    }
                    description={
                      <>
                        <div style={{ whiteSpace: "pre-wrap" }}>{opinion.noi_dung}</div>
                        {doc && (
                          <Button
                            type="link"
                            size="small"
                            icon={<PaperClipOutlined />}
                            style={{ paddingLeft: 0 }}
                            onClick={() => documentService.downloadFile(meetingId, doc.id, doc.tieu_de)}
                          >
                            {doc.tieu_de}
                          </Button>
                        )}
                      </>
                    }
                  />
                </List.Item>
              );
            }}
          />
        )}
      </Card>
    </div>
  );
}
