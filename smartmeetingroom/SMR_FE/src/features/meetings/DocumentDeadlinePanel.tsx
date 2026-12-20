import { useState } from "react";
import { ClockCircleOutlined, FieldTimeOutlined, HistoryOutlined } from "@ant-design/icons";
import { Alert, Button, Col, Collapse, Row, Space, Tag, Typography } from "antd";
import dayjs from "dayjs";

import { useDocumentDeadlines } from "@/hooks/useDocumentDeadlines";
import { useNow } from "@/hooks/useNow";
import { TrangThaiCuocHop, type Meeting } from "@/types";
import { documentWindow, formatRemaining } from "@/utils/documentDeadline";

import { ExtendDeadlineModal } from "./ExtendDeadlineModal";

const { Text } = Typography;

const FMT = "HH:mm DD/MM/YYYY";

function Milestone({
  label,
  at,
  open,
  now,
  closedText,
}: {
  label: string;
  at: dayjs.Dayjs | null;
  open: boolean;
  now: dayjs.Dayjs;
  closedText: string;
}) {
  return (
    <Space orientation="vertical" size={2}>
      <Text type="secondary" style={{ fontSize: 12 }}>
        {label}
      </Text>
      <Text strong>{at ? at.format(FMT) : "Không giới hạn"}</Text>
      {at &&
        (open ? (
          <Tag color="processing" icon={<ClockCircleOutlined />} style={{ marginInlineEnd: 0 }}>
            Còn {formatRemaining(at, now)}
          </Tag>
        ) : (
          <Tag style={{ marginInlineEnd: 0 }}>{closedText}</Tag>
        ))}
    </Space>
  );
}

/**
 * Khung thời gian tài liệu trước giờ họp (yêu cầu của CBHD): hạn nộp → hạn duyệt → giờ họp, còn bao
 * lâu, cảnh báo khi quá hạn duyệt mà tài liệu chưa chốt, nút "Gia hạn" + lịch sử gia hạn cho Chủ trì.
 */
export function DocumentDeadlinePanel({ meeting, isChair }: { meeting: Meeting; isChair: boolean }) {
  const now = useNow();
  const { data } = useDocumentDeadlines(meeting.id);
  const [extendOpen, setExtendOpen] = useState(false);

  const { submitDeadline, reviewDeadline, submitOpen, reviewOpen } = documentWindow(meeting, now);
  const start = dayjs(meeting.thoi_gian_bat_dau);
  const notStarted =
    meeting.trang_thai === TrangThaiCuocHop.DANG_CHUAN_BI_TAI_LIEU ||
    meeting.trang_thai === TrangThaiCuocHop.DA_LEN_LICH;
  const stillPreparing = meeting.trang_thai === TrangThaiCuocHop.DANG_CHUAN_BI_TAI_LIEU;
  const history = data?.lich_su ?? [];

  return (
    <div
      style={{
        padding: "12px 16px",
        marginBottom: 16,
        background: "#fafafa",
        border: "1px solid #f0f0f0",
        borderRadius: 10,
      }}
    >
      <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 10 }} wrap>
        <Space size={6}>
          <FieldTimeOutlined />
          <Text strong>Thời hạn tài liệu</Text>
        </Space>
        {isChair && notStarted && (
          <Button size="small" onClick={() => setExtendOpen(true)}>
            {submitDeadline ? "Gia hạn" : "Đặt hạn"}
          </Button>
        )}
      </Space>

      <Row gutter={[16, 12]}>
        <Col xs={24} sm={8}>
          <Milestone
            label="Hạn nộp tài liệu"
            at={submitDeadline}
            open={submitOpen}
            now={now}
            closedText="Đã hết hạn nộp"
          />
        </Col>
        <Col xs={24} sm={8}>
          <Milestone
            label="Hạn duyệt, chốt tài liệu"
            at={reviewDeadline}
            open={reviewOpen}
            now={now}
            closedText="Đã hết hạn duyệt"
          />
        </Col>
        <Col xs={24} sm={8}>
          <Space orientation="vertical" size={2}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              Giờ họp
            </Text>
            <Text strong>{start.format(FMT)}</Text>
          </Space>
        </Col>
      </Row>

      {stillPreparing && !reviewOpen && (
        <Alert
          style={{ marginTop: 12 }}
          type="error"
          showIcon
          message="Đã quá hạn duyệt nhưng tài liệu chưa chốt xong"
          description={
            isChair
              ? "Cuộc họp chưa thể bắt đầu. Bấm \"Gia hạn\" và ghi lý do để tiếp tục duyệt."
              : "Cuộc họp chưa thể bắt đầu cho tới khi Chủ trì gia hạn và chốt toàn bộ tài liệu."
          }
        />
      )}
      {stillPreparing && reviewOpen && !submitOpen && (
        <Alert
          style={{ marginTop: 12 }}
          type="info"
          showIcon
          message="Đã hết hạn nộp tài liệu mới"
          description={`Các tài liệu đã nộp vẫn được duyệt, góp ý, chốt tới ${reviewDeadline?.format(FMT)}.`}
        />
      )}

      {history.length > 0 && (
        <Collapse
          size="small"
          ghost
          style={{ marginTop: 8, marginInline: -16, marginBottom: -12 }}
          items={[
            {
              key: "history",
              label: (
                <Space size={6}>
                  <HistoryOutlined />
                  <Text>Lịch sử gia hạn ({history.length})</Text>
                </Space>
              ),
              children: (
                <Space orientation="vertical" size={10} style={{ width: "100%" }}>
                  {history.map((h) => (
                    <div key={h.id}>
                      <Text strong>{h.nguoi_gia_han ?? "Chủ trì"}</Text>
                      <Text type="secondary"> · {dayjs(h.created_at).format(FMT)}</Text>
                      {!h.han_nop_moi && !h.han_duyet_moi ? (
                        <div>
                          <Text strong>Bỏ giới hạn thời gian tài liệu</Text>
                        </div>
                      ) : (
                      <div>
                        <Text type="secondary">Hạn nộp: </Text>
                        {h.han_nop_cu ? dayjs(h.han_nop_cu).format(FMT) : "—"} →{" "}
                        <Text strong>{h.han_nop_moi ? dayjs(h.han_nop_moi).format(FMT) : "—"}</Text>
                        <Text type="secondary"> · Hạn duyệt: </Text>
                        {h.han_duyet_cu ? dayjs(h.han_duyet_cu).format(FMT) : "—"} →{" "}
                        <Text strong>{h.han_duyet_moi ? dayjs(h.han_duyet_moi).format(FMT) : "—"}</Text>
                      </div>
                      )}
                      <div>
                        <Text type="secondary">Lý do: </Text>
                        {h.ly_do}
                      </div>
                    </div>
                  ))}
                </Space>
              ),
            },
          ]}
        />
      )}

      <ExtendDeadlineModal open={extendOpen} meeting={meeting} onClose={() => setExtendOpen(false)} />
    </div>
  );
}
