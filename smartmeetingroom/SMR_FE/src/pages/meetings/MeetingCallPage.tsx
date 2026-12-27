import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type React from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";

import { ApiClientError, setEmbeddedToken, setUnauthorizedHandler } from "@/api/client";
import { StageItemDock } from "@/features/meetings/StageItemDock";
import { TurnNotice } from "@/features/meetings/TurnNotice";
import { MeetingRoom3D, Room3DBoundary } from "@/features/room3d/lazyRoom3D";
import { readAutoCam } from "@/features/room3d/autoCam";
import { hold3DRender } from "@/features/room3d/renderPause";
import { useAuth } from "@/hooks/useAuth";
import { useMeeting } from "@/hooks/useMeeting";
import { invalidateAttendanceViews, useMeetingParticipants } from "@/hooks/useMeetingParticipants";
import { useMeetingRoom } from "@/hooks/useMeetingRoom";
import { useSocketEvent } from "@/hooks/useSocketEvent";
import { useSpeakingFloor } from "@/hooks/useSpeakingFloor";
import { useSpeakingQueue } from "@/hooks/useSpeakingQueue";
import { useSpeakingTurnRecorder } from "@/hooks/useSpeakingTurnRecorder";
import { useVoiceActivity } from "@/hooks/useVoiceActivity";
import { FloorLockedError, useWebRTCMesh } from "@/hooks/useWebRTCMesh";
import { attendanceService } from "@/services/attendanceService";
import { micStateService } from "@/services/micStateService";
import { connectSocket, getSocket } from "@/services/socketClient";
import { speakingRequestService } from "@/services/speakingRequestService";
import { TrangThaiPhatBieu } from "@/types";
import { isSpeakingNow } from "@/types/speakingRequest";

/** "audio" = chỉ nghe (app thu gọn thành thanh dưới đáy); "room" = phòng họp 3D toàn màn hình (app xoay ngang). */
type CallView = "audio" | "room";

/** Cầu nối với app điện thoại (react-native-webview): có thì đang chạy NHÚNG trong app. */
type RNBridge = { postMessage: (data: string) => void };
declare global {
  interface Window {
    ReactNativeWebView?: RNBridge;
    /** App gọi vào: đổi mic, đưa token mới, đổi chế độ xem, giơ tay phát biểu, rời phòng. */
    __smrCall?: {
      setMuted: (muted: boolean) => void;
      setToken: (token: string) => void;
      setView: (view: CallView) => void;
      toggleHand: () => void;
      leave: () => void;
    };
  }
}
const post = (msg: Record<string, unknown>) => window.ReactNativeWebView?.postMessage(JSON.stringify(msg));

/** Cùng khoá với màn Trong cuộc họp trên web (MeetingStage): ẩn/hiện tên trên đầu nhân vật. */
const NAMES_KEY = "smr.stage.showNames";

/**
 * "Phòng nghe" cho điện thoại: vào họp trực tuyến (nghe + nói) bằng chính các hook của màn Trong cuộc họp
 * (useWebRTCMesh, mic dùng chung, tự ghi âm lượt phát biểu) nên người trên app và người trên web nối với nhau
 * như nhau.
 *
 * App (APP_SMR_FE/features/meeting/MeetingCallBar.tsx) nhúng trang này vào WebView, chỉ đưa ACCESS token (refresh
 * token của app xoay vòng — đưa vào đây thì app bị đăng xuất) → hết hạn thì báo `need_token`, app đưa token mới.
 * Hai chế độ: "room" dựng phòng họp 3D + kẹp tài liệu như sân khấu trên web (app xoay ngang), "audio" bỏ hẳn phần
 * 3D cho nhẹ máy khi app thu nhỏ về thanh dưới đáy. Trạng thái báo ngược về app qua postMessage.
 * Khoá phát biểu như trên web: chưa được đồng ý / chưa tới lượt thì không mở được mic (useSpeakingFloor).
 */
