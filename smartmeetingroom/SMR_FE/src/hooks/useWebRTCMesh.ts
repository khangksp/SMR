import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useAuth } from "@/hooks/useAuth";
import type { MediaGate } from "@/hooks/useSpeakingFloor";
import { emitWithAck, getSocket, type SocketAck } from "@/services/socketClient";
import { acquireMic, type MicLease } from "@/utils/sharedMic";

interface WebRTCSignal {
  meeting_id: number;
  from_user_id: number;
  from_sid: string;
  kind: "offer" | "answer" | "ice-candidate";
  payload: RTCSessionDescriptionInit | RTCIceCandidateInit;
}

interface JoinMeetingAck extends SocketAck {
  media_peers?: MediaPeer[];
}

/** Một THIẾT BỊ đang nối tiếng/hình. Cùng một người mở web lẫn app là hai thiết bị, mỗi nơi một kết nối. */
interface MediaPeer {
  sid: string;
  user_id: number;
}

/** Nhiều thiết bị của một người → báo trạng thái tốt nhất. */
const STATE_RANK: PeerConnState[] = ["connected", "connecting", "new", "disconnected", "failed", "closed"];

// STUN chỉ đủ khi 2 máy cùng mạng hoặc NAT "dễ"; máy qua 4G/hotspot (CGNAT) hay mạng cơ quan chặn
// UDP thì phải đi vòng qua TURN relay, không thì kết nối "failed" → không nghe/không thấy màn hình.
// Cắm TURN qua VITE_ICE_SERVERS (JSON mảng RTCIceServer), vd:
// [{"urls":"stun:stun.l.google.com:19302"},{"urls":["turn:turn.example.vn:3478","turns:turn.example.vn:5349"],"username":"u","credential":"p"}]
const DEFAULT_ICE_SERVERS: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];
function loadIceServers(): RTCIceServer[] {
  const raw = import.meta.env.VITE_ICE_SERVERS as string | undefined;
  if (!raw) return DEFAULT_ICE_SERVERS;
  try {
    const parsed = JSON.parse(raw) as RTCIceServer[];
    return Array.isArray(parsed) && parsed.length ? parsed : DEFAULT_ICE_SERVERS;
  } catch {
    console.warn("[WebRTC] VITE_ICE_SERVERS không phải JSON hợp lệ, dùng mặc định");
    return DEFAULT_ICE_SERVERS;
  }
}
const ICE_SERVERS = loadIceServers();

/** Trạng thái kết nối P2P tới từng người — để UI báo "đang nối / đã nối / thất bại" thay vì im lặng. */
export type PeerConnState = "new" | "connecting" | "connected" | "disconnected" | "failed" | "closed";

/** Ném ra khi mở mic / chia sẻ lúc chưa được phép nói. */
export class FloorLockedError extends Error {
  constructor() {
    super("Chưa tới lượt bạn phát biểu.");
    this.name = "FloorLockedError";
  }
}

/** WebRTC mesh cho 1 cuộc họp — mỗi trình duyệt nối trực tiếp (peer-to-peer) với từng người khác
 * đang có mặt trong room Socket.IO của cuộc họp (`meeting_<id>`, join với `media: true`). Tín hiệu
 * bắt tay (offer/answer/ICE) đi qua Socket.IO event `webrtc_signal` (BE chỉ relay, không hiểu nội
 * dung); âm thanh/hình sau khi kết nối được thì đi thẳng peer-to-peer, không qua server.
 *
 * Bootstrap mesh — cần cả 2 chiều để không bỏ sót ai:
 * 1. Người ĐÃ có mặt nhận `webrtc_peer_joined` khi có người mới vào → chủ động tạo kết nối tới
 *    người mới đó.
 * 2. Người MỚI vào tự gọi lại `join_meeting` (idempotent) với `media: true` để
 *    lấy `media_peers` — danh sách ai ĐÃ có mặt trước mình — rồi chủ động tạo kết nối tới từng
 *    người đó. Thiếu bước này thì người mới vào sẽ không bao giờ biết ai đã có mặt (họ không còn
 *    bắn `webrtc_peer_joined` cho người vào sau họ nữa), nên nếu người mới là người chia sẻ màn
 *    hình/mở mic thì track sẽ không có kết nối nào để gửi tới cho những người ĐÃ ở đó từ trước —
 *    đúng bug đã gặp: người xem sau thấy đen thui vì không có track nào tới được.
 *
 * Khoá phát biểu (`gate`, xem useSpeakingFloor): chưa được phép thì không mở được mic / chia sẻ, hết lượt là tự ngắt;
 * và máy này chỉ phát tiếng, chiếu hình của người mà MÁY CHỦ báo đang được phép — người kia có sửa trang web để lén
 * gửi tiếng sang thì ở đây cũng không phát ra. */
