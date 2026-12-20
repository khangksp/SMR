import {
  AudioMutedOutlined,
  AudioOutlined,
  CheckOutlined,
  CloseOutlined,
  DesktopOutlined,
  GlobalOutlined,
  NotificationOutlined,
} from "@ant-design/icons";
import { App, Avatar, Badge, Button, Empty, Tabs, Tag, Tooltip, Typography } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { SPEAKING_STATUS_COLOR, SPEAKING_STATUS_LABEL } from "@/constants/enumLabels";
import { useAuth } from "@/hooks/useAuth";
import { useMeetingParticipants } from "@/hooks/useMeetingParticipants";
import { useMicStates } from "@/hooks/useMicStates";
import type { PeerConnState } from "@/hooks/useWebRTCMesh";
import { useMyMeetingRoles } from "@/hooks/useMyMeetingRoles";
import { useScreenShare } from "@/hooks/useScreenShare";
import { useSpeakingQueue } from "@/hooks/useSpeakingQueue";
import { micStateService } from "@/services/micStateService";
import { speakingRequestService } from "@/services/speakingRequestService";
import { HinhThucThamDu, TrangThaiPhatBieu, VaiTro, type MeetingParticipant } from "@/types";
import { isSpeakingNow, type SpeakingRequest } from "@/types/speakingRequest";

const { Text } = Typography;
/** Mic đang bật: cùng màu đỏ với huy hiệu mic trên đầu người trong phòng 3D. */
const MIC_ON_RED = "#AD171C";

const ROLE_SHORT: Partial<Record<VaiTro, string>> = {
  [VaiTro.CHU_TRI]: "Chủ trì",
  [VaiTro.THU_KY]: "Thư ký",
  [VaiTro.HO_TRO_DIEU_HANH]: "Hỗ trợ",
  [VaiTro.DON_VI_THAM_VAN]: "Tham vấn",
};

const PEER_LABEL: Record<PeerConnState, string> = {
  new: "chưa nối",
  connecting: "đang nối",
  connected: "đã nối",
  disconnected: "mất kết nối",
  failed: "không nối được",
  closed: "đã đóng",
};

interface StageSidePanelProps {
  meetingId: number;
  peerStates: Map<number, PeerConnState>;
}

/**
 * Bảng bên phải sân khấu (kiểu Google Meet): "Mọi người" gom mic / kết nối / giơ tay / đang chia sẻ
 * của từng người kèm thao tác nhanh cho Chủ trì / Thư ký; "Phát biểu" là hàng chờ. Thay cho 2 thẻ "Trạng thái
 * mic" + "Hàng chờ phát biểu" nằm rời bên dưới trước đây.
 */
