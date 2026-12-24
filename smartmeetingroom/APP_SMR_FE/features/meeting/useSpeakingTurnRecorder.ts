import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';

import { uploadRecording } from '@/services/recordingService';
import type { SpeakingRequest } from '@/types';
import { ApiError } from '@/utils/apiClient';
import { isSpeakingNow } from '@/utils/speaking';

/**
 * Tự ghi âm ĐÚNG LƯỢT PHÁT BIỂU của mình.
 *
 * Chủ trì bấm cho phát biểu → máy người đó tự bật ghi âm; hết lượt (chủ trì bấm "đã phát biểu",
 * hoặc người đó tự huỷ) → tự dừng và tải lên, kèm `speaking_request_id` để bản ghi gắn vào đúng
 * lượt đó. Nhờ vậy biên bản AI biết câu nào của lượt nào, thay vì một khối văn bản không rõ ai nói.
 *
 * Không hỏi xác nhận như nút ghi âm tay: đang họp mà bắt bấm thêm một nút nữa thì nửa đầu câu nói
 * đã trôi mất. Đổi lại phải báo rõ trên màn hình là đang ghi.
 *
 * Cách làm: giữ "lượt MONG MUỐN đang ghi" (`desiredRef`) và "lượt ĐANG thực sự ghi"
 * (`activeTurnRef`), rồi chạy một vòng hoà hợp hai cái đó. Mọi thao tác bật/tắt máy ghi đều có
 * `await`, nên nếu chỉ kiểm tra "đang bận thì thôi" thì sẽ hụt: chủ trì duyệt rồi bấm xong ngay
 * trong lúc máy đang hỏi quyền micro → lệnh dừng bị bỏ qua, máy ghi tiếp mãi mà không ai tải lên.
 * Vòng lặp này chạy đến khi hai bên khớp nhau nên không bỏ sót lệnh nào.
 */

type Phase = 'idle' | 'recording' | 'uploading' | 'error';

/** Đoạn ngắn hơn ngần này coi như bấm nhầm (duyệt rồi huỷ ngay) — bỏ, khỏi làm rác bản ghi 1 giây. */
const MIN_CLIP_SECONDS = 2;

const UPLOAD_ATTEMPTS = 4;

type Clip = { meetingId: number; uri: string; name: string; durationSec: number; requestId: number };

// Bản ghi chưa tải lên được (file còn trong máy). Để ngoài hook nên đổi tab, đổi màn hình vẫn còn; tắt app thì mất.
const pending: Clip[] = [];
let flushing = false;
const RESEND_MS = 30_000;

// Lượt máy này đang ghi: cuộc họp mở hai màn chồng nhau (bấm thông báo khi đang ở trong) thì chỉ một màn được ghi.
let recordingTurn: number | null = null;

/** Máy chủ từ chối hẳn (hết quyền, tệp sai): gửi lại cũng vô ích. */
const isRefused = (e: unknown) =>
  e instanceof ApiError && e.status >= 400 && e.status < 500 && ![401, 408, 429].includes(e.status);