export function useWebRTCMesh(meetingId: number, gate: MediaGate) {
  const { user } = useAuth();
  const myUserId = user?.id;
  const { canSpeak, audible, sharerId } = gate;
  const gateRef = useRef(gate);
  useLayoutEffect(() => {
    gateRef.current = gate;
  });

  // Audio khoá theo "<user>:<sid>:<trackId>" vì 1 người có thể gửi NHIỀU luồng tiếng cùng lúc: mic + âm
  // thanh màn hình đang chia sẻ. Khoá theo user như trước thì luồng sau đè mất mic.
  const [rawAudioStreams, setRemoteAudioStreams] = useState<Map<string, MediaStream>>(new Map());
  const [rawVideoStreams, setRemoteVideoStreams] = useState<Map<string, { userId: number; stream: MediaStream }>>(new Map());
  const [localScreenStream, setLocalScreenStreamState] = useState<MediaStream | null>(null);
  /** Mic của chính mình đang mở (để đo mình có đang nói không — nhân vật 3D của mình cử động theo). */
  const [localMicStream, setLocalMicStream] = useState<MediaStream | null>(null);
  const [rawPeerStates, setPeerStates] = useState<Map<string, { userId: number; state: PeerConnState }>>(new Map());

  // Khoá theo sid của thiết bị bên kia
  const peersRef = useRef<Map<string, { userId: number; pc: RTCPeerConnection }>>(new Map());
  // ICE candidate tới trước offer/answer (bên kia bắn candidate ngay sau setLocalDescription, trước
  // khi emit SDP) → chưa có remoteDescription thì addIceCandidate lỗi và candidate mất luôn. Xếp hàng
  // rồi nạp sau khi setRemoteDescription xong.
  const pendingCandidatesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const micStreamRef = useRef<MediaStream | null>(null);
  const micLeaseRef = useRef<MicLease | null>(null);
  const micOpeningRef = useRef(false);
  /** Trạng thái mic MONG MUỐN sau cùng — tắt trong lúc trình duyệt còn đang hỏi quyền thì mở xong phải đóng lại. */
  const micWantedRef = useRef(false);
  const screenStreamRef = useRef<MediaStream | null>(null);

  const emitSignal = useCallback(
    (toSid: string, kind: WebRTCSignal["kind"], payload: WebRTCSignal["payload"]) => {
      getSocket().emit("webrtc_signal", { meeting_id: meetingId, to_sid: toSid, kind, payload });
    },
    [meetingId],
  );

  const getOrCreatePeer = useCallback(
    ({ sid, user_id: peerUserId }: MediaPeer) => {
      const existing = peersRef.current.get(sid);
      if (existing) return existing.pc;

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      peersRef.current.set(sid, { userId: peerUserId, pc });
      // Ghi ngay "chờ nối": chưa ai bật mic / chia sẻ thì chưa có gì để nối (kết nối chỉ thương lượng khi có
      // tiếng / hình) — vẫn phải đếm người đó là đang trực tuyến, không thì ô kết nối báo nhầm "Chỉ có bạn".
      setPeerStates((prev) => (prev.has(sid) ? prev : new Map(prev).set(sid, { userId: peerUserId, state: "new" })));

      pc.onicecandidate = (e) => {
        if (e.candidate) emitSignal(sid, "ice-candidate", e.candidate.toJSON());
      };

      pc.onconnectionstatechange = () => {
        console.info(`[WebRTC] peer ${peerUserId}: ${pc.connectionState}`);
        setPeerStates((prev) => new Map(prev).set(sid, { userId: peerUserId, state: pc.connectionState }));
        if (pc.connectionState === "failed") {
          // Thử lại 1 lần bằng ICE restart (đổi mạng, NAT đóng...) — không thì bên kia đen/im mãi.
          pc.restartIce();
        }
      };
      pc.oniceconnectionstatechange = () => {
        console.info(`[WebRTC] ice ${peerUserId}: ${pc.iceConnectionState}`);
      };

      pc.ontrack = (e) => {
        if (e.track.kind === "audio") {
          if (peerUserId === myUserId) return; // máy khác của chính mình: phát ra là vọng lại giọng mình
          // Mỗi track tiếng → 1 MediaStream riêng để <audio> phát độc lập (mic và tiếng màn hình).
          const key = `${peerUserId}:${sid}:${e.track.id}`;
          const add = () => setRemoteAudioStreams((prev) => new Map(prev).set(key, new MediaStream([e.track])));
          const remove = () =>
            setRemoteAudioStreams((prev) => {
              if (!prev.has(key)) return prev;
              const next = new Map(prev);
              next.delete(key);
              return next;
            });
          add();
          e.track.addEventListener("ended", remove);
          // Bên kia removeTrack → track bên này chỉ "mute" (không "ended"); mạng chập chờn cũng mute
          // rồi unmute → gỡ khi mute, gắn lại khi unmute.
          e.track.addEventListener("mute", remove);
          e.track.addEventListener("unmute", add);
          return;
        }
        const stream = e.streams[0] ?? new MediaStream([e.track]);
        const addVideo = () => setRemoteVideoStreams((prev) => new Map(prev).set(sid, { userId: peerUserId, stream }));
        const removeVideo = () =>
          setRemoteVideoStreams((prev) => {
            if (prev.get(sid)?.stream !== stream) return prev;
            const next = new Map(prev);
            next.delete(sid);
            return next;
          });
        addVideo();
        e.track.addEventListener("ended", removeVideo);
        e.track.addEventListener("mute", removeVideo);
        e.track.addEventListener("unmute", addVideo);
      };

      pc.onnegotiationneeded = async () => {
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          if (pc.localDescription) emitSignal(sid, "offer", pc.localDescription);
        } catch (err) {
          console.error("WebRTC: lỗi khi tạo offer:", err);
        }
      };

      for (const stream of [micStreamRef.current, screenStreamRef.current]) {
        if (!stream) continue;
        for (const track of stream.getTracks()) pc.addTrack(track, stream);
      }

      return pc;
    },
    [emitSignal, myUserId],
  );

  const closePeer = useCallback((sid: string) => {
    peersRef.current.get(sid)?.pc.close();
    peersRef.current.delete(sid);
    pendingCandidatesRef.current.delete(sid);
    setPeerStates((prev) => {
      if (!prev.has(sid)) return prev;
      const next = new Map(prev);
      next.delete(sid);
      return next;
    });
    setRemoteAudioStreams((prev) => {
      const next = new Map(prev);
      for (const key of prev.keys()) if (key.split(":")[1] === sid) next.delete(key);
      return next.size === prev.size ? prev : next;
    });
    setRemoteVideoStreams((prev) => {
      if (!prev.has(sid)) return prev;
      const next = new Map(prev);
      next.delete(sid);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!myUserId || !Number.isFinite(meetingId)) return;
    const socket = getSocket();

    const onJoined = (data: MediaPeer & { meeting_id: number }) => {
      if (data.meeting_id !== meetingId) return;
      closePeer(data.sid); // bên kia đóng rồi mở lại màn họp: kết nối cũ đã chết, phải nối mới
      getOrCreatePeer(data);
    };

    const onLeft = (data: MediaPeer & { meeting_id: number }) => {
      if (data.meeting_id === meetingId) closePeer(data.sid);
    };

    const flushCandidates = async (sid: string, pc: RTCPeerConnection) => {
      const queued = pendingCandidatesRef.current.get(sid) ?? [];
      pendingCandidatesRef.current.delete(sid);
      for (const c of queued) {
        try {
          await pc.addIceCandidate(c);
        } catch (err) {
          console.warn("[WebRTC] bỏ candidate lỗi", err);
        }
      }
    };

    const onSignal = async (data: WebRTCSignal) => {
      if (data.meeting_id !== meetingId) return;
      const sid = data.from_sid;
      const pc = getOrCreatePeer({ sid, user_id: data.from_user_id });

      try {
        if (data.kind === "offer") {
          // "polite peer" đơn giản theo sid — bên có sid lớn hơn nhường (bỏ qua offer va chạm)
          // để tránh cả 2 bên cùng gửi offer 1 lúc làm kẹt trạng thái đàm phán (glare).
          const polite = (socket.id ?? "") > sid;
          const collision = pc.signalingState !== "stable";
          if (collision && !polite) return;
          if (collision) await pc.setLocalDescription({ type: "rollback" });

          await pc.setRemoteDescription(data.payload as RTCSessionDescriptionInit);
          await flushCandidates(sid, pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          if (pc.localDescription) emitSignal(sid, "answer", pc.localDescription);
        } else if (data.kind === "answer") {
          if (pc.signalingState !== "have-local-offer") return; // answer trễ/lặp — bỏ qua thay vì ném lỗi
          await pc.setRemoteDescription(data.payload as RTCSessionDescriptionInit);
          await flushCandidates(sid, pc);
        } else if (data.kind === "ice-candidate") {
          if (!pc.remoteDescription) {
            const list = pendingCandidatesRef.current.get(sid) ?? [];
            list.push(data.payload as RTCIceCandidateInit);
            pendingCandidatesRef.current.set(sid, list);
            return;
          }
          await pc.addIceCandidate(data.payload as RTCIceCandidateInit);
        }
      } catch (err) {
        console.error("[WebRTC] lỗi xử lý tín hiệu", data.kind, err);
      }
    };

    let cancelled = false;
    // Mỗi lần nối lại là một sid mới, máy chủ và mọi người đã bỏ kết nối cũ → dựng lại từ đầu
    const join = () => {
      for (const sid of [...peersRef.current.keys()]) closePeer(sid);
      emitWithAck<JoinMeetingAck>("join_meeting", { meeting_id: meetingId, media: true }).then((ack) => {
        if (cancelled || ack.status !== "ok") return;
        for (const peer of ack.media_peers ?? []) getOrCreatePeer(peer);
      });
    };

    socket.on("connect", join);
    socket.on("webrtc_peer_joined", onJoined);
    socket.on("webrtc_peer_left", onLeft);
    socket.on("webrtc_signal", onSignal);
    if (socket.connected) join();

    return () => {
      cancelled = true;
      socket.off("connect", join);
      socket.off("webrtc_peer_joined", onJoined);
      socket.off("webrtc_peer_left", onLeft);
      socket.off("webrtc_signal", onSignal);
    };
  }, [meetingId, myUserId, getOrCreatePeer, closePeer, emitSignal]);

  // Đóng hết kết nối + tắt camera/mic thật khi rời trang cuộc họp. Cố ý đọc .current TRỰC TIẾP lúc
  // unmount (không snapshot lúc mount) vì các ref này bị mutate suốt vòng đời component (mic/share
  // bật/tắt nhiều lần) — cleanup cần dọn đúng những gì đang hoạt động tại thời điểm rời trang.
  useEffect(() => {
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      for (const { pc } of peersRef.current.values()) pc.close();
      // eslint-disable-next-line react-hooks/exhaustive-deps
      peersRef.current.clear();
      // eslint-disable-next-line react-hooks/exhaustive-deps
      micLeaseRef.current?.release();
      // eslint-disable-next-line react-hooks/exhaustive-deps
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const setLocalMicEnabled = useCallback(async (enabled: boolean) => {
    if (enabled) {
      if (!gateRef.current.canSpeak) throw new FloorLockedError();
      micWantedRef.current = true;
      if (micStreamRef.current || micOpeningRef.current) return;
      // Dùng chung một lần mở micro với bộ ghi âm lượt phát biểu (xem utils/sharedMic.ts).
      micOpeningRef.current = true;
      let lease: MicLease;
      try {
        lease = await acquireMic();
      } finally {
        micOpeningRef.current = false;
      }
      // trong lúc chờ quyền micro: đã bấm tắt, hoặc hết lượt
      if (!micWantedRef.current || !gateRef.current.canSpeak) {
        lease.release();
        if (!gateRef.current.canSpeak) throw new FloorLockedError();
        return;
      }
      micLeaseRef.current = lease;
      const stream = lease.stream;
      micStreamRef.current = stream;
      setLocalMicStream(stream);
      for (const { pc } of peersRef.current.values()) {
        for (const track of stream.getTracks()) pc.addTrack(track, stream);
      }
    } else {
      micWantedRef.current = false;
      const stream = micStreamRef.current;
      if (!stream) return;
      micStreamRef.current = null;
      setLocalMicStream(null);
      for (const track of stream.getTracks()) {
        for (const { pc } of peersRef.current.values()) {
          const sender = pc.getSenders().find((s) => s.track === track);
          if (sender) pc.removeTrack(sender);
        }
      }
      micLeaseRef.current?.release();
      micLeaseRef.current = null;
    }
  }, []);

  const setLocalScreenShare = useCallback(async (enabled: boolean) => {
    if (enabled) {
      if (!gateRef.current.canSpeak) throw new FloorLockedError();
      if (screenStreamRef.current) return;
      // audio: true → Chrome hiện ô "Chia sẻ âm thanh" trong hộp chọn (có ở "Tab Chrome" và "Toàn màn
      // hình"; "Cửa sổ" trên Windows không hỗ trợ tiếng). Người dùng không tick thì stream chỉ có video.
      const stream = await navigator.mediaDevices.getDisplayMedia({
        // Full HD là đủ đọc chữ; màn 4K gửi nguyên cỡ cho từng người dự thì nghẽn đường truyền
        video: { width: { max: 1920 }, height: { max: 1080 }, frameRate: { ideal: 15, max: 30 } },
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      // chọn màn hình xong thì đã hết lượt
      if (!gateRef.current.canSpeak) {
        stream.getTracks().forEach((t) => t.stop());
        throw new FloorLockedError();
      }
      // màn hình trình chiếu chủ yếu là chữ: mạng yếu thì giảm số khung hình chứ đừng làm nhoè
      for (const t of stream.getVideoTracks()) t.contentHint = "detail";
      screenStreamRef.current = stream;
      setLocalScreenStreamState(stream);
      for (const { pc } of peersRef.current.values()) {
        for (const track of stream.getTracks()) pc.addTrack(track, stream);
      }
      // Người dùng có thể dừng share bằng nút "Stop sharing" gốc của trình duyệt thay vì nút
      // trong app — cập nhật lại state để UI (và DB, qua effect ở MeetingStage) biết mà đóng
      // session cho khớp.
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (screenStreamRef.current !== stream) return; // đã bị thay bằng lượt share khác
        screenStreamRef.current = null;
        setLocalScreenStreamState(null);
      });
    } else {
      const stream = screenStreamRef.current;
      if (!stream) return;
      screenStreamRef.current = null;
      setLocalScreenStreamState(null);
      for (const track of stream.getTracks()) {
        track.stop();
        for (const { pc } of peersRef.current.values()) {
          const sender = pc.getSenders().find((s) => s.track === track);
          if (sender) pc.removeTrack(sender);
        }
      }
    }
  }, []);

  // Vừa mất quyền nói (hết lượt, bị thu lại, hết họp): ngắt mic + màn hình ngay tại máy này, không đợi sự kiện khác.
  useEffect(() => {
    if (canSpeak) return;
    void setLocalMicEnabled(false);
    void setLocalScreenShare(false);
  }, [canSpeak, setLocalMicEnabled, setLocalScreenShare]);

  // Chỉ đưa ra tiếng / hình của người đang được phép nói (theo máy chủ)
  const remoteAudioStreams = useMemo(
    () =>
      new Map(
        [...rawAudioStreams].filter(([key]) => {
          const userId = Number(key.split(":")[0]);
          return audible.has(userId) || userId === sharerId; // tiếng của màn hình đang chia sẻ
        }),
      ),
    [rawAudioStreams, audible, sharerId],
  );
  const remoteVideoStreams = useMemo(
    () => new Map([...rawVideoStreams.values()].filter((v) => v.userId === sharerId).map((v) => [v.userId, v.stream])),
    [rawVideoStreams, sharerId],
  );
  /** Theo người, không tính máy khác của chính mình. */
  const peerStates = useMemo(() => {
    const out = new Map<number, PeerConnState>();
    for (const { userId, state } of rawPeerStates.values()) {
      const cur = out.get(userId);
      if (userId !== myUserId && (!cur || STATE_RANK.indexOf(state) < STATE_RANK.indexOf(cur))) out.set(userId, state);
    }
    return out;
  }, [rawPeerStates, myUserId]);

  /** Bộ nhận tiếng của từng người — để đọc mức âm trong gói RTP (useVoiceActivity), không cần Web Audio. */
  const getAudioReceivers = useCallback(() => {
    const out: { userId: number; receiver: RTCRtpReceiver }[] = [];
    for (const { userId, pc } of peersRef.current.values()) {
      if (pc.connectionState === "closed") continue;
      const { audible: ok, sharerId: sharer } = gateRef.current;
      if (!ok.has(userId) && userId !== sharer) continue; // người chưa được nói: nhân vật cũng không cử động theo
      for (const receiver of pc.getReceivers()) if (receiver.track?.kind === "audio") out.push({ userId, receiver });
    }
    return out;
  }, []);

  return {
    getAudioReceivers,
    remoteAudioStreams,
    remoteVideoStreams,
    localScreenStream,
    localMicStream,
    peerStates,
    setLocalMicEnabled,
    setLocalScreenShare,
  };
}
