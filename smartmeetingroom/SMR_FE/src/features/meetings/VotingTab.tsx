import { useEffect, useState } from "react";
import { EyeOutlined, PlusOutlined } from "@ant-design/icons";
import { App, Button, Card, Empty, List, Modal, Progress, Radio, Skeleton, Space, Tag, Typography } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";

import { ApiClientError } from "@/api/client";
import { VOTING_STATUS_COLOR, VOTING_STATUS_LABEL } from "@/constants/enumLabels";
import { useMeetingRoom } from "@/hooks/useMeetingRoom";
import { useMyMeetingRoles } from "@/hooks/useMyMeetingRoles";
import { useSocketEvent } from "@/hooks/useSocketEvent";
import { useVotingSessions } from "@/hooks/useVotingSessions";
import { votingSessionService } from "@/services/votingSessionService";
import { TrangThaiPhienBieuQuyet, VaiTro, type VotingResults, type VotingSession } from "@/types";

import { CreateVotingSessionModal } from "./CreateVotingSessionModal";

const { Text, Title } = Typography;

interface VotingTabProps {
  meetingId: number;
}

function formatCountdown(totalSeconds: number) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function VotingTab({ meetingId }: VotingTabProps) {
  useMeetingRoom(meetingId);
  const { data: sessions, isLoading } = useVotingSessions(meetingId);
  const { hasRole } = useMyMeetingRoles(meetingId);
  const isChair = hasRole(VaiTro.CHU_TRI);
  const { message: messageApi, modal } = App.useApp();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  // Kết quả phiên vừa đóng — giữ lại để hiển thị sau khi activeSession biến mất, thay vì
  // rơi về empty-state ngay khi phiên đóng (xem finding "Đóng phiên biểu quyết lại ẩn kết quả").
  const [closedResults, setClosedResults] = useState<VotingResults | null>(null);
  // Xem lại kết quả 1 phiên đã đóng từ "Lịch sử phiên biểu quyết" (sau F5 khung trên trống là đúng,
  // nhưng vẫn cần chỗ để mở lại kết quả cũ).
  const [historyId, setHistoryId] = useState<number | null>(null);
  const { data: historyResults, isLoading: historyLoading } = useQuery({
    queryKey: ["voting-results", meetingId, historyId],
    queryFn: () => votingSessionService.getResults(meetingId, historyId!),
    enabled: historyId != null,
  });

  const activeSession = sessions?.find(
    (s) => s.trang_thai === TrangThaiPhienBieuQuyet.DANG_DIEN_RA,
  );

  // Đếm ngược "thời gian còn lại" (spec mục 5.8) — tính từ started_at + thoi_luong_giay, chỉ cần
  // ở FE vì BE đã tự đóng phiên khi hết giờ (APScheduler) và phát `voting_closed` qua socket rồi.
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  useEffect(() => {
    if (!activeSession) {
      setRemainingSeconds(null);
      return;
    }
    const deadline = dayjs(activeSession.started_at).add(activeSession.thoi_luong_giay, "second");
    const tick = () => setRemainingSeconds(Math.max(0, deadline.diff(dayjs(), "second")));
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
    // Cố ý chỉ phụ thuộc các trường nguyên thuỷ dùng để tính deadline, không phải cả object
    // activeSession — object này đổi tham chiếu mỗi lần có người vote (voting_results_updated),
    // đưa cả object vào deps sẽ reset lại interval liên tục dù deadline không đổi.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSession?.id, activeSession?.started_at, activeSession?.thoi_luong_giay]);

  const { data: results } = useQuery({
    queryKey: ["voting-results", meetingId, activeSession?.id],
    queryFn: () => votingSessionService.getResults(meetingId, activeSession!.id),
    enabled: !!activeSession,
  });

  useSocketEvent<VotingSession>("voting_started", () => {
    setClosedResults(null);
    queryClient.invalidateQueries({ queryKey: ["voting-sessions", meetingId] });
  });

  useSocketEvent<VotingResults>("voting_results_updated", (data) => {
    queryClient.setQueryData(["voting-results", meetingId, data.session.id], data);
  });

  useSocketEvent<VotingResults>("voting_closed", (data) => {
    queryClient.setQueryData(["voting-results", meetingId, data.session.id], data);
    queryClient.invalidateQueries({ queryKey: ["voting-sessions", meetingId] });
    setClosedResults(data);
    messageApi.info(`Phiên biểu quyết "${data.session.tieu_de}" đã kết thúc.`);
  });

  const voteMutation = useMutation({
    mutationFn: (luaChon: string) => votingSessionService.vote(meetingId, activeSession!.id, luaChon),
    onSuccess: (data) => {
      queryClient.setQueryData(["voting-results", meetingId, data.session.id], data);
      messageApi.success("Đã ghi nhận biểu quyết.");
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Biểu quyết thất bại.");
    },
  });

  const closeMutation = useMutation({
    mutationFn: () => votingSessionService.close(meetingId, activeSession!.id),
    onSuccess: (data) => {
      setClosedResults(data);
      messageApi.success("Đã đóng phiên biểu quyết.");
      queryClient.invalidateQueries({ queryKey: ["voting-sessions", meetingId] });
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Thao tác thất bại.");
    },
  });

  const displayResults = activeSession ? results : closedResults;
  const displaySession = activeSession ?? closedResults?.session;

  const handleClose = () => {
    modal.confirm({
      title: "Đóng phiên biểu quyết?",
      content: "Sau khi đóng sẽ không thể biểu quyết thêm.",
      okText: "Đóng phiên",
      okButtonProps: { danger: true },
      cancelText: "Huỷ",
      onOk: () => closeMutation.mutateAsync(),
    });
  };

  return (
    <div>
      <Card
        title="Biểu quyết điện tử"
        extra={
          !activeSession &&
          isChair && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
              Khởi tạo phiên biểu quyết
            </Button>
          )
        }
        style={{ marginBottom: 16 }}
      >
        {displaySession && displayResults ? (
          <div>
            <Title level={5}>{displaySession.tieu_de}</Title>
            <Space wrap>
              <Text type="secondary">
                Bắt đầu lúc {dayjs(displaySession.started_at).format("HH:mm DD/MM/YYYY")}
              </Text>
              {activeSession && remainingSeconds != null && (
                <Tag color={remainingSeconds <= 10 ? "red" : "blue"}>
                  Còn lại: {formatCountdown(remainingSeconds)}
                </Tag>
              )}
            </Space>

            {activeSession ? (
              <>
                <div style={{ margin: "16px 0" }}>
                  <Radio.Group
                    value={selectedOption}
                    onChange={(e) => setSelectedOption(e.target.value)}
                    style={{ display: "flex", flexDirection: "column", gap: 8 }}
                  >
                    {activeSession.cac_lua_chon.map((opt) => (
                      <Radio key={opt} value={opt}>
                        {opt}
                      </Radio>
                    ))}
                  </Radio.Group>
                </div>

                <Space style={{ marginBottom: 16 }}>
                  <Button
                    type="primary"
                    disabled={!selectedOption}
                    loading={voteMutation.isPending}
                    onClick={() => selectedOption && voteMutation.mutate(selectedOption)}
                  >
                    Biểu quyết
                  </Button>
                  {isChair && (
                    <Button danger onClick={handleClose} loading={closeMutation.isPending}>
                      Đóng phiên sớm
                    </Button>
                  )}
                </Space>
              </>
            ) : (
              <Tag color="default" style={{ margin: "16px 0" }}>
                Phiên đã kết thúc
              </Tag>
            )}

            <Title level={5}>{activeSession ? "Kết quả tạm thời" : "Kết quả cuối cùng"}</Title>
            <ResultBars results={displayResults} />
          </div>
        ) : (
          <Empty description="Chưa có phiên biểu quyết nào đang diễn ra." />
        )}
      </Card>

      <Card title="Lịch sử phiên biểu quyết">
        {isLoading ? (
          <Skeleton active />
        ) : !sessions || sessions.length === 0 ? (
          <Empty description="Chưa có phiên biểu quyết nào." />
        ) : (
          <List
            dataSource={sessions}
            renderItem={(s) => (
              <List.Item
                actions={[
                  <Button key="view" type="link" icon={<EyeOutlined />} onClick={() => setHistoryId(s.id)}>
                    Xem kết quả
                  </Button>,
                ]}
              >
                <List.Item.Meta
                  title={s.tieu_de}
                  description={
                    <>
                      {dayjs(s.started_at).format("DD/MM/YYYY HH:mm")}
                      {s.ended_at && ` → ${dayjs(s.ended_at).format("HH:mm")}`}
                    </>
                  }
                />
                <Tag color={VOTING_STATUS_COLOR[s.trang_thai]}>{VOTING_STATUS_LABEL[s.trang_thai]}</Tag>
              </List.Item>
            )}
          />
        )}
      </Card>

      <Modal
        title={historyResults?.session.tieu_de ?? "Kết quả biểu quyết"}
        open={historyId != null}
        onCancel={() => setHistoryId(null)}
        footer={null}
        destroyOnHidden
      >
        {historyLoading || !historyResults ? (
          <Skeleton active />
        ) : (
          <ResultBars results={historyResults} />
        )}
      </Modal>

      <CreateVotingSessionModal
        open={createOpen}
        meetingId={meetingId}
        onClose={() => setCreateOpen(false)}
      />
    </div>
  );
}

/** Bảng kết quả 1 phiên: tổng phiếu, thời gian, từng lựa chọn kèm thanh %, lựa chọn dẫn đầu in đậm. */
function ResultBars({ results }: { results: VotingResults }) {
  const entries = Object.entries(results.tally);
  const max = Math.max(0, ...entries.map(([, c]) => c));
  return (
    <div>
      <Space wrap style={{ marginBottom: 12 }}>
        <Text type="secondary">{results.total_votes} phiếu</Text>
        <Text type="secondary">
          {dayjs(results.session.started_at).format("HH:mm DD/MM/YYYY")}
          {results.session.ended_at && ` → ${dayjs(results.session.ended_at).format("HH:mm")}`}
        </Text>
        <Tag color={VOTING_STATUS_COLOR[results.session.trang_thai]}>{VOTING_STATUS_LABEL[results.session.trang_thai]}</Tag>
      </Space>
      {entries.map(([option, count]) => {
        const leading = max > 0 && count === max;
        return (
          <div key={option} style={{ marginBottom: 8 }}>
            <Text strong={leading}>
              {option}: {count} phiếu
            </Text>
            <Progress
              percent={results.total_votes > 0 ? Math.round((count / results.total_votes) * 100) : 0}
              strokeColor={leading ? "#AD171C" : undefined}
            />
          </div>
        );
      })}
    </div>
  );
}
