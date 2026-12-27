import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  AudioMutedOutlined,
  AudioOutlined,
  CheckOutlined,
  DesktopOutlined,
  ExpandOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  LockOutlined,
  NotificationOutlined,
  RollbackOutlined,
  StopOutlined,
  TagsOutlined,
  VideoCameraOutlined,
} from "@ant-design/icons";
import { App, Button, Popover, Space, Tooltip, Typography } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { MeetingRoom3D, Room3DBoundary } from "@/features/room3d/lazyRoom3D";
import { AUTO_CAM_KEY, readAutoCam } from "@/features/room3d/autoCam";
import { hold3DRender } from "@/features/room3d/renderPause";
import { CAN_CAPTURE_SCREEN, setStageActions } from "@/features/meetings/stageActions";
import { StageItemDock } from "@/features/meetings/StageItemDock";
import { ApiClientError } from "@/api/client";

import { useAuth } from "@/hooks/useAuth";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useMeetingParticipants } from "@/hooks/useMeetingParticipants";
import type { useSpeakingFloor } from "@/hooks/useSpeakingFloor";
import { FloorLockedError, type PeerConnState } from "@/hooks/useWebRTCMesh";
import { useMyMeetingRoles } from "@/hooks/useMyMeetingRoles";
import { meetingService } from "@/services/meetingService";
import { micStateService } from "@/services/micStateService";
import { screenShareService } from "@/services/screenShareService";
import { speakingRequestService } from "@/services/speakingRequestService";
import { TrangThaiPhatBieu, VaiTro } from "@/types";

const { Text } = Typography;

interface MeetingStageProps {
  meetingId: number;
  /** Ai đang được nói / chia sẻ (useSpeakingFloor) — nút mic và chia sẻ chỉ có khi `canSpeak`. */
  floor: ReturnType<typeof useSpeakingFloor>;
  remoteVideoStreams: Map<number, MediaStream>;
  localScreenStream: MediaStream | null;
  setLocalScreenShare: (enabled: boolean) => Promise<void>;
  setLocalMicEnabled: (enabled: boolean) => Promise<void>;
  /** Trạng thái kết nối P2P tới từng người đang online (useWebRTCMesh.peerStates). */
  peerStates: Map<number, PeerConnState>;
}

/** Nhớ lựa chọn ẩn/hiện tên trên đầu ở màn Trong cuộc họp (theo máy). */
const NAMES_KEY = "smr.stage.showNames";
/** Phiên chia sẻ do CHÍNH thẻ trình duyệt này mở — tải lại trang thì biết là của mình mà dọn. */
const MY_SHARE_KEY = "smr.stage.myShare";
/** Xem lớn màn hình chia sẻ: để yên chừng này thì ẩn các thanh nút. */
const BARS_HIDE_MS = 3000;