export function StageSidePanel({ meetingId, peerStates }: StageSidePanelProps) {
  const { user } = useAuth();
  const { hasRole } = useMyMeetingRoles(meetingId);
  // Duyệt phát biểu, kết thúc lượt, tắt mic người khác: Chủ trì hoặc Thư ký
  const isModerator = hasRole(VaiTro.CHU_TRI, VaiTro.THU_KY);
  const { data: participants } = useMeetingParticipants(meetingId);
  const { data: micStates } = useMicStates(meetingId);
  const { data: queue } = useSpeakingQueue(meetingId);
  const { data: session } = useScreenShare(meetingId);
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();

  const onError = (err: unknown) => messageApi.error(err instanceof ApiClientError ? err.message : "Thao tác thất bại.");
  const invalidateQueue = () => queryClient.invalidateQueries({ queryKey: ["speaking-queue", meetingId] });

  const micMutation = useMutation({
    mutationFn: ({ isMuted, targetUserId }: { isMuted: boolean; targetUserId: number }) =>
      micStateService.setState(meetingId, isMuted, targetUserId),
    onError,
  });
  const decideMutation = useMutation({
    mutationFn: ({ requestId, approved }: { requestId: number; approved: boolean }) =>
      speakingRequestService.decide(meetingId, requestId, approved),
    onSuccess: invalidateQueue,
    onError,
  });
  const spokenMutation = useMutation({
    mutationFn: (requestId: number) => speakingRequestService.markSpoken(meetingId, requestId),
    onSuccess: invalidateQueue,
    onError,
  });

  const micOn = new Set((micStates ?? []).filter((s) => !s.is_muted).map((s) => s.user_id));
  const activeRequests = (queue ?? []).filter(
    (r) => r.trang_thai === TrangThaiPhatBieu.DANG_CHO || r.trang_thai === TrangThaiPhatBieu.DA_CHAP_NHAN,
  );
  const requestByUser = new Map(activeRequests.map((r) => [r.user_id, r]));
  const pendingCount = activeRequests.filter((r) => r.trang_thai === TrangThaiPhatBieu.DANG_CHO).length;
  // Danh sách dài thì phải cuộn — đưa người ĐANG phát biểu và ĐANG CHỜ duyệt lên đầu để người điều hành thấy
  // ngay, lượt đã xong / từ chối / huỷ dồn xuống dưới (mới nhất trước).
  const statusRank = (t: TrangThaiPhatBieu) =>
    t === TrangThaiPhatBieu.DA_CHAP_NHAN ? 0 : t === TrangThaiPhatBieu.DANG_CHO ? 1 : 2;
  // Người đã duyệt xếp theo LƯỢT (thứ tự được duyệt): người đang nói đầu tiên, rồi người chờ tới lượt
  const orderedQueue = [...(queue ?? [])].sort((a, b) => {
    const d = statusRank(a.trang_thai) - statusRank(b.trang_thai);
    if (d) return d;
    if (a.trang_thai === TrangThaiPhatBieu.DA_CHAP_NHAN) return (a.luot ?? 0) - (b.luot ?? 0) || a.id - b.id;
    return statusRank(a.trang_thai) < 2 ? a.id - b.id : b.id - a.id;
  });
  const turnLabel = (r: SpeakingRequest) =>
    isSpeakingNow(r) ? "đang phát biểu" : `đã duyệt · chờ lượt${r.cho_nguoi ? ` sau ${r.cho_nguoi}` : ""}`;

  // Sắp xếp: người đang chia sẻ → đang giơ tay → mic đang bật → Chủ trì/Thư ký → còn lại
  const rank = (p: MeetingParticipant) =>
    session?.user_id === p.user_id ? 0 : requestByUser.has(p.user_id) ? 1 : micOn.has(p.user_id) ? 2 : p.roles.includes(VaiTro.CHU_TRI) || p.roles.includes(VaiTro.THU_KY) ? 3 : 4;
  const people = [...(participants ?? [])].sort((a, b) => rank(a) - rank(b));

  const peopleTab = (
    <div className="stage-panel-list">
      {people.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có người tham dự" />
      ) : (
        people.map((p) => {
          const isMe = p.user_id === user?.id;
          const name = p.user?.ho_va_ten ?? `User #${p.user_id}`;
          const on = micOn.has(p.user_id);
          const req = requestByUser.get(p.user_id);
          const peer = isMe ? undefined : peerStates.get(p.user_id);
          const sharing = session?.user_id === p.user_id;
          const role = p.roles.map((r) => ROLE_SHORT[r]).find(Boolean);
          const peerColor = !peer ? "#bfbfbf" : peer === "connected" ? "#52c41a" : peer === "failed" || peer === "disconnected" ? "#ff4d4f" : "#faad14";
          return (
            <div key={p.id} className={on ? "stage-person mic-on" : "stage-person"}>
              <Tooltip title={isMe ? "Bạn" : peer ? `Kết nối: ${PEER_LABEL[peer]}` : "Không có mặt trong phòng trực tuyến"}>
                <Badge dot color={peerColor} offset={[-2, 28]}>
                  <Avatar size={32} style={{ background: isMe ? "#AD171C" : "#8c8c8c", fontSize: 13 }}>
                    {name
                      .split(" ")
                      .slice(-2)
                      .map((w) => w[0])
                      .join("")
                      .toUpperCase()}
                  </Avatar>
                </Badge>
              </Tooltip>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                  <Text strong style={{ fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {isMe ? `${name} (bạn)` : name}
                  </Text>
                  {role && (
                    <Tag style={{ marginInlineEnd: 0, fontSize: 10, lineHeight: "16px", padding: "0 5px" }}>{role}</Tag>
                  )}
                  {/* Người dự từ xa (đi công tác...) — Chủ trì biết ai đang ở đầu cầu trực tuyến. */}
                  {p.hinh_thuc_tham_du === HinhThucThamDu.TRUC_TUYEN && (
                    <Tooltip title="Tham dự trực tuyến từ xa">
                      <Tag
                        color="geekblue"
                        icon={<GlobalOutlined />}
                        style={{ marginInlineEnd: 0, fontSize: 10, lineHeight: "16px", padding: "0 5px" }}
                      >
                        Từ xa
                      </Tag>
                    </Tooltip>
                  )}
                </div>
                <div style={{ display: "flex", gap: 8, fontSize: 12, color: "#8c8c8c" }}>
                  {sharing && (
                    <span style={{ color: "#AD171C" }}>
                      <DesktopOutlined /> đang chia sẻ
                    </span>
                  )}
                  {req && (
                    <span style={{ color: isSpeakingNow(req) ? (on ? MIC_ON_RED : "#389e0d") : req.trang_thai === TrangThaiPhatBieu.DA_CHAP_NHAN ? "#1677ff" : "#d48806" }}>
                      <NotificationOutlined /> {req.trang_thai === TrangThaiPhatBieu.DA_CHAP_NHAN ? turnLabel(req) : "xin phát biểu"}
                    </span>
                  )}
                  {!sharing && !req && <span style={on ? { color: MIC_ON_RED } : undefined}>{on ? "mic đang bật" : "mic tắt"}</span>}
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
                {isModerator && !isMe && req?.trang_thai === TrangThaiPhatBieu.DANG_CHO && (
                  <>
                    <Tooltip title="Cho phát biểu">
                      <Button
                        size="small"
                        type="text"
                        icon={<CheckOutlined style={{ color: "#389e0d" }} />}
                        onClick={() => decideMutation.mutate({ requestId: req.id, approved: true })}
                      />
                    </Tooltip>
                    <Tooltip title="Từ chối">
                      <Button
                        size="small"
                        type="text"
                        icon={<CloseOutlined style={{ color: "#cf1322" }} />}
                        onClick={() => decideMutation.mutate({ requestId: req.id, approved: false })}
                      />
                    </Tooltip>
                  </>
                )}
                {isModerator && !isMe && req && isSpeakingNow(req) && (
                  <Tooltip title="Đánh dấu đã phát biểu xong">
                    <Button size="small" type="text" icon={<CheckOutlined />} onClick={() => spokenMutation.mutate(req.id)} />
                  </Tooltip>
                )}
                {/* Chỉ TẮT hộ được. Muốn cho ai nói thì duyệt lượt phát biểu của người đó, mic của họ tự mở khoá. */}
                {isModerator && !isMe && on ? (
                  <Tooltip title="Tắt mic người này">
                    <Button
                      size="small"
                      type="text"
                      aria-label={`Tắt mic của ${name}`}
                      icon={<AudioOutlined className="mic-on-icon" />}
                      onClick={() => micMutation.mutate({ isMuted: true, targetUserId: p.user_id })}
                    />
                  </Tooltip>
                ) : (
                  <span style={{ width: 24, textAlign: "center", color: on ? MIC_ON_RED : "#bfbfbf" }}>
                    {on ? <AudioOutlined className="mic-on-icon" aria-label="Mic đang bật" /> : <AudioMutedOutlined aria-label="Mic tắt" />}
                  </span>
                )}
              </div>
            </div>
          );
        })
      )}
    </div>
  );

  const queueTab = (
    <div className="stage-panel-list">
      {orderedQueue.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có ai đăng ký phát biểu" />
      ) : (
        orderedQueue.map((r, i) => (
          <div key={r.id} className="stage-person">
            {/* Số thứ tự chỉ có nghĩa với lượt còn hiệu lực (đang nói / đang chờ); lượt đã xong thì chấm mờ. */}
            <span style={{ width: 22, textAlign: "center", color: "#8c8c8c", fontVariantNumeric: "tabular-nums" }}>
              {statusRank(r.trang_thai) < 2 ? i + 1 : "·"}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Text strong style={{ fontSize: 13 }}>
                {r.user?.ho_va_ten ?? `User #${r.user_id}`}
              </Text>
              <div>
                <Tag color={SPEAKING_STATUS_COLOR[r.trang_thai]} style={{ fontSize: 10, lineHeight: "16px", padding: "0 5px" }}>
                  {r.trang_thai === TrangThaiPhatBieu.DA_CHAP_NHAN
                    ? isSpeakingNow(r)
                      ? "Đang phát biểu"
                      : `Chờ lượt ${r.luot ?? ""}`.trim()
                    : SPEAKING_STATUS_LABEL[r.trang_thai]}
                </Tag>
                {r.trang_thai === TrangThaiPhatBieu.DA_CHAP_NHAN && !isSpeakingNow(r) && r.cho_nguoi && (
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    đợi {r.cho_nguoi} nói xong
                  </Text>
                )}
              </div>
            </div>
            {isModerator && r.trang_thai === TrangThaiPhatBieu.DANG_CHO && (
              <>
                <Button size="small" type="link" onClick={() => decideMutation.mutate({ requestId: r.id, approved: true })}>
                  Cho phép
                </Button>
                <Button size="small" type="link" danger onClick={() => decideMutation.mutate({ requestId: r.id, approved: false })}>
                  Từ chối
                </Button>
              </>
            )}
            {isModerator && isSpeakingNow(r) && (
              <Button size="small" type="link" onClick={() => spokenMutation.mutate(r.id)}>
                Đã xong
              </Button>
            )}
          </div>
        ))
      )}
    </div>
  );

  return (
    <div className="stage-panel">
      <Tabs
        size="small"
        defaultActiveKey="people"
        items={[
          { key: "people", label: `Mọi người (${people.length})`, children: peopleTab },
          {
            key: "queue",
            label: (
              <Badge count={pendingCount} size="small" offset={[10, -2]}>
                Phát biểu
              </Badge>
            ),
            children: queueTab,
          },
        ]}
      />
    </div>
  );
}
