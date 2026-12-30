import type { ComponentType } from "react";

import type { ExtraSpot } from "./extraSeats";
import {
  A1_CAPACITY,
  a1ExtraSpots,
  addA1Seat,
  arrangeA1Seats,
  dropA1Seat,
  fitA1SeatsToCount,
  snapA1Seats,
} from "./rooms/a1Layout";
import { A1Plan2D } from "./rooms/a1Plan2d";
import { HEADROOM_2D } from "./rooms/a1Plan2dConst";
import { ISRC_CAPACITY, addIsrcSeat, isrcExtraSpots, snapIsrcSeats } from "./rooms/isrc/layout";
import { IsrcPlan2D, arrangeIsrcSeats } from "./rooms/isrc/plan2d";
import { LAYOUT_AREA as ISRC_AREA } from "./rooms/isrc/spec";
import { LAYOUT_AREA as A1_AREA } from "./roomSpec";

type PlanSeat = { id: string; label: string; x: number; y: number; pulled?: boolean; fromSpot?: number };

/**
 * Mặt bằng 2D vẽ từ số đo mô hình 3D, theo khoá `Room.mo_hinh_3d`. Tách riêng khỏi `rooms/index.ts`
 * (nạp cả cảnh three.js) để sơ đồ 2D trong bundle chính không kéo theo phần 3D.
 * Phòng chưa có mặt bằng → null, sơ đồ 2D vẽ kiểu cũ (bàn + vật cố định kéo-thả).
 */
export interface RoomPlan {
  /** Tỉ lệ rộng / dài của vùng sơ đồ ghế — khung 2D giữ đúng tỉ lệ này để mặt bằng không méo. */
  aspect: number;
  /** Phòng dài: màn hình đủ rộng thì vẽ xoay ngang (màn hình phòng ở bên phải). Chỉ đổi cách vẽ,
   *  toạ độ ghế giữ nguyên; `Backdrop` phải tự xoay khi nhận `landscape`. */
  canLandscape?: boolean;
  /** Phần khung vẽ nới thêm phía trên y = 0, tính theo chiều dài khung (0,1 = 10%). `Backdrop` phải vẽ cả phần này. */
  headroom?: number;
  /** `schematic`: đang vẽ vị trí ghế đã xếp lại (`arrange`) — bàn dựng thẳng, cỡ cố định. */
  Backdrop: ComponentType<{ seats: { x: number; y: number; pulled?: boolean; fromSpot?: number }[]; schematic?: boolean; gridStep?: number; landscape?: boolean }>;
  /** Vị trí ghế để HIỂN THỊ ở chế độ xem (xếp thẳng hàng cho dễ nhìn) — không đổi dữ liệu. */
  arrange?: <T extends { x: number; y: number }>(seats: T[]) => T[];
  /** Kéo ghế về đúng chỗ phòng 3D sẽ đặt (áp sát mép bàn) — gọi khi thả chuột, để 2D trùng 3D. */
  snapSeats?: <T extends PlanSeat>(seats: T[]) => T[];
  /** Ghế nào ngồi vào ghế có sẵn ngoài bàn chính (null = ở bàn chính). Phòng 3D và sơ đồ 2D dùng chung. */
  extraSpots?: (seats: { x: number; y: number; pulled?: boolean; fromSpot?: number }[]) => (ExtraSpot | null)[];
  /** Thả 1 ghế vừa kéo: kéo ghế có sẵn lên bàn (kể cả khi bàn đã đủ chỗ) hoặc trả về; áp vào mép bàn,
   *  tránh ngồi chồng lên người khác. `before` = sơ đồ ngay trước lúc kéo. */
  dropSeat?: <T extends PlanSeat>(seats: T[], movedId: string, before: T[]) => T[];
  /** Thêm 1 ghế vào chỗ tiếp theo của phòng; hết chỗ thì trả lại đúng mảng cũ. */
  addSeat?: (seats: PlanSeat[], id: string) => PlanSeat[];
  /** Xếp đều lại mọi ghế theo số ghế hiện có — bàn tự dài/ngắn theo. */
  autoArrange?: (seats: PlanSeat[]) => PlanSeat[];
  /** Thêm/bớt ghế cho bằng số người họp (không bỏ ghế đã có người), rồi xếp đều. */
  fitToCount?: (seats: PlanSeat[], target: number, isTaken: (label: string) => boolean, newId: () => string) => PlanSeat[];
  /** Số chỗ tối đa của phòng (bàn chính + ghế có sẵn). */
  capacity?: number;
}

const PLANS: Record<string, RoomPlan> = {
  isrc: { aspect: ISRC_AREA.width / ISRC_AREA.length, Backdrop: IsrcPlan2D, arrange: arrangeIsrcSeats,
    snapSeats: snapIsrcSeats, extraSpots: isrcExtraSpots, addSeat: addIsrcSeat, capacity: ISRC_CAPACITY },
  a1: {
    aspect: A1_AREA.width / A1_AREA.length,
    canLandscape: true,
    headroom: HEADROOM_2D / A1_AREA.length,
    Backdrop: A1Plan2D,
    snapSeats: snapA1Seats,
    dropSeat: dropA1Seat,
    addSeat: addA1Seat,
    autoArrange: arrangeA1Seats,
    fitToCount: fitA1SeatsToCount,
    extraSpots: a1ExtraSpots,
    capacity: A1_CAPACITY,
  },
};

export function getRoomPlan(key: string | null | undefined): RoomPlan | null {
  return (key && PLANS[key]) || null;
}