// Khu vực "sân khấu" kiểu Google Meet: nền tối, video/chia sẻ màn hình lớn ở giữa, thanh nút tròn
// to bên dưới cho các thao tác chính (mic, chia sẻ, giơ tay phát biểu, kết thúc họp) — gộp lại các
// hành động trước đây rải rác ở nhiều Card riêng để bấm nhanh, dễ chạm hơn trên tablet.
export function MeetingStage({
  meetingId,
  floor,
  remoteVideoStreams,
  localScreenStream,
  setLocalScreenShare,
  setLocalMicEnabled,
  peerStates,
}: MeetingStageProps) {
  const { user } = useAuth();
  const { hasRole } = useMyMeetingRoles(meetingId);
  const isChair = hasRole(VaiTro.CHU_TRI);
  const { canSpeak, myTurn, isModerator, mine: myActiveRequest, myMuted, session } = floor;
  const { message: messageApi, modal } = App.useApp();
  const queryClient = useQueryClient();
  const stageRef = useRef<HTMLDivElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  // Tên trên đầu nhân vật: biển tên sau lưng ghế đã có nên cho người dùng tắt đi cho thoáng — nhớ theo máy
  const [showNames, setShowNames] = useState(() => {
    try {
      return localStorage.getItem(NAMES_KEY) !== "0";
    } catch {
      return true;
    }
  });
  const toggleNames = () =>
    setShowNames((v) => {
      try {
        localStorage.setItem(NAMES_KEY, v ? "0" : "1");
      } catch {
        /* trình duyệt chặn lưu — chỉ đổi trong phiên này */
      }
      return !v;
    });

  // Camera phòng 3D tự lia vào người đang nói — mặc định bật, nhớ theo máy
  const [autoCam, setAutoCam] = useState(readAutoCam);
  // Điện thoại: sân khấu dựng đứng (4:5) — 16:9 ở bề ngang 360–400px chỉ cao ~210px, còn minHeight 320 thì đẩy bề
  // ngang lên 569px làm cả trang tràn ngang.
  const mobile = useIsMobile();
  const toggleAutoCam = () =>
    setAutoCam((v) => {
      try {
        localStorage.setItem(AUTO_CAM_KEY, v ? "0" : "1");
      } catch {
        /* trình duyệt chặn lưu — chỉ đổi trong phiên này */
      }
      return !v;
    });

  // Toàn màn hình cho CẢ sân khấu (video + thanh điều khiển) chứ không riêng <video>, để vẫn bật/tắt
  // mic, dừng chia sẻ được khi đang xem toàn màn hình.
  useEffect(() => {
    const onChange = () => setIsFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      stageRef.current?.requestFullscreen().catch(() => messageApi.warning("Trình duyệt không cho phép toàn màn hình."));
    }
  };

  const { data: participants } = useMeetingParticipants(meetingId);
  const nameOf = (userId: number) =>
    participants?.find((p) => p.user_id === userId)?.user?.ho_va_ten ?? `User #${userId}`;

  const isSharing = !!session && session.user_id === user?.id;

  const errorHandler = (err: unknown) => {
    messageApi.error(err instanceof ApiClientError ? err.message : "Thao tác thất bại.");
  };

  const micMutation = useMutation({
    mutationFn: (isMuted: boolean) => micStateService.setState(meetingId, isMuted),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["mic-states", meetingId] }),
    onError: errorHandler,
  });

  const shareStartMutation = useMutation({
    mutationFn: () => screenShareService.start(meetingId),
    onSuccess: (started) => {
      try {
        sessionStorage.setItem(MY_SHARE_KEY, String(started.id));
      } catch {
        /* trình duyệt chặn lưu — chỉ mất phần tự dọn khi tải lại trang */
      }
      queryClient.setQueryData(["screen-share", meetingId], started); // TV của chính mình đổi ngay
    },
    onError: errorHandler,
  });

  const shareStopMutation = useMutation({
    mutationFn: (sessionId: number) => screenShareService.stop(meetingId, sessionId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["screen-share", meetingId] }),
    onError: errorHandler,
  });

  const registerMutation = useMutation({
    mutationFn: () => speakingRequestService.register(meetingId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["speaking-queue", meetingId] }),
    onError: errorHandler,
  });

  const cancelMutation = useMutation({
    mutationFn: (requestId: number) => speakingRequestService.cancel(meetingId, requestId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["speaking-queue", meetingId] }),
    onError: errorHandler,
  });

  const finishMutation = useMutation({
    mutationFn: (requestId: number) => speakingRequestService.markSpoken(meetingId, requestId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["speaking-queue", meetingId] }),
    onError: errorHandler,
  });

  const endMutation = useMutation({
    mutationFn: () => meetingService.end(meetingId),
    onSuccess: () => {
      messageApi.success("Đã kết thúc cuộc họp.");
      queryClient.invalidateQueries({ queryKey: ["meeting", meetingId] });
      queryClient.invalidateQueries({ queryKey: ["meetings"] });
    },
    onError: errorHandler,
  });

  // Đồng bộ capture mic thật theo trạng thái server — kể cả khi Chủ trì / Thư ký tắt mic của mình, hay hết lượt.
  useEffect(() => {
    setLocalMicEnabled(!myMuted && canSpeak).catch((err) => {
      console.error("Không đồng bộ được trạng thái mic:", err);
    });
  }, [myMuted, canSpeak, setLocalMicEnabled]);

  // Phiên chia sẻ của mình bị dừng (Chủ trì dừng, hết lượt) → thôi quay màn hình. Chiều ngược lại không tự bật được:
  // trình duyệt bắt chính người dùng phải bấm.
  const hadStream = useRef(false);
  useEffect(() => {
    if (!isSharing && !shareStartMutation.isPending) void setLocalScreenShare(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSharing, setLocalScreenShare]);

  // Bấm nút "Dừng chia sẻ" của trình duyệt, hoặc vừa tải lại trang lúc đang chia sẻ → đóng phiên trên máy chủ.
  useEffect(() => {
    if (localScreenStream) {
      hadStream.current = true;
      return;
    }
    if (!isSharing || !session) return;
    let mineHere = hadStream.current;
    try {
      mineHere ||= sessionStorage.getItem(MY_SHARE_KEY) === String(session.id);
    } catch {
      /* không đọc được thì chỉ dựa vào hadStream */
    }
    hadStream.current = false;
    // Chia sẻ từ cửa sổ / máy khác của mình thì để yên; vừa hết lượt thì máy chủ đã tự đóng phiên rồi.
    if (!mineHere || !canSpeak) return;
    screenShareService
      .stop(meetingId, session.id)
      .catch(() => undefined) // phiên vừa được đóng ở nơi khác: không phải lỗi của người dùng
      .finally(() => queryClient.invalidateQueries({ queryKey: ["screen-share", meetingId] }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSharing, session, localScreenStream]);

  const mediaError = (err: unknown, fallback: string) => {
    if (err instanceof FloorLockedError) messageApi.warning(err.message);
    else messageApi.error(fallback);
  };

  const openMic = async () => {
    try {
      // getUserMedia() phải gọi trực tiếp trong lúc xử lý click (user gesture).
      await setLocalMicEnabled(true);
    } catch (err) {
      mediaError(err, "Không truy cập được micro. Vui lòng cấp quyền micro cho trình duyệt.");
      return;
    }
    // máy chủ không cho (vừa hết lượt) thì đóng micro lại; lỗi đã báo ở micMutation.onError
    await micMutation.mutateAsync(false).catch(() => setLocalMicEnabled(false));
  };
  const handleToggleMic = () => (myMuted ? void openMic() : micMutation.mutate(true));

  const startShare = async () => {
    if (session) {
      messageApi.warning(`${sharerName} đang chia sẻ màn hình. Người này dừng thì bạn mới chia sẻ được.`);
      return;
    }
    try {
      // getDisplayMedia() phải gọi trực tiếp trong lúc xử lý click (user gesture).
      await setLocalScreenShare(true);
    } catch (err) {
      if ((err as DOMException)?.name !== "NotAllowedError") {
        mediaError(err, "Không chia sẻ được màn hình. Vui lòng cấp quyền chia sẻ màn hình.");
      }
      return;
    }
    await shareStartMutation.mutateAsync().catch(() => setLocalScreenShare(false));
  };

  // Popup "Tới lượt bạn" (TurnNotice, ở cấp trang) bấm thẳng được mic / chia sẻ của sân khấu này
  const latest = useRef({ openMic, startShare });
  useLayoutEffect(() => {
    latest.current = { openMic, startShare };
  });
  useEffect(() => {
    setStageActions({
      openMic: () => void latest.current.openMic(),
      startShare: () => void latest.current.startShare(),
    });
    return () => setStageActions(null);
  }, []);

  // Màn hình đang chia sẻ: chiếu lên TV trong phòng 3D, bấm TV (hoặc nút Xem lớn) thì phóng to xem cho rõ
  // (mình chia sẻ từ máy khác thì máy này nhận hình như người dự)
  const shareStream = !session ? null : ((isSharing && localScreenStream) || (remoteVideoStreams.get(session.user_id) ?? null));
  const sharerName = session ? (isSharing ? "Bạn" : nameOf(session.user_id)) : "";
  const tvShare = useMemo(
    () => (session ? { stream: shareStream, name: sharerName } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session?.id, shareStream, sharerName],
  );
  const [bigShare, setBigShare] = useState(false);
  const showBig = bigShare && !!session;
  const openBig = useCallback(() => setBigShare(true), []);
  useEffect(() => {
    if (!session) setBigShare(false); // lượt chia sẻ sau lại bắt đầu từ TV
  }, [session]);
  // Đang xem lớn mà để yên chuột thì các thanh nút tự ẩn cho khỏi che chữ; rê chuột / chạm vào là hiện lại
  const [barsHidden, setBarsHidden] = useState(false);
  useEffect(() => {
    const stage = stageRef.current;
    if (!showBig || !stage) return;
    let timer = 0;
    let hidden = false;
    const swallow = (e: Event) => {
      e.stopPropagation();
      e.preventDefault();
    };
    const wake = (e?: Event) => {
      // chạm màn hình lúc nút đang ẩn: cú chạm đó chỉ để hiện nút, đừng tính là bấm vào nút nằm đúng chỗ ấy
      if (hidden && e?.type === "pointerdown") {
        stage.addEventListener("click", swallow, { capture: true, once: true });
        window.setTimeout(() => stage.removeEventListener("click", swallow, { capture: true }), 600);
      }
      hidden = false;
      setBarsHidden(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        hidden = true;
        setBarsHidden(true);
      }, BARS_HIDE_MS);
    };
    wake();
    const events = ["pointerdown", "pointermove", "focusin"] as const;
    for (const ev of events) stage.addEventListener(ev, wake);
    return () => {
      window.clearTimeout(timer);
      for (const ev of events) stage.removeEventListener(ev, wake);
      setBarsHidden(false);
    };
  }, [showBig]);
  useEffect(() => {
    if (!showBig) return;
    const release = hold3DRender(); // cảnh 3D bị che kín → khỏi vẽ, nhường máy cho hình chia sẻ
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setBigShare(false);
    window.addEventListener("keydown", onKey);
    return () => {
      release();
      window.removeEventListener("keydown", onKey);
    };
  }, [showBig]);

  const approved = myActiveRequest?.trang_thai === TrangThaiPhatBieu.DA_CHAP_NHAN;
  const lockText = !myActiveRequest
    ? "Mic và chia sẻ đang khoá. Bấm Phát biểu để xin nói."
    : approved
      ? `Đã được đồng ý. Bạn nói sau ${myActiveRequest.cho_nguoi ?? "người đang phát biểu"}${myActiveRequest.luot ? ` (lượt ${myActiveRequest.luot})` : ""}.`
      : "Đã gửi đăng ký, chờ Chủ trì hoặc Thư ký đồng ý.";

  const handleToggleHand = () => {
    if (myTurn && myActiveRequest) {
      finishMutation.mutate(myActiveRequest.id);
    } else if (myActiveRequest) {
      cancelMutation.mutate(myActiveRequest.id);
    } else {
      registerMutation.mutate();
    }
  };

  const handleEnd = () => {
    modal.confirm({
      title: "Kết thúc cuộc họp?",
      content: 'Tab "Trong cuộc họp" sẽ ẩn đi sau khi kết thúc.',
      okText: "Kết thúc",
      okButtonProps: { danger: true },
      cancelText: "Đóng",
      onOk: () => endMutation.mutateAsync(),
    });
  };

  const peers = Array.from(peerStates.entries());
  const connectedCount = peers.filter(([, st]) => st === "connected").length;
  const anyFailed = peers.some(([, st]) => st === "failed" || st === "disconnected");
  // Chưa ai bật mic / chia sẻ thì các kết nối còn "chờ nối" (chưa cần) — báo số người trực tuyến, không báo lỗi.
  const allIdle = peers.length > 0 && peers.every(([, st]) => st === "new");
  const connDot =
    peers.length === 0 || allIdle ? "#8c8c8c" : anyFailed ? "#ff7875" : connectedCount === peers.length ? "#52c41a" : "#faad14";

  return (
    <div
      ref={stageRef}
      className={barsHidden ? "meeting-stage bars-hidden" : "meeting-stage"}
      style={{
        position: "relative",
        background: "#0b0b0d",
        borderRadius: isFullscreen ? 0 : 14,
        overflow: "hidden",
        aspectRatio: isFullscreen ? undefined : mobile ? "4 / 5" : "16 / 9",
        maxHeight: isFullscreen ? "100vh" : "72vh",
        minHeight: mobile ? undefined : 320,
        width: "100%",
        height: isFullscreen ? "100vh" : undefined,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
      onDoubleClick={showBig ? toggleFullscreen : undefined}
    >
      {/* PHÒNG HỌP 3D: liếc một cái là biết ai có mặt, ai đang phát biểu; có người chia sẻ màn hình thì chiếu ngay
          lên TV trong phòng. Chế độ gọn: không thanh công cụ, không chú giải; vẫn kéo chuột xoay được. */}
      <div className="stage-3d">
        <Room3DBoundary dark>
          <Suspense
            fallback={
              <Space
                orientation="vertical"
                align="center"
                size={6}
                style={{ position: "absolute", inset: 0, justifyContent: "center" }}
              >
                <DesktopOutlined style={{ fontSize: 40, color: "rgba(255,255,255,0.3)" }} />
                <Text style={{ color: "rgba(255,255,255,0.6)" }}>Đang dựng phòng 3D…</Text>
              </Space>
            }
          >
            <MeetingRoom3D
              meetingId={meetingId}
              compact
              showLabels={showNames}
              height="100%"
              currentUserId={user?.id}
              autoDirector={autoCam}
              share={tvShare}
              onShareClick={openBig}
            />
          </Suspense>
        </Room3DBoundary>
      </div>

      {showBig && (
        <div className="share-big">
          {shareStream ? (
            <ShareVideo stream={shareStream} />
          ) : (
            <div className="share-big__wait">Đang nhận hình từ {sharerName}…</div>
          )}
        </div>
      )}

      {/* Dãy "vật phẩm" mép trái: Tài liệu, Nghị sự — mở bảng nhỏ ngay trên màn họp */}
      <StageItemDock meetingId={meetingId} />

      {/* Thanh trên: ai đang chia sẻ · kết nối · toàn màn hình */}
      <div
        className="stage-bar"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          padding: "10px 14px",
          background: "linear-gradient(rgba(0,0,0,0.55), rgba(0,0,0,0))",
          pointerEvents: "none",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          {session && (
            <button
              type="button"
              className="stage-pill"
              style={{ pointerEvents: "auto", flex: "none" }}
              onClick={() => setBigShare(!showBig)}
            >
              {showBig ? <RollbackOutlined /> : <ExpandOutlined />} {showBig ? "Về phòng họp" : "Xem lớn"}
            </button>
          )}
          {session && (
            <>
              <span style={{ flex: "none", width: 8, height: 8, borderRadius: 4, background: "#ff4d4f", boxShadow: "0 0 0 3px rgba(255,77,79,0.25)" }} />
              <Text style={{ color: "#fff", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {sharerName} đang chia sẻ màn hình
              </Text>
            </>
          )}
          {!session && (
            <Text style={{ color: "rgba(255,255,255,0.75)", fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              Chưa có ai chia sẻ màn hình
            </Text>
          )}
        </div>
        <div style={{ display: "flex", flex: "none", alignItems: "center", gap: 6, pointerEvents: "auto" }}>
          <Popover
            placement="bottomRight"
            title="Kết nối trực tiếp"
            content={
              peers.length === 0 ? (
                <Text type="secondary">Chưa có ai khác trong phòng.</Text>
              ) : (
                <div style={{ display: "grid", gap: 6, minWidth: 220 }}>
                  {peers.map(([userId, st]) => (
                    <div key={userId} style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                      <span>{nameOf(userId)}</span>
                      <Text type={st === "connected" ? "success" : st === "failed" || st === "disconnected" ? "danger" : "secondary"}>
                        {PEER_STATE_LABEL[st]}
                      </Text>
                    </div>
                  ))}
                  {anyFailed && (
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      "Thất bại" = mạng/NAT chặn đường nối trực tiếp, không phải lỗi mic.
                    </Text>
                  )}
                </div>
              )
            }
          >
            <div className="stage-pill" style={{ cursor: "default", whiteSpace: "nowrap" }}>
              <span style={{ flex: "none", width: 8, height: 8, borderRadius: 4, background: connDot }} />
              <span>
                {peers.length === 0
                  ? "Chỉ có bạn"
                  : allIdle
                    ? `${peers.length} người trực tuyến`
                    : `${connectedCount}/${peers.length}${mobile && session ? "" : " đã nối"}`}
              </span>
            </div>
          </Popover>
          <Tooltip title={showNames ? "Ẩn tên trên đầu" : "Hiện tên trên đầu"}>
            <button
              type="button"
              className={`stage-pill${showNames ? "" : " is-off"}`}
              onClick={toggleNames}
              aria-label={showNames ? "Ẩn tên trên đầu" : "Hiện tên trên đầu"}
              aria-pressed={showNames}
            >
              <TagsOutlined />
            </button>
          </Tooltip>
          {!showBig && (
            <Tooltip title={autoCam ? "Tắt tự lia camera theo người nói" : "Bật tự lia camera theo người nói"}>
              <button
                type="button"
                className={`stage-pill${autoCam ? "" : " is-off"}`}
                onClick={toggleAutoCam}
                aria-label={autoCam ? "Tắt tự lia camera theo người nói" : "Bật tự lia camera theo người nói"}
                aria-pressed={autoCam}
              >
                <VideoCameraOutlined />
              </button>
            </Tooltip>
          )}
          <Tooltip title={isFullscreen ? "Thoát toàn màn hình (Esc)" : "Toàn màn hình"}>
            <button type="button" className="stage-pill" onClick={toggleFullscreen} aria-label="Toàn màn hình">
              {isFullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Thanh điều khiển nổi ở mép dưới */}
      <div
        className="stage-bar"
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          display: "flex",
          justifyContent: "center",
          padding: "28px 12px 14px",
          background: "linear-gradient(rgba(0,0,0,0), rgba(0,0,0,0.6))",
          pointerEvents: "none",
        }}
      >
        <div
          data-tour="stage-controls"
          style={{
            display: "flex",
            gap: 6,
            padding: 6,
            borderRadius: 999,
            background: "rgba(20,20,24,0.78)",
            backdropFilter: "blur(10px)",
            pointerEvents: "auto",
          }}
        >
          {/* Chưa được phép nói thì KHÔNG có nút mic / chia sẻ (không phải chỉ làm mờ). Máy chủ cũng khoá riêng. */}
          {canSpeak ? (
            <>
              <StageButton
                active={!myMuted}
                danger={myMuted}
                icon={myMuted ? <AudioMutedOutlined /> : <AudioOutlined />}
                label={myMuted ? "Bật mic" : "Tắt mic"}
                loading={micMutation.isPending}
                onClick={handleToggleMic}
              />
              {isSharing || (session && isModerator) ? (
                <StageButton
                  active={isSharing}
                  icon={<DesktopOutlined />}
                  label={isSharing ? "Dừng" : "Dừng chia sẻ"}
                  loading={shareStopMutation.isPending}
                  onClick={() => session && shareStopMutation.mutate(session.id)}
                />
              ) : (
                CAN_CAPTURE_SCREEN && (
                  <Tooltip
                    title={
                      session
                        ? `${sharerName} đang chia sẻ. Người này dừng thì bạn mới chia sẻ được.`
                        : 'Muốn chia sẻ kèm tiếng: trong hộp chọn của trình duyệt, chọn "Tab Chrome" hoặc "Toàn màn hình" rồi tick "Chia sẻ âm thanh" ("Cửa sổ" không có tiếng)'
                    }
                  >
                    {/* Tooltip cần một phần tử thật để bắt chuột */}
                    <span>
                      <StageButton
                        icon={<DesktopOutlined />}
                        label="Chia sẻ"
                        disabled={!!session}
                        loading={shareStartMutation.isPending}
                        onClick={() => void startShare()}
                      />
                    </span>
                  </Tooltip>
                )
              )}
            </>
          ) : (
            <div className="stage-lock" role="status">
              <LockOutlined />
              <span>{lockText}</span>
            </div>
          )}
          <StageButton
            inline={!canSpeak}
            active={!!myActiveRequest}
            icon={myTurn ? <CheckOutlined /> : <NotificationOutlined />}
            label={myTurn ? "Nói xong" : !myActiveRequest ? "Phát biểu" : approved ? "Rút lượt" : "Huỷ đăng ký"}
            loading={registerMutation.isPending || cancelMutation.isPending || finishMutation.isPending}
            onClick={handleToggleHand}
          />
          {isChair && (
            <StageButton danger icon={<StopOutlined />} label="Kết thúc" loading={endMutation.isPending} onClick={handleEnd} />
          )}
        </div>
      </div>
    </div>
  );
}

function ShareVideo({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.srcObject = stream;
    ref.current.play().catch(() => undefined);
  }, [stream]);
  // Luôn muted: tiếng của màn hình chia sẻ phát qua <audio> riêng (InMeetingTab), và video muted mới được tự chạy
  // khi người xem chưa bấm gì vào trang.
  return <video ref={ref} autoPlay playsInline muted />;
}

const PEER_STATE_LABEL: Record<PeerConnState, string> = {
  new: "chờ nối (nối khi có người bật mic)",
  connecting: "đang nối…",
  connected: "đã nối",
  disconnected: "mất kết nối",
  failed: "thất bại",
  closed: "đã đóng",
};

interface StageButtonProps {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
  loading?: boolean;
  /** Biểu tượng và chữ nằm ngang trong một viên — đứng cạnh dòng báo khoá mic cho cùng chiều cao. */
  inline?: boolean;
}

function StageButton({ icon, label, onClick, active, danger, disabled, loading, inline }: StageButtonProps) {
  const background = danger ? "#d9363e" : active ? "#1677ff" : "rgba(255,255,255,0.12)";
  if (inline)
    return (
      <Button
        shape="round"
        loading={loading}
        disabled={disabled}
        onClick={onClick}
        icon={icon}
        style={{ height: 44, padding: "0 18px", background, borderColor: "transparent", color: "#fff", fontSize: 13 }}
      >
        {label}
      </Button>
    );
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3, minWidth: 64 }}>
      {/* nhãn nằm dưới nút nên phải gắn tên cho chính nút (trình đọc màn hình, kiểm thử tự động) */}
      <Button
        shape="circle"
        aria-label={label}
        loading={loading}
        disabled={disabled}
        onClick={onClick}
        icon={icon}
        style={{
          width: 44,
          height: 44,
          background: disabled ? "rgba(255,255,255,0.06)" : background,
          borderColor: "transparent",
          color: disabled ? "rgba(255,255,255,0.35)" : "#fff",
          fontSize: 18,
        }}
      />
      <Text style={{ color: "rgba(255,255,255,0.8)", fontSize: 11, whiteSpace: "nowrap" }}>{label}</Text>
    </div>
  );
}
