import {
  HinhThucThamDu,
  type HinhThucThamDu as HinhThucThamDuType,
  TrangThaiBienBan,
  type TrangThaiBienBan as TrangThaiBienBanType,
  TrangThaiDiemDanh,
  type TrangThaiDiemDanh as TrangThaiDiemDanhType,
  TrangThaiMoiHop,
  type TrangThaiMoiHop as TrangThaiMoiHopType,
  TrangThaiPhatBieu,
  type TrangThaiPhatBieu as TrangThaiPhatBieuType,
  TrangThaiPhienBieuQuyet,
  type TrangThaiPhienBieuQuyet as TrangThaiPhienBieuQuyetType,
  TrangThaiYeuCauHoTro,
  type TrangThaiYeuCauHoTro as TrangThaiYeuCauHoTroType,
  VaiTro,
  type VaiTro as VaiTroType,
} from "@/types";

export const VAI_TRO_LABEL: Record<VaiTroType, string> = {
  [VaiTro.CHU_TRI]: "Chủ trì",
  [VaiTro.THU_KY]: "Thư ký",
  [VaiTro.DON_VI_THAM_VAN]: "Đơn vị tham vấn",
  [VaiTro.THANH_VIEN]: "Thành viên",
  [VaiTro.HO_TRO_DIEU_HANH]: "Hỗ trợ điều hành",
};

export const INVITE_STATUS_LABEL: Record<TrangThaiMoiHopType, string> = {
  [TrangThaiMoiHop.CHO_PHAN_HOI]: "Chờ phản hồi",
  [TrangThaiMoiHop.DA_CHAP_NHAN]: "Đã chấp nhận",
  [TrangThaiMoiHop.TU_CHOI]: "Từ chối",
};

export const INVITE_STATUS_COLOR: Record<TrangThaiMoiHopType, string> = {
  [TrangThaiMoiHop.CHO_PHAN_HOI]: "default",
  [TrangThaiMoiHop.DA_CHAP_NHAN]: "green",
  [TrangThaiMoiHop.TU_CHOI]: "red",
};

export const ATTENDANCE_STATUS_LABEL: Record<TrangThaiDiemDanhType, string> = {
  [TrangThaiDiemDanh.CHUA_DIEM_DANH]: "Chưa điểm danh",
  [TrangThaiDiemDanh.CO_MAT]: "Có mặt",
  [TrangThaiDiemDanh.VANG_MAT]: "Vắng mặt",
};

export const ATTENDANCE_STATUS_COLOR: Record<TrangThaiDiemDanhType, string> = {
  [TrangThaiDiemDanh.CHUA_DIEM_DANH]: "default",
  [TrangThaiDiemDanh.CO_MAT]: "green",
  [TrangThaiDiemDanh.VANG_MAT]: "red",
};

export const HINH_THUC_LABEL: Record<HinhThucThamDuType, string> = {
  [HinhThucThamDu.TRUC_TIEP]: "Trực tiếp",
  [HinhThucThamDu.TRUC_TUYEN]: "Trực tuyến",
};

export const HINH_THUC_COLOR: Record<HinhThucThamDuType, string> = {
  [HinhThucThamDu.TRUC_TIEP]: "default",
  [HinhThucThamDu.TRUC_TUYEN]: "geekblue",
};

export const SPEAKING_STATUS_LABEL: Record<TrangThaiPhatBieuType, string> = {
  [TrangThaiPhatBieu.DANG_CHO]: "Đang chờ",
  [TrangThaiPhatBieu.DA_CHAP_NHAN]: "Đã chấp nhận",
  [TrangThaiPhatBieu.TU_CHOI]: "Từ chối",
  [TrangThaiPhatBieu.DA_HUY]: "Đã huỷ",
  [TrangThaiPhatBieu.DA_PHAT_BIEU]: "Đã phát biểu",
};

export const SPEAKING_STATUS_COLOR: Record<TrangThaiPhatBieuType, string> = {
  [TrangThaiPhatBieu.DANG_CHO]: "gold",
  [TrangThaiPhatBieu.DA_CHAP_NHAN]: "blue",
  [TrangThaiPhatBieu.TU_CHOI]: "red",
  [TrangThaiPhatBieu.DA_HUY]: "default",
  [TrangThaiPhatBieu.DA_PHAT_BIEU]: "green",
};

export const VOTING_STATUS_LABEL: Record<TrangThaiPhienBieuQuyetType, string> = {
  [TrangThaiPhienBieuQuyet.DANG_DIEN_RA]: "Đang diễn ra",
  [TrangThaiPhienBieuQuyet.DA_KET_THUC]: "Đã kết thúc",
};

export const VOTING_STATUS_COLOR: Record<TrangThaiPhienBieuQuyetType, string> = {
  [TrangThaiPhienBieuQuyet.DANG_DIEN_RA]: "processing",
  [TrangThaiPhienBieuQuyet.DA_KET_THUC]: "default",
};

export const MINUTES_STATUS_LABEL: Record<TrangThaiBienBanType, string> = {
  [TrangThaiBienBan.DU_THAO]: "Dự thảo",
  [TrangThaiBienBan.CHO_DUYET]: "Chờ duyệt",
  [TrangThaiBienBan.DA_DUYET]: "Đã duyệt",
};

export const MINUTES_STATUS_COLOR: Record<TrangThaiBienBanType, string> = {
  [TrangThaiBienBan.DU_THAO]: "default",
  [TrangThaiBienBan.CHO_DUYET]: "gold",
  [TrangThaiBienBan.DA_DUYET]: "green",
};

export const SUPPORT_REQUEST_STATUS_LABEL: Record<TrangThaiYeuCauHoTroType, string> = {
  [TrangThaiYeuCauHoTro.CHO_XU_LY]: "Chờ xử lý",
  [TrangThaiYeuCauHoTro.DA_XU_LY]: "Đã xử lý",
  [TrangThaiYeuCauHoTro.DA_HUY]: "Đã huỷ",
};

export const SUPPORT_REQUEST_STATUS_COLOR: Record<TrangThaiYeuCauHoTroType, string> = {
  [TrangThaiYeuCauHoTro.CHO_XU_LY]: "gold",
  [TrangThaiYeuCauHoTro.DA_XU_LY]: "green",
  [TrangThaiYeuCauHoTro.DA_HUY]: "default",
};
