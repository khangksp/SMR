import { useEffect, useState } from "react";
import { NotificationOutlined, PlayCircleOutlined, PlusOutlined } from "@ant-design/icons";
import { App, Button, Card, Empty, List, Skeleton, Space, Tag, Typography } from "antd";
import dayjs from "dayjs";

import { ApiClientError } from "@/api/client";
import { STT_TAG } from "@/constants/sttStatus";
import { useRecordings } from "@/hooks/useRecordings";
import { meetingRecordingService } from "@/services/meetingRecordingService";
import { formatDuration, recordingFileName } from "@/utils/recording";

import { UploadRecordingModal } from "./UploadRecordingModal";

const { Text } = Typography;

interface RecordingTabProps {
  meetingId: number;
}

export function RecordingTab({ meetingId }: RecordingTabProps) {
  const { data: recordings, isLoading } = useRecordings(meetingId);
  // Ai cũng tải được bản ghi của CHÍNH MÌNH (gửi sang AI Meeting như 1 lượt nói của người tải).
  const canUpload = true;
  const { message: messageApi } = App.useApp();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [playback, setPlayback] = useState<Record<number, string>>({});
  const [loadingId, setLoadingId] = useState<number | null>(null);

  // Thu hồi mọi blob URL đã tạo khi rời trang, tránh rò rỉ bộ nhớ.
  useEffect(() => {
    return () => {
      Object.values(playback).forEach((url) => window.URL.revokeObjectURL(url));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePlay = async (recordingId: number) => {
    if (playback[recordingId]) return;
    setLoadingId(recordingId);
    try {
      const url = await meetingRecordingService.getPlaybackUrl(meetingId, recordingId);
      setPlayback((prev) => ({ ...prev, [recordingId]: url }));
    } catch (err) {
      messageApi.error(err instanceof ApiClientError ? err.message : "Không tải được file ghi âm.");
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <Card
      title="Ghi âm cuộc họp"
      extra={
        canUpload && (
          <Button type="link" icon={<PlusOutlined />} onClick={() => setUploadOpen(true)}>
            Tải lên
          </Button>
        )
      }
    >
      {isLoading ? (
        <Skeleton active />
      ) : !recordings || recordings.length === 0 ? (
        <Empty description="Chưa có bản ghi âm nào." />
      ) : (
        <List
          dataSource={recordings}
          renderItem={(r) => (
            <List.Item
              actions={[
                playback[r.id] ? null : (
                  <Button
                    key="play"
                    type="link"
                    icon={<PlayCircleOutlined />}
                    loading={loadingId === r.id}
                    onClick={() => handlePlay(r.id)}
                  >
                    Phát
                  </Button>
                ),
              ].filter(Boolean)}
            >
              <List.Item.Meta
                title={
                  <Space size={8} wrap>
                    <span>{recordingFileName(r.file_path)}</span>
                    {/* Bản ghi do app tự ghi khi Chủ trì cho phát biểu — gắn vào đúng lượt đó,
                        nên biên bản AI biết câu nào của ai. Bản tải tay thì không có nhãn này. */}
                    {r.speaking_request_id != null && (
                      <Tag color="red" icon={<NotificationOutlined />}>
                        Lượt phát biểu{r.uploader ? ` · ${r.uploader.ho_va_ten}` : ""}
                      </Tag>
                    )}
                    {/* Biết bản ghi đã thành chữ hay chưa ngay tại đây; nội dung văn bản xem ở tab
                        AI Meeting. */}
                    <Tag
                      color={STT_TAG[r.stt_status ?? "CHUA_GUI"].color}
                      icon={STT_TAG[r.stt_status ?? "CHUA_GUI"].icon}
                    >
                      {STT_TAG[r.stt_status ?? "CHUA_GUI"].label}
                    </Tag>
                  </Space>
                }
                description={
                  <>
                    {dayjs(r.created_at).format("DD/MM/YYYY HH:mm")}
                    {r.thoi_luong_giay != null && (
                      <Text type="secondary"> · {formatDuration(r.thoi_luong_giay)}</Text>
                    )}
                    {playback[r.id] && (
                      <div style={{ marginTop: 8 }}>
                        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                        <audio controls autoPlay src={playback[r.id]} style={{ width: "100%" }} />
                      </div>
                    )}
                  </>
                }
              />
            </List.Item>
          )}
        />
      )}

      <UploadRecordingModal
        open={uploadOpen}
        meetingId={meetingId}
        onClose={() => setUploadOpen(false)}
      />
    </Card>
  );
}
