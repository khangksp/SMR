import { useEffect, useRef } from "react";

import { setSceneTalking } from "@/features/room3d/readingStore";

/** Mức âm coi là đang nói (tuyến tính 0..1, 1 = 0 dBov; ~0,025 ≈ −32 dBov). Dưới mức này là ồn nền / hơi thở. */
const TALK_LEVEL = 0.025;
/** Ngừng nói quá chừng này mới thôi cử chỉ (giữa các từ, các câu có khoảng lặng ngắn). */
const HOLD_MS = 700;
const TICK_MS = 120;

type Receivers = () => { userId: number; receiver: RTCRtpReceiver }[];

/**
 * Ai đang THỰC SỰ nói → ghi tập user_id vào readingStore → nhân vật 3D làm cử chỉ nói, kể cả khi người đó không có
 * lượt phát biểu được duyệt (Chủ trì, Thư ký nói thẳng). Mỗi máy tự đo trên tiếng mình nhận — không gửi gì lên máy chủ.
 *  - Người khác: đọc MỨC ÂM SẴN TRONG GÓI RTP (`getSynchronizationSources().audioLevel`, phần mở rộng ssrc-audio-level
 *    Chrome tự bật). KHÔNG dùng Web Audio: trên Android (WebView của app) luồng nhận qua WebRTC đưa vào Web Audio chỉ
 *    ra im lặng dù loa vẫn phát.
 *  - Chính mình: đo mic bằng Web Audio (luồng tại máy thì đo được).
 */
export function useVoiceActivity(
  getAudioReceivers: Receivers,
  localMicStream: MediaStream | null,
  myUserId: number | undefined,
  enabled = true,
) {
  const lastLoud = useRef<Map<number, number>>(new Map());
  const local = useRef<{ ctx: AudioContext; an: AnalyserNode; buf: Float32Array<ArrayBuffer> } | null>(null);

  // Bộ đo mic của mình
  useEffect(() => {
    if (!enabled || !localMicStream || !localMicStream.getAudioTracks().length) return;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    ctx.resume().catch(() => undefined);
    const source = ctx.createMediaStreamSource(localMicStream);
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    source.connect(an); // không nối ra loa
    local.current = { ctx, an, buf: new Float32Array(an.fftSize) };
    return () => {
      local.current = null;
      source.disconnect();
      ctx.close().catch(() => undefined);
    };
  }, [enabled, localMicStream]);

  // Đo định kỳ
  useEffect(() => {
    if (!enabled) {
      setSceneTalking(new Set());
      return;
    }
    let prev = "";
    const timer = window.setInterval(() => {
      const now = performance.now();
      const epoch = performance.timeOrigin + now;
      for (const { userId, receiver } of getAudioReceivers()) {
        for (const src of receiver.getSynchronizationSources?.() ?? []) {
          // chỉ tính gói vừa phát (người kia tắt mic thì mức âm cuối cùng còn treo lại đó)
          const fresh = Math.abs(epoch - src.timestamp) < 600 || Math.abs(Date.now() - src.timestamp) < 600;
          if (fresh && (src.audioLevel ?? 0) > TALK_LEVEL) lastLoud.current.set(userId, now);
        }
      }
      const me = local.current;
      if (me && myUserId != null) {
        me.an.getFloatTimeDomainData(me.buf);
        let sum = 0;
        for (let i = 0; i < me.buf.length; i++) sum += me.buf[i] * me.buf[i];
        if (Math.sqrt(sum / me.buf.length) > TALK_LEVEL) lastLoud.current.set(myUserId, now);
      }
      const talking = new Set<number>();
      for (const [userId, at] of lastLoud.current) {
        if (now - at < HOLD_MS) talking.add(userId);
        else lastLoud.current.delete(userId);
      }
      const key = [...talking].sort().join(",");
      if (key !== prev) {
        prev = key;
        setSceneTalking(talking);
        // để kiểm thử tự động / soi máy thật đọc được ai đang nói (không hiện gì trên giao diện)
        document.documentElement.dataset.smrTalking = key;
      }
    }, TICK_MS);
    return () => {
      window.clearInterval(timer);
      setSceneTalking(new Set());
    };
  }, [enabled, getAudioReceivers, myUserId]);
}
