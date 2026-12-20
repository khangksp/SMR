/**
 * Trang đo tải (chỉ lúc phát triển): dựng phòng 3D của một cuộc họp với N người GIẢ cùng có mặt — chỉ trên trình
 * duyệt, không ghi gì vào máy chủ — để xem cảnh còn mượt không khi họp đông.
 * Mở http://localhost:5173/tools/avatar/crowd.html?meeting=82&n=20&read=1 (đã đăng nhập ở localhost:5173 để lấy
 * sơ đồ ghế). n = số người có mặt (lấy n ghế đầu của sơ đồ); read=1 = ai cũng đang cầm tài liệu đọc.
 * Khi dựng xong, `window.__ready = true`.
 */
import { createRoot } from "react-dom/client";

import { setSceneReaders } from "../../src/features/room3d/readingStore";
import { Room3DView } from "../../src/features/room3d/Room3DView";
import { getRoomScene } from "../../src/features/room3d/rooms";
import type { Seat } from "../../src/features/room3d/rooms/types";
import type { SeatingAssignment } from "../../src/types";

declare global {
  interface Window {
    __ready?: boolean;
    __error?: string;
  }
}

const q = new URLSearchParams(location.search);
const MEETING = q.get("meeting") ?? "82";
const N = Number(q.get("n") ?? 10);
const READ = q.get("read") === "1";

async function main() {
  const token = localStorage.getItem("smr_access_token");
  const auth = { headers: { Authorization: `Bearer ${token}` } };
  const [chartRes, meetingRes] = await Promise.all([
    fetch(`/api/v1/meetings/${MEETING}/seating-chart`, auth),
    fetch(`/api/v1/meetings/${MEETING}`, auth),
  ]);
  const chart = (await chartRes.json()).data;
  const meeting = (await meetingRes.json()).data;
  const seats: Seat[] = chart?.layout?.seats ?? [];
  const scene = getRoomScene(meeting?.room?.mo_hinh_3d);
  if (!scene || !seats.length) throw new Error("không có phòng 3D / sơ đồ ghế");

  const people = seats.slice(0, N).map((s, i) => {
    const userId = 900000 + i;
    return {
      id: userId,
      seating_chart_id: 0,
      user_id: userId,
      vi_tri: s.label,
      tu_dong: false,
      user: { id: userId, ho_va_ten: `Người thử ${i + 1}` },
    } as unknown as SeatingAssignment;
  });
  const present = new Set(people.map((p) => p.user_id));
  if (READ) setSceneReaders(new Map(people.map((p) => [p.user_id, { peek: false, page: 1 }])));

  createRoot(document.getElementById("root")!).render(
    <Room3DView
      scene={scene}
      seats={seats}
      assignments={people}
      presentUserIds={present}
      docCount={3}
      compact
      height="100vh"
    />,
  );
  window.setTimeout(() => (window.__ready = true), 1500);
}

main().catch((e) => {
  window.__error = String(e);
  document.body.textContent = `Lỗi: ${e}`;
});
