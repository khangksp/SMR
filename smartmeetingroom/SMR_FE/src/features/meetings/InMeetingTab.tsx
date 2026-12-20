import { useEffect, useRef, useState } from "react";
import { Alert, App, Button } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { useAuth } from "@/hooks/useAuth";
import { invalidateAttendanceViews, useMeetingParticipants } from "@/hooks/useMeetingParticipants";
import { useSpeakingFloor } from "@/hooks/useSpeakingFloor";
import { useVoiceActivity } from "@/hooks/useVoiceActivity";
import { useWebRTCMesh } from "@/hooks/useWebRTCMesh";
import { attendanceService } from "@/services/attendanceService";
import { HinhThucThamDu, TrangThaiDiemDanh } from "@/types";

import { MeetingStage } from "./MeetingStage";
import { StageSidePanel } from "./StageSidePanel";

interface InMeetingTabProps {
  meetingId: number;
}

export function InMeetingTab({ meetingId }: InMeetingTabProps) {
  // Room socket đã được join ở MeetingDetailPage (cấp trang) — không join lại ở đây, vì leave khi
  // đóng tab sẽ làm cả trang mất broadcast.
  const floor = useSpeakingFloor(meetingId);
  const {
    getAudioReceivers,
    remoteAudioStreams,
    remoteVideoStreams,
    localScreenStream,
    localMicStream,
    peerStates,
    setLocalMicEnabled,
    setLocalScreenShare,
  } = useWebRTCMesh(meetingId, floor);

  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  // Ai đang nói thật → nhân vật 3D cử động theo (kể cả không có lượt phát biểu)
  useVoiceActivity(getAudioReceivers, localMicStream, user?.id);
  const { data: participants } = useMeetingParticipants(meetingId);
  const notPresentYet = participants?.some(
    (p) => p.user_id === user?.id && p.attendance_status !== TrangThaiDiemDanh.CO_MAT,
  );

  // Vào phòng họp trực tuyến là điểm danh luôn, không bắt bấm thêm. BE quyết định ai được tự tính.
  const [autoResult, setAutoResult] = useState<string | null>(null);
  const triedFor = useRef<number | null>(null);
  useEffect(() => {
    if (triedFor.current === meetingId) return;
    triedFor.current = meetingId;
    attendanceService
      .autoCheckInOnline(meetingId)
      .then(({ result }) => {
        setAutoResult(result);
        if (result === "checked_in") {
          messageApi.success("Bạn đã được tự động điểm danh trực tuyến.");
          invalidateAttendanceViews(queryClient, meetingId);
        }
      })
      .catch(() => {
        // Lỗi điểm danh không được chặn người ta vào họp; vẫn còn tab Điểm danh để làm tay.
      });
  }, [meetingId, messageApi, queryClient]);

  const onlineCheckIn = useMutation({
    mutationFn: () =>
      attendanceService.checkIn(meetingId, TrangThaiDiemDanh.CO_MAT, HinhThucThamDu.TRUC_TUYEN),
    onSuccess: () => {
      messageApi.success("Đã điểm danh trực tuyến.");
      invalidateAttendanceViews(queryClient, meetingId);
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Điểm danh thất bại.");
    },
  });

  return (
    <>
      {autoResult === "in_person" && notPresentYet && (
        <Alert
          style={{ marginBottom: 12 }}
          type="info"
          showIcon
          closable
          message="Bạn đăng ký dự tại phòng: đưa thẻ điểm danh cho Thư ký quét khi đến. Nếu đang ở xa, bấm nút bên cạnh."
          action={
            <Button size="small" loading={onlineCheckIn.isPending} onClick={() => onlineCheckIn.mutate()}>
              Tôi dự từ xa
            </Button>
          }
        />
      )}
      {autoResult === "locked" && notPresentYet && (
        <Alert
          style={{ marginBottom: 12 }}
          type="warning"
          showIcon
          closable
          message="Điểm danh đã khoá nên chưa tính bạn có mặt. Hãy nhờ Thư ký hoặc Chủ trì điểm danh hộ."
        />
      )}
      {/* Sân khấu + bảng bên phải (Mọi người / Phát biểu) — dưới màn hình rộng thì xếp dọc */}
      <div className="stage-layout">
        <MeetingStage
          meetingId={meetingId}
          floor={floor}
          remoteVideoStreams={remoteVideoStreams}
          localScreenStream={localScreenStream}
          peerStates={peerStates}
          setLocalScreenShare={setLocalScreenShare}
          setLocalMicEnabled={setLocalMicEnabled}
        />
        <StageSidePanel meetingId={meetingId} peerStates={peerStates} />
      </div>

      {Array.from(remoteAudioStreams.entries()).map(([key, stream]) => (
        <RemoteAudio key={key} stream={stream} />
      ))}
    </>
  );
}

function RemoteAudio({ stream }: { stream: MediaStream }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (!audioRef.current) return;
    audioRef.current.srcObject = stream;
    audioRef.current.play().catch(() => {});
  }, [stream]);
  return <audio ref={audioRef} autoPlay style={{ display: "none" }} />;
}
