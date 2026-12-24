import { useCallback, useEffect, useRef, useState } from "react";

import { ApiClientError } from "@/api/client";
import { meetingRecordingService } from "@/services/meetingRecordingService";
import type { SpeakingRequest } from "@/types";
import { isSpeakingNow } from "@/types/speakingRequest";
import { acquireMic, type MicLease } from "@/utils/sharedMic";

/**
 * Tự ghi âm ĐÚNG LƯỢT PHÁT BIỂU của mình trên web — bản web của `useSpeakingTurnRecorder` bên app.
 *
 * Trước đây chỉ app mới tự ghi, nên người dự từ xa phát biểu qua trình duyệt (điện thoại 4G, máy
 * tính ở nhà) nói gì cũng không có bản ghi, biên bản AI thiếu hẳn phần của họ.
 *
 * Chủ trì duyệt cho phát biểu → trình duyệt tự bật micro ghi; hết lượt (Chủ trì bấm "Đã phát biểu"
 * hoặc người đó tự huỷ) → tự dừng và tải lên kèm `speaking_request_id`. Không hỏi xác nhận (đang
 * họp mà bắt bấm thêm nút thì mất nửa đầu câu nói), đổi lại luôn có dải đỏ báo đang ghi.
 *
 * Giống app: giữ lượt MONG MUỐN (`desiredRef`) và lượt ĐANG ghi (`activeTurnRef`) rồi chạy vòng
 * hoà hợp tới khi khớp — mọi bước bật/tắt đều `await` (hỏi quyền micro có thể kéo dài), chỉ kiểm tra
 * "đang bận thì thôi" sẽ bỏ sót lệnh dừng và micro bật mãi.
 */

type Phase = "idle" | "recording" | "uploading" | "error";

/** Đoạn ngắn hơn ngần này coi như bấm nhầm (duyệt rồi kết thúc ngay) — bỏ, khỏi rác. */
const MIN_CLIP_SECONDS = 2;

const UPLOAD_ATTEMPTS = 4;

/** Đỉnh biên độ (0–1) thấp hơn ngưỡng này suốt lượt = micro không thu được gì (nền yên tĩnh thật cũng cỡ 0.005+). */
const SILENT_PEAK = 0.002;

/** Đo 23/12/2026: bản ghi chép được lời đều có đỉnh từ 0.019, bản không chép được đều dưới 0.015 → nhắc nói gần micro. */
const QUIET_PEAK = 0.015;
const QUIET_HINT = "Micro thu rất nhỏ, có thể không chép được lời. Hãy nói gần micro hơn hoặc kiểm tra micro.";

type Clip = { meetingId: number; file: File; durationSec: number; requestId: number };

// Bản ghi chưa tải lên được. Để ngoài hook nên đổi trang trong web vẫn còn; tải lại trang thì mất.
const pending: Clip[] = [];
let flushing = false;
const RESEND_MS = 30_000;

/** Máy chủ từ chối hẳn (hết quyền, tệp sai): gửi lại cũng vô ích. Mất mạng có status 0. */
const isRefused = (e: unknown) =>
  e instanceof ApiClientError && e.status >= 400 && e.status < 500 && ![401, 408, 429].includes(e.status);

/** Định dạng trình duyệt ghi được: Chrome/Edge/Firefox ra webm-opus, Safari ra mp4. */
function pickFormat(): { mimeType: string; ext: string } | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const [mimeType, ext] of [
    ["audio/webm;codecs=opus", "webm"],
    ["audio/webm", "webm"],
    ["audio/mp4", "m4a"],
    ["audio/ogg;codecs=opus", "ogg"],
  ] as const) {
    if (MediaRecorder.isTypeSupported(mimeType)) return { mimeType, ext };
  }
  return null;
}

