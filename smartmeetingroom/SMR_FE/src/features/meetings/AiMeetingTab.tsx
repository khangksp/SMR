import { useState } from "react";
import {
  CloudSyncOutlined,
  EditOutlined,
  FileTextOutlined,
  ReloadOutlined,
  RobotOutlined,
} from "@ant-design/icons";
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Descriptions,
  Empty,
  Input,
  List,
  Modal,
  Row,
  Skeleton,
  Space,
  Statistic,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Link } from "react-router-dom";

import { ApiClientError } from "@/api/client";
import { ROUTES } from "@/constants/routes";
import { STT_TAG } from "@/constants/sttStatus";
import { useAiMeetingStatus } from "@/hooks/useAiMeeting";
import { useMeeting } from "@/hooks/useMeeting";
import { useMeetingMinutes } from "@/hooks/useMeetingMinutes";
import { useMyMeetingRoles } from "@/hooks/useMyMeetingRoles";
import { useRecordings } from "@/hooks/useRecordings";
import { aiMeetingService } from "@/services/aiMeetingService";
import { meetingService } from "@/services/meetingService";
import { formatDuration, recordingFileName } from "@/utils/recording";
import { TrangThaiBienBan, TrangThaiCuocHop, VaiTro } from "@/types";
import type { MeetingRecording } from "@/types";

const { Text, Paragraph } = Typography;

const errMsg = (err: unknown, fallback: string) => (err instanceof ApiClientError ? err.message : fallback);

interface AiMeetingTabProps {
  meetingId: number;
}

/**
 * Tab "AI Meeting": mỗi bản ghi âm được gửi như 1 lượt nói của người ghi → transcript; Thư ký lấy
 * transcript + biên bản .docx đổ thẳng vào dự thảo biên bản. Giao việc làm ở trang soạn biên bản.
 */
