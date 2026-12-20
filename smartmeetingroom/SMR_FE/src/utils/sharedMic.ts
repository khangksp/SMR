/**
 * Một micro thật, nhiều nơi dùng chung (mic phát WebRTC + bộ ghi âm lượt phát biểu).
 *
 * Trước đây mỗi nơi tự gọi `getUserMedia({ audio: true })`. Desktop chịu được, nhưng trên điện thoại
 * (Chrome Android, Safari iOS) lần mở thứ hai làm track của lần mở đầu bị mute/ended: bản ghi vẫn đủ
 * thời lượng mà toàn im lặng. Giờ chỉ mở micro MỘT lần; mỗi nơi nhận một bản `clone()` của track —
 * dừng bản clone này không ảnh hưởng nơi khác, và micro chỉ thật sự đóng khi không còn ai dùng.
 */

export interface MicLease {
  /** Luồng riêng của người mượn (track là bản clone). */
  stream: MediaStream;
  /** Trả micro. Gọi nhiều lần cũng không sao. */
  release: () => void;
}

let source: MediaStream | null = null;
let opening: Promise<MediaStream> | null = null;
let leases = 0;

const isLive = (s: MediaStream | null): s is MediaStream =>
  !!s && s.getAudioTracks().some((t) => t.readyState === "live");

function openSource(): Promise<MediaStream> {
  if (isLive(source)) return Promise.resolve(source);
  // Hai nơi xin cùng lúc thì dùng chung một lần hỏi quyền, không mở hai lần.
  opening ??= navigator.mediaDevices
    .getUserMedia({ audio: true })
    .then((s) => (source = s))
    .finally(() => {
      opening = null;
    });
  return opening;
}

export async function acquireMic(): Promise<MicLease> {
  let base = await openSource();
  // Trong lúc chờ, người dùng khác có thể vừa trả micro (đóng luôn nguồn) → mở lại cho chắc.
  while (!isLive(base)) base = await openSource();

  leases += 1;
  const stream = new MediaStream(base.getAudioTracks().map((t) => t.clone()));
  let released = false;
  return {
    stream,
    release: () => {
      if (released) return;
      released = true;
      stream.getTracks().forEach((t) => t.stop());
      leases -= 1;
      if (leases <= 0) {
        leases = 0;
        source?.getTracks().forEach((t) => t.stop());
        source = null;
      }
    },
  };
}