export function useSpeakingTurnRecorder({
  meetingId,
  queue,
  userId,
  enabled = true,
}: {
  meetingId: number;
  queue?: SpeakingRequest[];
  userId?: number;
  /** Chỉ bật khi cuộc họp đang diễn ra. */
  enabled?: boolean;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);

  // Chỉ ghi khi TỚI LƯỢT: được duyệt mà còn chờ người duyệt trước nói xong thì chưa bật micro
  const mine = queue?.find((r) => r.user_id === userId && isSpeakingNow(r));
  const desiredTurn = enabled && userId != null && mine ? mine.id : null;

  const desiredRef = useRef<number | null>(null);
  const activeTurnRef = useRef<number | null>(null);
  const failedTurnRef = useRef<number | null>(null);
  const runningRef = useRef(false);
  const startedAtRef = useRef(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const leaseRef = useRef<MicLease | null>(null);
  const meterRef = useRef<{ ctx: AudioContext; timer: ReturnType<typeof setInterval> } | null>(null);
  const peakRef = useRef(0);
  const chunksRef = useRef<Blob[]>([]);
  const formatRef = useRef<{ mimeType: string; ext: string } | null>(null);
  const meetingIdRef = useRef(meetingId);
  meetingIdRef.current = meetingId;
  desiredRef.current = desiredTurn;

  const flushPending = useCallback(async () => {
    if (flushing || !pending.length) return; // lượt đang gửi sẽ gửi luôn các bản vừa thêm
    flushing = true;
    // Đang ghi lượt mới thì không đè dải "đang ghi"
    const show = (p: Phase, m: string | null) => {
      if (activeTurnRef.current != null) return;
      setPhase(p);
      setMessage(m);
    };
    try {
      while (pending.length) {
        show("uploading", null);
        const clip = pending[0];
        // Qua 4G/5G mạng hay rớt vài giây: thử lại vài lần trước khi báo, đừng để mất cả lượt nói.
        for (let attempt = 1; ; attempt++) {
          try {
            await meetingRecordingService.upload(clip.meetingId, clip.file, clip.durationSec, clip.requestId);
            break;
          } catch (err) {
            if (attempt >= UPLOAD_ATTEMPTS || isRefused(err)) throw err;
            await new Promise((r) => setTimeout(r, 2000 * attempt));
          }
        }
        pending.shift();
      }
      show("idle", null);
    } catch (e) {
      const why = (e instanceof Error ? e.message : "Không tải được bản ghi lượt phát biểu").replace(/\.?$/, ".");
      if (isRefused(e)) pending.shift();
      show("error", isRefused(e) ? why : `${why} Bản ghi vẫn được giữ và sẽ tự gửi lại. Đừng đóng trang này.`);
    } finally {
      flushing = false;
    }
  }, []);

  useEffect(() => {
    const timer = setInterval(() => void flushPending(), RESEND_MS);
    return () => clearInterval(timer);
  }, [flushPending]);

  useEffect(() => {
    const target = () => (desiredRef.current === failedTurnRef.current ? null : desiredRef.current);

    const releaseMic = () => {
      leaseRef.current?.release();
      leaseRef.current = null;
    };

    // Đo mức tiếng thật sự đi vào bản ghi. MediaRecorder trên track bị mute (điện thoại nhường mic cho
    // cuộc gọi/ứng dụng khác) vẫn ghi đủ thời lượng nhưng im lặng, không báo lỗi gì — phải tự đo.
    const startMeter = (stream: MediaStream) => {
      peakRef.current = 0;
      try {
        const ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        ctx.createMediaStreamSource(stream).connect(analyser);
        ctx.resume().catch(() => {});
        const buf = new Float32Array(analyser.fftSize);
        meterRef.current = {
          ctx,
          timer: setInterval(() => {
            analyser.getFloatTimeDomainData(buf);
            for (const v of buf) peakRef.current = Math.max(peakRef.current, Math.abs(v));
            if (ctx.state !== "running" || Date.now() - startedAtRef.current < 4000) return;
            const quiet = peakRef.current < QUIET_PEAK;
            setMessage((m) => (quiet ? (m ?? QUIET_HINT) : m === QUIET_HINT ? null : m));
          }, 200),
        };
      } catch {
        meterRef.current = null; // không đo được thì thôi, không chặn việc ghi
      }
      for (const t of stream.getAudioTracks()) {
        t.onmute = () => {
          setMessage("Micro đang bị chặn (cuộc gọi/ứng dụng khác chiếm micro) nên chưa thu được tiếng.");
        };
        t.onunmute = () => {
          setMessage(null);
        };
      }
    };

    /** true = đã đo chắc chắn là bản ghi không có tiếng nào. */
    const stopMeter = (): boolean => {
      const meter = meterRef.current;
      meterRef.current = null;
      if (!meter) return false;
      clearInterval(meter.timer);
      const trusted = meter.ctx.state === "running"; // context bị treo (Safari) thì mọi mẫu đều 0 — không tin
      meter.ctx.close().catch(() => {});
      return trusted && peakRef.current < SILENT_PEAK;
    };

    const startTurn = async (requestId: number) => {
      const format = pickFormat();
      if (!format || !navigator.mediaDevices?.getUserMedia) {
        failedTurnRef.current = requestId;
        setPhase("error");
        setMessage("Trình duyệt này không hỗ trợ ghi âm nên không ghi được lượt phát biểu.");
        return;
      }
      try {
        // Dùng chung micro với WebRTC (không tự getUserMedia lần hai — xem utils/sharedMic.ts).
        const lease = await acquireMic();
        const stream = lease.stream;
        const rec = new MediaRecorder(stream, { mimeType: format.mimeType });
        chunksRef.current = [];
        rec.ondataavailable = (e) => {
          if (e.data.size) chunksRef.current.push(e.data);
        };
        // Cắt khối mỗi giây: lỡ tab bị đóng giữa chừng thì phần đã ghi vẫn còn trong bộ nhớ.
        rec.start(1000);
        leaseRef.current = lease;
        startedAtRef.current = Date.now();
        startMeter(stream);
        recorderRef.current = rec;
        formatRef.current = format;
        // Ghi nhận ngay cả khi lượt vừa kết thúc trong lúc chờ quyền — micro ĐÃ bật, vòng lặp phải
        // thấy để tắt.
        activeTurnRef.current = requestId;
        setSeconds(0);
        setPhase("recording");
        setMessage(null);
      } catch (e) {
        failedTurnRef.current = requestId;
        setPhase("error");
        const denied = e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError");
        setMessage(
          denied
            ? "Chưa cấp quyền micro nên không ghi âm được lượt phát biểu."
            : "Không bật được micro để ghi lượt phát biểu.",
        );
      }
    };

    const finishTurn = async (requestId: number) => {
      activeTurnRef.current = null;
      const durationSec = Math.round((Date.now() - startedAtRef.current) / 1000);
      const rec = recorderRef.current;
      recorderRef.current = null;
      if (rec && rec.state !== "inactive") {
        await new Promise<void>((resolve) => {
          rec.onstop = () => resolve();
          rec.stop();
        });
      }
      const silent = stopMeter();
      releaseMic();

      const format = formatRef.current;
      if (!format || !chunksRef.current.length || durationSec < MIN_CLIP_SECONDS) {
        setPhase("idle");
        return;
      }
      // Bản ghi không có tiếng nào: không gửi lên cho AI chép (chỉ ra văn bản rỗng/bịa) mà báo ngay để
      // người dùng kiểm tra micro, lượt sau còn sửa kịp.
      if (silent) {
        chunksRef.current = [];
        setPhase("error");
        setMessage(
          "Lượt phát biểu vừa rồi không thu được tiếng nào nên không gửi lên. Kiểm tra micro (quyền micro, " +
            "cuộc gọi/ứng dụng khác đang chiếm micro) rồi báo Thư ký ghi tay hoặc tải file ghi âm lên.",
        );
        return;
      }

      const stamp = new Date();
      const name = `phat-bieu-${requestId}-${stamp.getHours()}${String(stamp.getMinutes()).padStart(2, "0")}.${format.ext}`;
      const blob = new Blob(chunksRef.current, { type: format.mimeType.split(";")[0] });
      chunksRef.current = [];
      pending.push({
        meetingId: meetingIdRef.current,
        file: new File([blob], name, { type: blob.type }),
        durationSec,
        requestId,
      });
      await flushPending();
    };

    const sync = async () => {
      if (runningRef.current) return; // lần đang chạy sẽ tự kiểm tra lại khi xong
      runningRef.current = true;
      try {
        while (target() !== activeTurnRef.current) {
          if (activeTurnRef.current != null) await finishTurn(activeTurnRef.current);
          else await startTurn(target()!);
        }
      } finally {
        runningRef.current = false;
      }
    };

    void sync();
  }, [desiredTurn, flushPending]);

  // Đồng hồ trên dải "đang ghi"
  useEffect(() => {
    if (phase !== "recording") return;
    const t = setInterval(() => setSeconds(Math.round((Date.now() - startedAtRef.current) / 1000)), 500);
    return () => clearInterval(t);
  }, [phase]);

  // Rời trang giữa lượt: tắt micro, không để trình duyệt ghi ngầm.
  useEffect(
    () => () => {
      activeTurnRef.current = null;
      if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
      if (meterRef.current) {
        clearInterval(meterRef.current.timer);
        meterRef.current.ctx.close().catch(() => {});
        meterRef.current = null;
      }
      leaseRef.current?.release();
      leaseRef.current = null;
    },
    [],
  );

  /** Có bản ghi đang giữ lại thì cho bấm gửi lại. */
  const retry = phase === "error" && pending.length > 0 ? () => void flushPending() : null;

  return { phase, message, seconds, retry };
}
