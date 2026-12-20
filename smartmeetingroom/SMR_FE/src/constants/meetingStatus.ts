import { TrangThaiCuocHop, type TrangThaiCuocHop as TrangThaiCuocHopType } from "@/types";

export const MEETING_STATUS_LABEL: Record<TrangThaiCuocHopType, string> = {
  [TrangThaiCuocHop.DANG_CHUAN_BI_TAI_LIEU]: "Đang chuẩn bị tài liệu",
  [TrangThaiCuocHop.DA_LEN_LICH]: "Đã lên lịch",
  [TrangThaiCuocHop.DANG_DIEN_RA]: "Đang diễn ra",
  [TrangThaiCuocHop.DA_KET_THUC]: "Đã kết thúc",
  [TrangThaiCuocHop.DA_HUY]: "Đã huỷ",
};

export const MEETING_STATUS_COLOR: Record<TrangThaiCuocHopType, string> = {
  [TrangThaiCuocHop.DANG_CHUAN_BI_TAI_LIEU]: "processing",
  [TrangThaiCuocHop.DA_LEN_LICH]: "blue",
  [TrangThaiCuocHop.DANG_DIEN_RA]: "green",
  [TrangThaiCuocHop.DA_KET_THUC]: "default",
  [TrangThaiCuocHop.DA_HUY]: "red",
};
