import { TrangThaiPhong, type TrangThaiPhong as TrangThaiPhongType } from "@/types";

export const ROOM_STATUS_LABEL: Record<TrangThaiPhongType, string> = {
  [TrangThaiPhong.SAN_SANG]: "Sẵn sàng",
  [TrangThaiPhong.DANG_SU_DUNG]: "Đang sử dụng",
  [TrangThaiPhong.BAO_TRI]: "Bảo trì",
};

export const ROOM_STATUS_COLOR: Record<TrangThaiPhongType, string> = {
  [TrangThaiPhong.SAN_SANG]: "green",
  [TrangThaiPhong.DANG_SU_DUNG]: "gold",
  [TrangThaiPhong.BAO_TRI]: "default",
};
