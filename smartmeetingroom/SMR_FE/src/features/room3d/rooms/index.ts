import { a1Scene } from "./a1";
import { isrcScene } from "./isrc";
import type { RoomScene } from "./types";

/**
 * Các phòng đã dựng 3D. Khoá phải khớp với `Room.mo_hinh_3d` ở BE (xem
 * SMR_BE/app/services/room.py::MO_HINH_3D_CO_SAN) — thêm phòng mới thì khai ở cả hai nơi.
 */
export const ROOM_SCENES: Record<string, RoomScene> = {
  [a1Scene.key]: a1Scene,
  [isrcScene.key]: isrcScene,
};

/**
 * Chọn cảnh 3D theo khoá phòng. Phòng chưa gán mô hình thì KHÔNG đoán bừa — trả về null để nơi gọi
 * hiện sơ đồ 2D, còn hơn dựng nhầm phòng khác rồi người dùng tưởng đó là phòng của mình.
 */
export function getRoomScene(key: string | null | undefined): RoomScene | null {
  if (!key) return null;
  return ROOM_SCENES[key] ?? null;
}

export type { RoomScene };
