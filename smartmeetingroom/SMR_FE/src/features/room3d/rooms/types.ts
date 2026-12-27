import type { ComponentType } from "react";

import type { SeatingAssignment, SeatingLayout } from "@/types";

import type { TableFootprint } from "../tableGeometry";

/**
 * Hợp đồng chung cho MỘT phòng dựng 3D.
 *
 * Trước đây `Room3DView` nhập thẳng phòng A1 (roomSpec/RoomShell/Furniture), nên muốn thêm phòng
 * thứ hai là phải sửa cả file. Tách ra thế này thì mỗi phòng là một gói độc lập: kích thước, vỏ
 * phòng, bàn, ghế, góc nhìn đều của riêng nó; còn máy móc dùng chung (bắt chuột lên ghế, vòng sáng,
 * biển tên nổi, huy hiệu micro, kẹp camera trong phòng) vẫn nằm một chỗ ở `Room3DView`.
 */

export type Seat = SeatingLayout["seats"][number];

/** Góc nhìn mỗi phòng tự khai. */
export type SceneViewKey = "overview" | "chair" | "screen" | "top";
/** Thêm góc "camera" — chỉ có khi phòng có camera thật và đang xem được hình. */
export type ViewKey = SceneViewKey | "camera";

/** Vị trí + hướng + góc nhìn DỌC (độ) của camera thật trong phòng, đo khớp với hình thật. */
export interface RealCameraPose {
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
  /** Hướng "lên" của khung hình (camera thật hơi nghiêng). Mặc định (0,1,0). */
  up?: [number, number, number];
  /** Hệ số méo ống kính — xem features/room3d/cameraSolve.ts. */
  k1?: number;
  k2?: number;
}

export interface ViewDef {
  position: [number, number, number];
  label: string;
  /** true = khoá camera, không cho xoay/kéo/zoom và bỏ qua vùng giới hạn trong phòng. */
  locked?: boolean;
  /** Hướng "lên" của khung hình. Mặc định trục Y; góc nhìn từ trên xuống đổi sang trục X để chiều
   *  DÀI của phòng nằm ngang màn hình thay vì dựng đứng. */
  up?: [number, number, number];
  /** Điểm camera nhìn vào. Không khai thì dùng `RoomScene.lookAt`. */
  target?: [number, number, number];
  /** Góc nhìn dọc (độ). Không khai = 48°. */
  fov?: number;
}

/**
 * Cửa ra vào chính — nơi người mới điểm danh bước vào. Toạ độ phòng của tâm ô cửa (sát mặt tường)
 * và góc xoay sao cho +Z nội bộ của cửa chỉ VÀO TRONG phòng.
 */
export interface RoomEntrance {
  x: number;
  z: number;
  rotationY: number;
}

/**
 * Mặt màn hình lớn / TV của phòng (toạ độ phòng): tâm mặt kính, góc xoay quanh trục Y sao cho +Z nội bộ là hướng
 * mặt kính nhìn ra phòng, và kích thước phần hiển thị (mét). Room3DView dán lên đó hình camera thật, hoặc lưới
 * người đang có mặt khi không có camera.
 */
export interface TvScreenSpec {
  center: [number, number, number];
  rotationY: number;
  width: number;
  height: number;
}

/** Một chỗ ngồi đã quy ra toạ độ thật trong phòng, kèm tình trạng người ngồi. */
export interface PlacedSeat {
  seat: Seat;
  x: number;
  z: number;
  /** Hướng mặt người ngồi — tính từ cạnh bàn gần nhất. */
  rotationY: number;
  assignment: SeatingAssignment | null;
  /** Ghế thêm: ngồi vào ghế vốn có trong phòng (extraSeats.ts), không thuộc bàn chính. */
  extra: boolean;
  /** Đã điểm danh có mặt → mới hiện avatar. */
  present: boolean;
  speaking: boolean;
  micOn: boolean;
  /** Đang chờ phát biểu → avatar giơ tay. */
  handRaised: boolean;
  /** Số tài liệu (+ chương trình họp) của cuộc họp — sấp giấy trên bàn trước mỗi người dày theo. */
  docCount?: number;
}

export interface RoomScene {
  /** Khớp với `Room.mo_hinh_3d` ở BE. */
  key: string;
  label: string;

  /** Số đo phòng, mét. Gốc toạ độ ở giữa sàn, trục Y hướng lên. */
  dims: { width: number; length: number; height: number };

