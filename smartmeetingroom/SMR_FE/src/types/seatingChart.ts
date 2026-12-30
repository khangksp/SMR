import type { User } from "./user";

export interface SeatingAssignment {
  id: number;
  seating_chart_id: number;
  user_id: number;
  vi_tri: string;
  /** Hệ thống tự xếp khi điểm danh; Thư ký gán người khác vào thì người này được đổi sang ghế khác. */
  tu_dong: boolean;
  user: User | null;
}

export const TABLE_SHAPE = {
  RECTANGLE: "rectangle",
  CIRCLE: "circle",
  U_SHAPE: "u-shape",
} as const;
export type TableShape = (typeof TABLE_SHAPE)[keyof typeof TABLE_SHAPE];

/** BE lưu `layout` như JSON tự do (FE tự định nghĩa cấu trúc — xem API_DOCS.md mục 8). Ghế đặt tự
 * do bằng toạ độ %, không còn gán cứng vào 1 trong 4 cạnh — kéo-thả trực tiếp trên sơ đồ (xem
 * SeatingChartVisual.tsx) quanh 1 hình dạng bàn do người dùng chọn, tự kéo-thả đổi cỡ/vị trí. */
export interface SeatingLayout {
  /** Mặc định "rectangle" nếu thiếu (sơ đồ tạo trước khi có field này). */
  tableShape?: TableShape;
  /** Vị trí + kích thước bàn trong khung thiết kế (%, mốc 0,0 góc trên-trái) — kéo để di chuyển,
   * kéo góc để đổi cỡ. Thiếu field nào thì dùng mặc định (xem utils/seatLayout.ts::DEFAULT_TABLE). */
  tableX?: number;
  tableY?: number;
  tableWidth?: number;
  tableHeight?: number;
  /** x, y: % vị trí tâm ghế trong khung thiết kế (0–100, mốc 0,0 ở góc trên-trái). */
  seats: {
    id: string;
    label: string;
    x: number;
    y: number;
    /** Ghế được kéo từ hàng ghế có sẵn sát tường lên ngồi ở bàn chính, CHỈ trong cuộc họp này
     *  (xem features/room3d/extraSeats.ts). Sơ đồ mặc định của phòng không đổi. */
    pulled?: boolean;
    /** Chỉ số chiếc ghế có sẵn đã được mang lên — chỗ đó trong phòng để trống. */
    fromSpot?: number;
  }[];
  /** Vật cố định trong phòng (màn hình chiếu, cửa ra vào) — chỉ để người xem định hướng, không gán
   * người vào. x/y là góc trên-trái, width/height theo % khung (cùng quy ước với bàn). */
  fixtures?: SeatingFixture[];
}

export const FIXTURE_TYPE = {
  SCREEN: "screen",
  DOOR: "door",
} as const;
export type FixtureType = (typeof FIXTURE_TYPE)[keyof typeof FIXTURE_TYPE];

export interface SeatingFixture {
  id: string;
  type: FixtureType;
  /** Nhãn hiển thị — mặc định theo type ("Màn hình" / "Cửa"). */
  label?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SeatingChart {
  id: number;
  meeting_id: number;
  layout: SeatingLayout | Record<string, never> | null;
  assignments: SeatingAssignment[];
}
