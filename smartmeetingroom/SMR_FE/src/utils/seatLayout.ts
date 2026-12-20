import { FIXTURE_TYPE, type FixtureType, type SeatingFixture, type SeatingLayout } from "@/types";

type Seat = SeatingLayout["seats"][number];

export const FIXTURE_LABEL: Record<FixtureType, string> = {
  [FIXTURE_TYPE.SCREEN]: "Màn hình",
  [FIXTURE_TYPE.DOOR]: "Cửa",
};

/** Kích thước mặc định (%) khi thêm mới: màn hình là 1 thanh ngang ở cạnh trên, cửa là 1 ô nhỏ ở
 * góc dưới-phải — người dùng kéo lại cho đúng vị trí thật của phòng. */
export function createFixture(type: FixtureType): SeatingFixture {
  return type === FIXTURE_TYPE.SCREEN
    ? { id: crypto.randomUUID(), type, x: 30, y: 1, width: 40, height: 5 }
    : { id: crypto.randomUUID(), type, x: 86, y: 90, width: 10, height: 7 };
}

export function getFixtures(
  layout: Partial<SeatingLayout> | Record<string, never> | null | undefined,
): SeatingFixture[] {
  return layout && "fixtures" in layout && Array.isArray(layout.fixtures) ? layout.fixtures : [];
}

/** Vị trí mặc định cho ghế MỚI — rải quanh bàn theo 1 vòng tròn dựa trên số ghế đã có, để ghế mới
 * không đè thẳng lên ghế cũ; người dùng kéo lại cho đúng ý ngay sau khi thêm. */
export function nextSeatPosition(existingCount: number): { x: number; y: number } {
  const angleDeg = (existingCount * 47) % 360;
  const angleRad = (angleDeg * Math.PI) / 180;
  const radiusX = 42;
  const radiusY = 38;
  return {
    x: Math.round(50 + radiusX * Math.cos(angleRad)),
    y: Math.round(50 + radiusY * Math.sin(angleRad)),
  };
}

export function createSeat(label: string, existingCount: number): Seat {
  return { id: crypto.randomUUID(), label, ...nextSeatPosition(existingCount) };
}

export interface TableGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Vị trí + kích thước bàn khi sơ đồ chưa từng đặt lại (mới tạo, hoặc tạo trước khi có mấy field
 * này) — khớp đúng vị trí bàn cố định cũ trước khi cho kéo-thả đổi cỡ. */
export const DEFAULT_TABLE: TableGeometry = { x: 28, y: 22, width: 44, height: 56 };

export function getTableGeometry(
  layout: Partial<SeatingLayout> | Record<string, never> | null | undefined,
): TableGeometry {
  return {
    x: layout && "tableX" in layout && typeof layout.tableX === "number" ? layout.tableX : DEFAULT_TABLE.x,
    y: layout && "tableY" in layout && typeof layout.tableY === "number" ? layout.tableY : DEFAULT_TABLE.y,
    width:
      layout && "tableWidth" in layout && typeof layout.tableWidth === "number"
        ? layout.tableWidth
        : DEFAULT_TABLE.width,
    height:
      layout && "tableHeight" in layout && typeof layout.tableHeight === "number"
        ? layout.tableHeight
        : DEFAULT_TABLE.height,
  };
}