export function AiMeetingTab({ meetingId }: AiMeetingTabProps) {
  const { message: messageApi, modal } = App.useApp();
  const queryClient = useQueryClient();
  const { data: meeting } = useMeeting(meetingId);
  const { hasRole } = useMyMeetingRoles(meetingId);
  const isSecretary = hasRole(VaiTro.THU_KY);
  const canManage = hasRole(VaiTro.THU_KY, VaiTro.CHU_TRI);
  const { data: status, isLoading: statusLoading, refetch: refetchStatus } = useAiMeetingStatus(meetingId);
  const { data: recordings, isLoading: recordingsLoading } = useRecordings(meetingId);
  const { data: minutesFull } = useMeetingMinutes(meetingId);
  const minutes = minutesFull?.minutes ?? null;

  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [transcriptText, setTranscriptText] = useState<string | null>(null);
  const [idEditing, setIdEditing] = useState(false);
  const [idDraft, setIdDraft] = useState("");

  const canEditId =
    isSecretary &&
    !!meeting &&
    meeting.trang_thai !== TrangThaiCuocHop.DA_KET_THUC &&
    meeting.trang_thai !== TrangThaiCuocHop.DA_HUY;
  const minutesEditable = !minutes || minutes.trang_thai === TrangThaiBienBan.DU_THAO;

  const idMutation = useMutation({
    mutationFn: (value: string) => meetingService.update(meetingId, { ai_meeting_id: value.trim() }),
    onSuccess: () => {
      messageApi.success("Đã cập nhật mã sự kiện AI.");
      setIdEditing(false);
      queryClient.invalidateQueries({ queryKey: ["meeting", meetingId] });
      queryClient.invalidateQueries({ queryKey: ["ai-status", meetingId] });
    },
    onError: (err) => messageApi.error(errMsg(err, "Không cập nhật được mã sự kiện.")),
  });

  const transcriptMutation = useMutation({
    mutationFn: () => aiMeetingService.transcript(meetingId),
    onSuccess: (data) => {
      setTranscriptText(data.text);
      setTranscriptOpen(true);
    },
    onError: (err) => messageApi.error(errMsg(err, "Không lấy được transcript.")),
  });

  const draftMutation = useMutation({
    mutationFn: () => aiMeetingService.createMinutesDraft(meetingId),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["minutes", meetingId] });
      if (data.ai_docx_error) {
        messageApi.warning(`Đã đổ transcript vào dự thảo, nhưng không lấy được file .docx: ${data.ai_docx_error}`);
      } else {
        messageApi.success("Đã tạo dự thảo biên bản từ AI (transcript + file .docx). Kiểm tra lại ở tab Biên bản.");
      }
    },
    onError: (err) => messageApi.error(errMsg(err, "Không tạo được dự thảo từ AI.")),
  });

  const retranscribeMutation = useMutation({
    mutationFn: (recordingId: number) => aiMeetingService.retranscribe(meetingId, recordingId),
    onSuccess: () => {
      messageApi.success("Đã gửi lại bản ghi cho AI Meeting.");
      queryClient.invalidateQueries({ queryKey: ["recordings", meetingId] });
    },
    onError: (err) => messageApi.error(errMsg(err, "Không gửi lại được.")),
  });

  const confirmDraft = () => {
    modal.confirm({
      title: minutes ? "Ghi đè dự thảo biên bản hiện tại?" : "Tạo dự thảo biên bản từ AI?",
      content:
        "Hệ thống lấy transcript đã hiệu đính và biên bản .docx do AI Meeting soạn đổ vào phần " +
        '"Nội dung chính" + file đính kèm của dự thảo. Bạn vẫn chỉnh sửa được trước khi gửi Chủ trì duyệt. ' +
        "Cuộc họp ngắn mất khoảng một phút, cuộc họp dài có thể mất vài phút.",
      okText: "Tạo dự thảo",
      cancelText: "Huỷ",
      onOk: () => draftMutation.mutateAsync().then(() => undefined),
    });
  };

  if (statusLoading) return <Skeleton active />;

  if (status && !status.enabled) {
    return (
      <Alert
        type="info"
        showIcon
        message="Tích hợp AI Meeting đang tắt"
        description="Cấu hình AI_MEETING_STT_URL ở máy chủ để bật chuyển giọng nói thành văn bản và biên bản AI."
      />
    );
  }

  const sttMeeting = status?.stt_meeting ?? null;
  const counts = status?.recording_counts ?? {};
  const doneCount = counts.HOAN_THANH ?? 0;

  return (
    <Space orientation="vertical" size={16} style={{ width: "100%" }}>
      {/* ---- Kết nối */}
      <Card
        title={
          <Space>
            <RobotOutlined /> Kết nối AI Meeting
          </Space>
        }
        extra={
          <Button size="small" icon={<ReloadOutlined />} onClick={() => refetchStatus()}>
            Làm mới
          </Button>
        }
      >
        {status?.stt_error && (
          <Alert type="warning" showIcon message="Không tới được AI Meeting" description={status.stt_error} style={{ marginBottom: 12 }} />
        )}
        <Row gutter={[16, 16]}>
          <Col xs={24} md={10}>
            <Descriptions size="small" column={1} bordered>
              <Descriptions.Item label="Mã sự kiện AI">
                {idEditing ? (
                  <Space.Compact style={{ width: "100%" }}>
                    <Input
                      value={idDraft}
                      onChange={(e) => setIdDraft(e.target.value)}
                      placeholder={`Để trống = SMR-${meetingId}`}
                      maxLength={100}
                      onPressEnter={() => idMutation.mutate(idDraft)}
                    />
                    <Button type="primary" loading={idMutation.isPending} onClick={() => idMutation.mutate(idDraft)}>
                      Lưu
                    </Button>
                    <Button onClick={() => setIdEditing(false)}>Huỷ</Button>
                  </Space.Compact>
                ) : (
                  <Space>
                    <Text code>{status?.ai_meeting_id}</Text>
                    {canEditId && (
                      <Tooltip title="Đổi mã sự kiện">
                        <Button
                          type="link"
                          size="small"
                          icon={<EditOutlined />}
                          onClick={() => {
                            setIdDraft(status?.ai_meeting_id_custom ?? "");
                            setIdEditing(true);
                          }}
                        />
                      </Tooltip>
                    )}
                  </Space>
                )}
              </Descriptions.Item>
            </Descriptions>
          </Col>
          <Col xs={24} md={14}>
            <Row gutter={16}>
              <Col span={8}>
                <Statistic title="Bản ghi đã có chữ" value={doneCount} suffix={`/ ${recordings?.length ?? 0}`} />
              </Col>
              <Col span={8}>
                <Statistic title="Lượt nói bên STT" value={sttMeeting?.so_luot_noi ?? 0} />
              </Col>
              <Col span={8}>
                <Statistic title="Người nói" value={sttMeeting?.nguoi_noi.length ?? 0} />
              </Col>
            </Row>
            {sttMeeting?.nguoi_noi.length ? (
              <div style={{ marginTop: 8 }}>
                {sttMeeting.nguoi_noi.map((n) => (
                  <Tag key={n}>{n}</Tag>
                ))}
              </div>
            ) : (
              <Text type="secondary">
                STT chưa có lượt nói nào cho mã này. Ghi âm trong app hoặc tải file ghi âm lên là hệ thống tự gửi.
              </Text>
            )}
          </Col>
        </Row>
      </Card>

      {/* ---- Bản ghi & transcript */}
      <Card
        title={
          <Space>
            <CloudSyncOutlined /> Bản ghi âm → văn bản
          </Space>
        }
      >
        {recordingsLoading ? (
          <Skeleton active />
        ) : !recordings?.length ? (
          <Empty description="Chưa có bản ghi âm nào. Ghi âm ở app hoặc tải lên tại tab Ghi âm." />
        ) : (
          <List
            dataSource={recordings}
            renderItem={(r: MeetingRecording) => {
              const tag = STT_TAG[r.stt_status ?? "CHUA_GUI"];
              const canResend = canManage && (r.stt_status === "LOI" || r.stt_status === "HOAN_THANH" || !r.stt_status);
              return (
                <List.Item
                  actions={
                    canResend
                      ? [
                          <Button
                            key="resend"
                            type="link"
                            size="small"
                            icon={<ReloadOutlined />}
                            loading={retranscribeMutation.isPending && retranscribeMutation.variables === r.id}
                            onClick={() => retranscribeMutation.mutate(r.id)}
                          >
                            {r.stt_status === "HOAN_THANH" ? "Gửi lại" : "Gửi AI"}
                          </Button>,
                        ]
                      : undefined
                  }
                >
                  <List.Item.Meta
                    title={
                      <Space wrap>
                        <span>{recordingFileName(r.file_path)}</span>
                        <Tag color={tag.color} icon={tag.icon}>
                          {tag.label}
                        </Tag>
                      </Space>
                    }
                    description={
                      <>
                        <Text type="secondary">
                          {r.uploader?.ho_va_ten ?? "—"} · {dayjs(r.created_at).format("DD/MM/YYYY HH:mm")}
                          {r.thoi_luong_giay != null && ` · ${formatDuration(r.thoi_luong_giay)}`}
                        </Text>
                        {r.stt_status === "LOI" && r.stt_error && (
                          <div>
                            <Text type="danger" style={{ fontSize: 12 }}>
                              {r.stt_error}
                            </Text>
                          </div>
                        )}
                        {r.transcript && (
                          <Paragraph
                            style={{ marginTop: 6, marginBottom: 0, whiteSpace: "pre-wrap" }}
                            ellipsis={{ rows: 2, expandable: true, symbol: "xem thêm" }}
                          >
                            {r.transcript}
                          </Paragraph>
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

      {/* ---- Biên bản AI */}
      <Card
        title={
          <Space>
            <FileTextOutlined /> Biên bản từ AI
          </Space>
        }
        extra={
          <Space>
            <Button icon={<FileTextOutlined />} loading={transcriptMutation.isPending} onClick={() => transcriptMutation.mutate()}>
              Xem transcript
            </Button>
            <Link to={ROUTES.MINUTES_EDITOR(meetingId)}>
              <Button type="primary" icon={<FileTextOutlined />}>
                Soạn biên bản trên web
              </Button>
            </Link>
            {isSecretary && (
              <Tooltip title={!minutesEditable ? "Biên bản đã gửi duyệt/công bố — không ghi đè được" : undefined}>
                <Button icon={<RobotOutlined />} loading={draftMutation.isPending} disabled={!minutesEditable} onClick={confirmDraft}>
                  {minutes ? "Ghi đè dự thảo bằng AI" : "Tạo dự thảo biên bản từ AI"}
                </Button>
              </Tooltip>
            )}
          </Space>
        }
      >
        <Text type="secondary">
          AI Meeting ghép transcript của mọi lượt nói (đã hiệu đính tên người, thuật ngữ) và soạn biên bản .docx theo mẫu
          Viện. Thư ký đổ vào dự thảo rồi sửa lại trước khi gửi Chủ trì duyệt như bình thường.
          {minutes && (
            <>
              {" "}
              Biên bản hiện tại: <Tag>{minutes.trang_thai}</Tag>
              {minutes.file_path && <Tag color="blue">có file đính kèm</Tag>}
            </>
          )}
        </Text>
      </Card>

      <Modal
        title="Transcript cuộc họp (AI Meeting)"
        open={transcriptOpen}
        onCancel={() => setTranscriptOpen(false)}
        footer={null}
        width={800}
      >
        <Paragraph style={{ whiteSpace: "pre-wrap", maxHeight: "60vh", overflow: "auto" }} copyable>
          {transcriptText}
        </Paragraph>
      </Modal>
    </Space>
  );
}
