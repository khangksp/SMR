import { TrangThaiTaiLieu, type TrangThaiTaiLieu as TrangThaiTaiLieuType } from "@/types";

export const DOCUMENT_STATUS_LABEL: Record<TrangThaiTaiLieuType, string> = {
  [TrangThaiTaiLieu.DANG_SOAN]: "Đang soạn",
  [TrangThaiTaiLieu.CHO_CHU_TRI_DUYET]: "Chờ Chủ trì duyệt",
  [TrangThaiTaiLieu.DANG_THAM_VAN]: "Đang tham vấn",
  [TrangThaiTaiLieu.DA_NHAN_GOP_Y]: "Đã nhận góp ý",
  [TrangThaiTaiLieu.CHO_DUYET_CUOI]: "Chờ duyệt cuối",
  [TrangThaiTaiLieu.DA_CHOT]: "Đã chốt",
};

export const DOCUMENT_STATUS_COLOR: Record<TrangThaiTaiLieuType, string> = {
  [TrangThaiTaiLieu.DANG_SOAN]: "default",
  [TrangThaiTaiLieu.CHO_CHU_TRI_DUYET]: "gold",
  [TrangThaiTaiLieu.DANG_THAM_VAN]: "blue",
  [TrangThaiTaiLieu.DA_NHAN_GOP_Y]: "cyan",
  [TrangThaiTaiLieu.CHO_DUYET_CUOI]: "purple",
  [TrangThaiTaiLieu.DA_CHOT]: "green",
};