export function MeetingCallPage() {
  const meetingId = Number(useParams().id);
  const [params] = useSearchParams();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const embedded = !!window.ReactNativeWebView;
  const [view, setView] = useState<CallView>(params.get("view") === "room" ? "room" : "audio");
  // App xoay ngang bằng cách quay khung: mép trái trang là đỉnh máy (camera đục lỗ) → chừa chừng này px
  const cut = Math.min(Math.max(Number(params.get("cut")) || 0, 0), 64);
  // khung đọc tài liệu vẽ thẳng vào <body> (ngoài .call-room) → đặt biến chừa chỗ camera ở gốc trang
  useEffect(() => {
    document.documentElement.style.setProperty("--cut", `${view === "room" ? cut : 0}px`);
    return () => {
      document.documentElement.style.removeProperty("--cut");
    };
  }, [cut, view]);

  useMeetingRoom(meetingId);
  const floor = useSpeakingFloor(meetingId);
  const { live, canSpeak, myTurn, isNext, mine: myRequest, myMuted, session } = floor;
  const { getAudioReceivers, remoteAudioStreams, remoteVideoStreams, localMicStream, peerStates, setLocalMicEnabled } =
    useWebRTCMesh(meetingId, floor);
  // Ai đang nói thật → nhân vật 3D cử động theo; chỉ đo khi đang mở phòng 3D
  useVoiceActivity(getAudioReceivers, localMicStream, user?.id, view === "room");
  const { data: meeting } = useMeeting(meetingId);
  // Trang này nằm ngoài AppLayout nên phải tự nghe tin cuộc họp bắt đầu / kết thúc
  useSocketEvent<{ meeting_id: number }>("meeting_status_changed", (data) => {
    if (data.meeting_id === meetingId) queryClient.invalidateQueries({ queryKey: ["meeting", meetingId] });
  });
  const ended = meeting?.trang_thai === "DA_KET_THUC" || meeting?.trang_thai === "DA_HUY";
  const { data: participants } = useMeetingParticipants(meetingId);
  const { data: queue } = useSpeakingQueue(meetingId);
  const turn = useSpeakingTurnRecorder({ meetingId, queue, userId: user?.id, enabled: live });

  const speaker = queue?.find(isSpeakingNow);
  const hand = !myRequest ? "none" : myRequest.trang_thai === TrangThaiPhatBieu.DA_CHAP_NHAN ? "accepted" : "waiting";
  const peers = Array.from(peerStates.values());
  const connected = peers.filter((s) => s === "connected").length;
  const shareStream = session ? remoteVideoStreams.get(session.user_id) : undefined;
  const sharerName = session
    ? session.user_id === user?.id
      ? "Bạn"
      : (participants?.find((p) => p.user_id === session.user_id)?.user?.ho_va_ten ?? "Một người")
    : "";
  // Màn hình chia sẻ chiếu lên TV trong phòng 3D; chạm vào TV (hoặc nút Xem lớn) thì phóng to
  const tvShare = useMemo(
    () => (session ? { stream: shareStream ?? null, name: sharerName } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session?.id, shareStream, sharerName],
  );
  const [bigShare, setBigShare] = useState(false);
  const openBig = useCallback(() => setBigShare(true), []);
  const showBig = view === "room" && bigShare && !!session;
  useEffect(() => {
    if (!session) setBigShare(false);
  }, [session]);
  useEffect(() => (showBig ? hold3DRender() : undefined), [showBig]);
  const [error, setError] = useState<string | null>(null);
  const speakerName = speaker ? (speaker.user_id === user?.id ? "Bạn" : (speaker.user?.ho_va_ten ?? "Một người")) : null;

  // Vào phòng nghe là điểm danh trực tuyến luôn (như màn Trong cuộc họp trên web)
  const checked = useRef(false);
  useEffect(() => {
    if (checked.current || !Number.isFinite(meetingId)) return;
    checked.current = true;
    attendanceService
      .autoCheckInOnline(meetingId)
      .then(() => invalidateAttendanceViews(queryClient, meetingId))
      .catch(() => undefined);
  }, [meetingId, queryClient]);

  // Mic thật theo trạng thái trên máy chủ (Chủ trì / Thư ký tắt hộ, hết lượt cũng theo)
  useEffect(() => {
    setLocalMicEnabled(!myMuted && canSpeak).catch(() => setError("Không mở được micro — hãy cho ứng dụng quyền micro."));
  }, [myMuted, canSpeak, setLocalMicEnabled]);

  const setMuted = async (muted: boolean) => {
    setError(null);
    try {
      if (!muted) await setLocalMicEnabled(true);
    } catch (err) {
      setError(
        err instanceof FloorLockedError
          ? "Mic đang khoá. Đăng ký phát biểu, được đồng ý và tới lượt thì mới bật được."
          : "Không bật được micro. Kiểm tra quyền micro của ứng dụng.",
      );
      return;
    }
    try {
      await micStateService.setState(meetingId, muted);
      queryClient.invalidateQueries({ queryKey: ["mic-states", meetingId] });
    } catch (err) {
      if (!muted) void setLocalMicEnabled(false); // máy chủ không cho → đóng micro lại
      setError(err instanceof ApiClientError ? err.message : "Không đổi được trạng thái micro.");
    }
  };
  // được mở khoá rồi thì bỏ dòng báo lỗi khoá cũ
  useEffect(() => {
    if (canSpeak) setError(null);
  }, [canSpeak]);

  const toggleHand = async () => {
    setError(null);
    try {
      if (myTurn && myRequest) await speakingRequestService.markSpoken(meetingId, myRequest.id); // nói xong
      else if (myRequest) await speakingRequestService.cancel(meetingId, myRequest.id);
      else await speakingRequestService.register(meetingId);
      queryClient.invalidateQueries({ queryKey: ["speaking-queue", meetingId] });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không đăng ký phát biểu được.");
    }
  };

  const actions = useRef({ setMuted, toggleHand });
  actions.current = { setMuted, toggleHand };

  // ---- cầu nối với app ----
  // điện thoại vừa ngủ dậy, token đã hết hạn nên máy chủ từ chối kết nối: xin app token mới, setToken bên dưới nối lại
  useSocketEvent("connect_error", () => {
    if (embedded && !getSocket().active) post({ type: "need_token" });
  });
  useEffect(() => {
    if (!embedded) return;
    // hết hạn token: xin app token mới thay vì chuyển sang trang đăng nhập
    setUnauthorizedHandler(() => post({ type: "need_token" }));
    window.__smrCall = {
      setMuted: (m) => actions.current.setMuted(m),
      setToken: (t) => {
        setEmbeddedToken(t);
        connectSocket();
        queryClient.invalidateQueries();
      },
      setView: (v) => setView(v === "room" ? "room" : "audio"),
      toggleHand: () => actions.current.toggleHand(),
      leave: () => setLocalMicEnabled(false).catch(() => undefined),
    };
    post({ type: "ready" });
    return () => {
      delete window.__smrCall;
    };
  }, [embedded, queryClient, setLocalMicEnabled]);

  const state = useMemo(
    () => ({
      type: "state",
      live,
      view,
      muted: myMuted,
      online: peers.length,
      connected,
      speaker: speakerName,
      sharing: !!shareStream,
      hand,
      // app ẩn nút mic khi chưa được nói, và nhắc "sắp tới lượt" cả khi đang thu nhỏ
      canSpeak,
      turn: myTurn ? "now" : isNext ? "next" : "none",
      waitingFor: myRequest?.cho_nguoi ?? null,
      recording: turn.phase === "recording",
      error,
      // Hết họp: app chép thẳng hai giá trị này vào trạng thái phòng họp nên tự rời phòng, về màn chi tiết
      ...(ended && { inCall: false, room: false }),
    }),
    [ended, live, view, myMuted, peers.length, connected, speakerName, shareStream, hand, canSpeak, myTurn, isNext, myRequest?.cho_nguoi, turn.phase, error],
  );
  useEffect(() => {
    if (embedded) post(state);
  }, [embedded, state]);

  // Chạm nhẹ (không kéo xoay phòng, không trúng nút) → app ẩn/hiện thanh nút nổi, như Google Meet
  const tapStart = useRef<{ x: number; y: number; t: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    tapStart.current = { x: e.clientX, y: e.clientY, t: performance.now() };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const s = tapStart.current;
    tapStart.current = null;
    if (!embedded || !s || (e.target as HTMLElement).closest("button, a, [role=button], video, .clip-overlay")) return;
    if (Math.hypot(e.clientX - s.x, e.clientY - s.y) < 10 && performance.now() - s.t < 350) post({ type: "tap" });
  };

  const notes = (
    <>
      {turn.phase === "recording" && <div className="call-note call-note--rec">● Đang ghi âm lượt phát biểu của bạn</div>}
      {turn.message && (
        <div className="call-note call-note--err">
          {turn.message} {turn.retry && <button onClick={turn.retry}>Gửi lại</button>}
        </div>
      )}
      {error && <div className="call-note call-note--err">{error}</div>}
    </>
  );

  return (
    <div
      className={view === "room" ? "call-room" : "call-page"}
      style={view === "room" ? ({ "--cut": `${cut}px` } as React.CSSProperties) : undefined}
      onPointerDown={view === "room" ? onPointerDown : undefined}
      onPointerUp={view === "room" ? onPointerUp : undefined}
    >
      {view === "room" ? (
        <>
          <div className="stage-3d">
            <Room3DBoundary dark>
              <Suspense fallback={<div className="call-room-loading">Đang dựng phòng 3D…</div>}>
                <MeetingRoom3D
                  meetingId={meetingId}
                  compact
                  showLabels={readShowNames()}
                  height="100%"
                  currentUserId={user?.id}
                  autoDirector={readAutoCam()}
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
          {session && (
            <button
              type="button"
              className="stage-pill"
              style={{ position: "absolute", right: 56, top: 12, zIndex: 5 }}
              onClick={() => setBigShare((v) => !v)}
            >
              {showBig ? "Về phòng họp" : "Xem lớn"}
            </button>
          )}
          {/* Kẹp tài liệu + chương trình họp như sân khấu trên web */}
          <StageItemDock meetingId={meetingId} compact />
          <div className="call-room-top">
            <div className="call-room-title">{meeting?.tieu_de ?? "Cuộc họp"}</div>
            <div className="call-room-meta">
              {speakerName ? (
                <>
                  <span className="call-dot" /> {speakerName} đang phát biểu
                </>
              ) : session ? (
                `${sharerName} đang chia sẻ màn hình`
              ) : (
                `${peers.length + 1} người trực tuyến`
              )}
            </div>
          </div>
          <div className="call-room-notes">{notes}</div>
        </>
      ) : (
        <>
          <div className="call-head">
            <div className="call-title">{meeting?.tieu_de ?? "Cuộc họp"}</div>
            <div className="call-sub">
              {!meeting ? "Đang vào phòng…" : !live ? "Cuộc họp chưa diễn ra hoặc đã kết thúc" : `${peers.length + 1} người trong phòng trực tuyến`}
            </div>
          </div>

          {shareStream ? (
            <ShareVideo stream={shareStream} />
          ) : (
            <div className="call-speaker">
              {speakerName ? (
                <>
                  <span className="call-dot" /> Đang phát biểu: <b>{speakerName}</b>
                </>
              ) : (
                "Chưa ai phát biểu"
              )}
            </div>
          )}

          {notes}

          {!embedded && canSpeak && (
            <button type="button" className={`call-mic${myMuted ? "" : " is-on"}`} disabled={!live} onClick={() => setMuted(!myMuted)}>
              {myMuted ? "Bật micro" : "Tắt micro"}
            </button>
          )}
        </>
      )}

      {live && <TurnNotice meetingId={meetingId} onMic={() => void setMuted(false)} />}

      {/* luôn ở cuối, không đổi chỗ khi đổi chế độ xem → tiếng không bị ngắt */}
      {Array.from(remoteAudioStreams.entries()).map(([key, stream]) => (
        <RemoteAudio key={key} stream={stream} />
      ))}
    </div>
  );
}

function readShowNames() {
  try {
    return localStorage.getItem(NAMES_KEY) !== "0";
  } catch {
    return true;
  }
}

function RemoteAudio({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.srcObject = stream;
    ref.current.play().catch(() => undefined);
  }, [stream]);
  return <audio ref={ref} autoPlay playsInline />;
}

function ShareVideo({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.srcObject = stream;
    ref.current.play().catch(() => undefined);
  }, [stream]);
  return <video ref={ref} className="call-share" autoPlay playsInline muted />;
}