export function useSpeakingTurnRecorder({
  meetingId,
  mySpeakingRequest,
  enabled = true,
  onUploaded,
}: {
  meetingId: number;
  mySpeakingRequest?: SpeakingRequest;
  /** Tắt khi cuộc họp chưa diễn ra hoặc người dùng tắt trong cài đặt. */
  enabled?: boolean;
  onUploaded?: () => void;
}) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 500);
  const [phase, setPhase] = useState<Phase>('idle');
  const [message, setMessage] = useState<string | null>(null);

  // Chỉ ghi khi TỚI LƯỢT: được duyệt mà còn chờ người duyệt trước nói xong thì chưa bật micro
  const isMyTurn = enabled && isSpeakingNow(mySpeakingRequest);
  const desiredTurn = isMyTurn && mySpeakingRequest ? mySpeakingRequest.id : null;

  // Lượt ĐANG thực sự ghi — giữ trong ref vì khi lượt kết thúc thì mySpeakingRequest đã biến mất
  // khỏi danh sách, lúc đó mới cần id để gắn bản ghi.
  const activeTurnRef = useRef<number | null>(null);
  const desiredRef = useRef<number | null>(null);
  // Lượt đã thử bật nhưng hỏng (từ chối quyền micro...) — không thử lại mãi.
  const failedTurnRef = useRef<number | null>(null);
  const runningRef = useRef(false);
  // Mốc giờ bắt đầu ghi. Dùng đồng hồ thật thay vì state.durationMillis (chỉ cập nhật mỗi 500ms và
  // dễ cũ trong closure) để tính đúng độ dài đoạn ghi lúc tải lên.
  const startedAtRef = useRef(0);

  const meetingIdRef = useRef(meetingId);
  meetingIdRef.current = meetingId;
  const onUploadedRef = useRef(onUploaded);
  onUploadedRef.current = onUploaded;
  const recorderRef = useRef(recorder);
  recorderRef.current = recorder;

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
        show('uploading', null);
        const clip = pending[0];
        const file = { uri: clip.uri, name: clip.name, mimeType: 'audio/mp4' };
        for (let attempt = 1; ; attempt++) {
          try {
            await uploadRecording(clip.meetingId, file, clip.durationSec, clip.requestId);
            break;
          } catch (e) {
            if (attempt >= UPLOAD_ATTEMPTS || isRefused(e)) throw e;
            await new Promise((r) => setTimeout(r, 2000 * attempt));
          }
        }
        pending.shift();
      }
      show('idle', null);
      onUploadedRef.current?.();
    } catch (e: any) {
      const why = String(e?.message || 'Không tải được bản ghi lượt phát biểu').replace(/\.?$/, '.');
      if (isRefused(e)) pending.shift();
      show('error', isRefused(e) ? why : `${why} Bản ghi vẫn được giữ và sẽ tự gửi lại. Đừng tắt app.`);
    } finally {
      flushing = false;
    }
  }, []);

  useEffect(() => {
    const timer = setInterval(() => void flushPending(), RESEND_MS);
    return () => clearInterval(timer);
  }, [flushPending]);

  useEffect(() => {
    /** Lượt cần ghi lúc này — bỏ qua lượt đã hỏng để khỏi thử lại vô tận, và lượt màn khác đang ghi. */
    const target = () => {
      const turn = desiredRef.current;
      const takenByOther = turn != null && turn === recordingTurn && turn !== activeTurnRef.current;
      return turn === failedTurnRef.current || takenByOther ? null : turn;
    };

    const startTurn = async (requestId: number) => {
      recordingTurn = requestId;
      try {
        const p = await AudioModule.requestRecordingPermissionsAsync();
        if (!p.granted) {
          recordingTurn = null;
          failedTurnRef.current = requestId;
          setPhase('error');
          setMessage('Chưa cấp quyền micro nên không ghi âm được lượt phát biểu.');
          return;
        }
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorderRef.current.prepareToRecordAsync();
        recorderRef.current.record();
        // Ghi nhận ngay cả khi lượt đã kết thúc trong lúc chờ quyền: máy ĐÃ bật ghi rồi, phải để
        // vòng lặp thấy mà tắt, nếu không micro bật mãi.
        startedAtRef.current = Date.now();
        activeTurnRef.current = requestId;
        setPhase('recording');
        setMessage(null);
      } catch (e: any) {
        recordingTurn = null;
        failedTurnRef.current = requestId;
        setPhase('error');
        setMessage(e?.message || 'Không bật được ghi âm.');
      }
    };

    const finishTurn = async (requestId: number) => {
      activeTurnRef.current = null;
      recordingTurn = null;
      const durationSec = Math.round((Date.now() - startedAtRef.current) / 1000);
      try {
        await recorderRef.current.stop();
      } catch {
        // đã dừng sẵn hoặc chưa kịp bắt đầu — vẫn đi tiếp để dọn chế độ âm thanh
      }
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {});

      const uri = recorderRef.current.uri;
      if (!uri || durationSec < MIN_CLIP_SECONDS) {
        setPhase('idle');
        return;
      }

      const stamp = new Date();
      const name = `phat-bieu-${requestId}-${stamp.getHours()}${String(stamp.getMinutes()).padStart(2, '0')}.m4a`;
      pending.push({ meetingId: meetingIdRef.current, uri, name, durationSec, requestId });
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
    // desiredRef/activeTurnRef đọc giá trị mới nhất ngay trong vòng lặp nên không cần vào deps.
  }, [desiredTurn, flushPending]);

  // Rời màn hình giữa lượt: phải tắt micro, không để máy ghi ngầm.
  useEffect(() => {
    return () => {
      if (activeTurnRef.current != null) {
        activeTurnRef.current = null;
        recordingTurn = null;
        recorderRef.current.stop().catch(() => {});
        setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      }
    };
  }, []);

  return {
    phase,
    message,
    /** Có bản ghi đang giữ lại thì cho bấm gửi lại. */
    retry: phase === 'error' && pending.length > 0 ? () => void flushPending() : null,
    /** Số giây đã ghi của lượt hiện tại — để hiện đồng hồ trên màn hình. */
    seconds: phase === 'recording' ? Math.round((state.durationMillis || 0) / 1000) : 0,
  };
}
