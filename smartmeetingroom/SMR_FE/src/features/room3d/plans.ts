import type { ComponentType } from "react";

import { IsrcPlan2D, arrangeIsrcSeats } from "./rooms/isrc/plan2d";
import { LAYOUT_AREA as ISRC_AREA } from "./rooms/isrc/spec";

/**
 * Mặt bằng 2D vẽ từ số đo mô hình 3D, theo khoá `Room.mo_hinh_3d`. Tách riêng khỏi `rooms/index.ts`
 * (nạp cả cảnh three.js) để sơ đồ 2D trong bundle chính không kéo theo phần 3D.
 * Phòng chưa có mặt bằng (A1…) → null, sơ đồ 2D vẽ kiểu cũ (bàn + vật cố định kéo-thả).
 */
export interface RoomPlan {
  /** Tỉ lệ rộng / dài của vùng sơ đồ ghế — khung 2D giữ đúng tỉ lệ này để mặt bằng không méo. */
  aspect: number;
  /** `schematic`: đang vẽ vị trí ghế đã xếp lại (`arrange`) — bàn dựng thẳng, cỡ cố định. */
  Backdrop: ComponentType<{ seats: { x: number; y: number }[]; schematic?: boolean; gridStep?: number }>;
  /** Vị trí ghế để HIỂN THỊ ở chế độ xem (xếp thẳng hàng cho dễ nhìn) — không đổi dữ liệu. */
  arrange?: <T extends { x: number; y: number }>(seats: T[]) => T[];
}

const PLANS: Record<string, RoomPlan> = {
  isrc: { aspect: ISRC_AREA.width / ISRC_AREA.length, Backdrop: IsrcPlan2D, arrange: arrangeIsrcSeats },
};

export function getRoomPlan(key: string | null | undefined): RoomPlan | null {
  return (key && PLANS[key]) || null;
}
