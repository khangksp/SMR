/**
 * Ai đang cầm tài liệu trong phòng 3D: user_id → { đang hạ xuống nhìn quanh?, vị trí xem (tài liệu × 10000 + trang) }.
 *
 * Nhân vật 3D đọc thẳng từ đây MỖI KHUNG HÌNH (trong useFrame) thay vì nhận qua props — trong cuộc họp đông người,
 * ai lật trang / mở / đóng tài liệu cũng đổi trạng thái này; đi qua props thì mỗi lần như vậy React phải dựng lại cả
 * cảnh (mọi ghế, micro, nhân vật) → khựng hình. MeetingRoom3D (ReadersSync) ghi vào sau mỗi lần dữ liệu đổi.
 */
export type SeatReading = { peek: boolean; page: number };

let readers: ReadonlyMap<number, SeatReading> = new Map();

export function setSceneReaders(next: ReadonlyMap<number, SeatReading>) {
  readers = next;
}

/** Chỗ (x, z) người đang phát biểu — mọi người khác quay đầu nhìn về đó. Cũng đọc thẳng mỗi khung hình: đổi người
 *  nói mà đi qua props thì cả 19 chỗ ngồi đều "đổi" (ai cũng đổi hướng nhìn) → React dựng lại cả phòng. */
let speakerAt: [number, number] | null = null;

export function setSceneSpeaker(at: [number, number] | null) {
  speakerAt = at;
}

/** Chỗ (x, z) cần nhìn về: người có lượt phát biểu được duyệt; không có ai thì người đang THỰC SỰ nói (đo tiếng —
 *  Chủ trì, Thư ký nói thẳng không đăng ký). */
export function sceneSpeakerAt(): [number, number] | null {
  if (speakerAt) return speakerAt;
  if (focus == null) return null;
  if (!talking.has(focus) && performance.now() > focusUntil) {
    focus = null;
    return null;
  }
  return seatOf.get(focus) ?? null;
}

/** user_id → chỗ (x, z) của người đó trong phòng (người có mặt, đã xếp ghế) — để quay về phía người đang nói. */
let seatOf: ReadonlyMap<number, [number, number]> = new Map();

export function setSceneSeats(next: ReadonlyMap<number, [number, number]>) {
  seatOf = next;
}

/** Trạng thái cầm tài liệu hiện tại của một người (undefined = không cầm). */
export function sceneReaderOf(userId: number | null | undefined): SeatReading | undefined {
  return userId == null ? undefined : readers.get(userId);
}

/** Ai đang THỰC SỰ nói (đo âm lượng luồng tiếng — useVoiceActivity), kể cả khi không có lượt phát biểu được duyệt:
 *  Chủ trì, Thư ký thường nói mà không đăng ký. Nhân vật đọc mỗi khung hình để làm cử chỉ nói. */
let talking: ReadonlySet<number> = new Set();
/** Người đang được cả phòng nhìn theo khi không có lượt phát biểu được duyệt: giữ người đang nói hiện tại cho tới khi
 *  họ thôi nói (hai người nói chen nhau thì không quay qua quay lại); thôi nói rồi vẫn nhìn thêm FOCUS_LINGER_MS —
 *  ngắt câu, lấy hơi không làm cả phòng quay đi rồi quay lại. */
let focus: number | null = null;
let focusUntil = 0;
const FOCUS_LINGER_MS = 2500;

export function setSceneTalking(next: ReadonlySet<number>) {
  talking = next;
  if (focus != null && next.has(focus)) return;
  // Người mới nói (có chỗ ngồi trong phòng) — lấy người có chỗ đầu tiên
  const nextFocus = [...next].find((uid) => seatOf.has(uid));
  if (nextFocus != null) focus = nextFocus;
  else if (focus != null) focusUntil = performance.now() + FOCUS_LINGER_MS;
}

export function sceneIsTalking(userId: number | null | undefined): boolean {
  return userId != null && talking.has(userId);
}

/** Những người đang THỰC SỰ nói lúc này (đo tiếng) — bộ quay phim tự động (ShotDirector) đọc mỗi khung hình. */
export function sceneTalkingIds(): ReadonlySet<number> {
  return talking;
}