  /** Khung sơ đồ 2D (lưới 100×100 %) ánh xạ vào hình chữ nhật nào trong phòng. */
  layoutArea: { width: number; length: number; offsetZ: number; offsetX?: number };

  /** Màu dùng cho chú giải ghế + ánh sáng hắt của phòng. */
  palette: {
    coveLight: string;
    seatPresent: string;
    seatAssigned: string;
    seatEmpty: string;
    seatSpeaking: string;
  };

  /** Đèn của phòng — mỗi phòng một kiểu chiếu sáng (A1 đèn hắt vàng, ISRC đèn LED trắng). */
  Lights: ComponentType;

  /** Sàn, tường, trần và mọi thứ gắn cố định vào đó. */
  Shell: ComponentType;

  /**
   * Bàn họp — dựng theo đúng vùng ghế thật nên bàn luôn ôm vừa số ghế đang có.
   * Nhận cả `items` vì bàn tròn/lục giác cần BÁN KÍNH vòng ghế, mà `footprint` lại mô tả bàn dài
   * (nửa bề ngang + hai đầu) nên suy ra bán kính từ nó sẽ ra bàn bé tí.
   */
  Table: ComponentType<{ footprint: TableFootprint; items: PlacedSeat[] }>;

  /** Đồ đạc còn lại của phòng (bục, lẵng hoa, dãy bàn làm việc, tủ...). */
  Decor?: ComponentType<{ footprint: TableFootprint; items: PlacedSeat[] }>;

  /** Ghế + những gì đặt trước mặt người ngồi (micro, biển tên, laptop...). */
  Seat: ComponentType<{ item: PlacedSeat; seatColor: string }>;

  /**
   * Hướng ngồi của từng ghế, tính riêng cho phòng này. Không khai thì bám theo cạnh bàn gần nhất
   * (đúng cho bàn dài/bàn bo tròn của A1).
   *
   * Phòng có NHIỀU cụm bàn (vd ISRC: hai bàn lục giác) phải tự chia cụm rồi quay mỗi ghế vào tâm
   * cụm của nó — lấy tâm chung của cả phòng sẽ ra cảnh hai bàn ngồi quay lưng vào nhau.
   */
  seatRotation?: (seat: { x: number; z: number }, all: { x: number; z: number }[]) => number;

  /** Các góc nhìn đặt sẵn. `chairEye` là vị trí mắt người ngồi ghế chủ trì, đã tính sẵn. */
  views: (ctx: {
    footprint: TableFootprint;
    items: PlacedSeat[];
    chairEye: [number, number, number];
  }) => Record<SceneViewKey, ViewDef>;

  /** Camera nhìn vào đâu khi mới mở. */
  lookAt: [number, number, number];

  /** Kẹp camera trong lòng phòng và kẹp điểm nhìn quanh khu bàn họp. */
  bounds: {
    target: { x: number; z: number; yMin: number; yMax: number };
    /** Tâm vùng kẹp điểm nhìn — mặc định gốc toạ độ. Phòng lệch tâm (ISRC) phải khai. */
    center?: { x: number; z: number };
    /** Hộp kẹp camera — mặc định cả hộp bao `dims` trừ `cameraMargin`. */
    cameraBox?: { minX: number; maxX: number; minZ: number; maxZ: number };
    /** Phòng không vuông vức (góc vát, khối phòng server lồi vào): đa giác (x, z) phần sàn camera được
     *  đứng. Có khai thì camera bị kẹp trong đa giác này (thụt `cameraMargin`), và màn TV tự quét qua
     *  lại trong lòng phòng thay vì xoay trọn vòng xuyên tường. */
    walkArea?: [number, number][];
    /** Thụt vào khỏi tường bao nhiêu mét. */
    cameraMargin: number;
    cameraYMin: number;
  };

  /** Độ cao đặt huy hiệu micro và biển tên nổi trên đầu người ngồi. */
  overlayY: { mic: number; label: number };

  /** Cửa chính. Có khai thì người mới điểm danh đi từ cửa vào ghế; không thì hiện ra tại ghế. */
  entrance?: RoomEntrance;

  /** Camera thật gắn trong phòng (nếu có) — dùng cho góc "Camera thật" và biển tên đè lên hình. */
  realCamera?: RealCameraPose;

  /** Màn hình lớn / TV của phòng — chiếu camera thật hoặc lưới người có mặt; bấm vào để xem lớn / đổi góc nhìn. */
  tvScreen?: TvScreenSpec;
}
