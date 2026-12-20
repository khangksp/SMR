// Khớp 1-1 với app/models/enums.py bên SMR_BE — xem API_DOCS.md mục 19.

export const VaiTro = {
  CHU_TRI: "CHU_TRI",
  THU_KY: "THU_KY",
  DON_VI_THAM_VAN: "DON_VI_THAM_VAN",
  THANH_VIEN: "THANH_VIEN",
  // Không phải vai trò cố định — quyền tạm thời Chủ trì gán thêm cho 1 người tham dự.
  HO_TRO_DIEU_HANH: "HO_TRO_DIEU_HANH",
} as const;
export type VaiTro = (typeof VaiTro)[keyof typeof VaiTro];

export const TrangThaiMoiHop = {
  CHO_PHAN_HOI: "CHO_PHAN_HOI",
  DA_CHAP_NHAN: "DA_CHAP_NHAN",
  TU_CHOI: "TU_CHOI",
} as const;
export type TrangThaiMoiHop = (typeof TrangThaiMoiHop)[keyof typeof TrangThaiMoiHop];

export const TrangThaiDiemDanh = {
  CHUA_DIEM_DANH: "CHUA_DIEM_DANH",
  CO_MAT: "CO_MAT",
  VANG_MAT: "VANG_MAT",
} as const;
export type TrangThaiDiemDanh = (typeof TrangThaiDiemDanh)[keyof typeof TrangThaiDiemDanh];

/** Tham dự tại phòng hay từ xa (đi công tác, ở cơ sở khác). */
export const HinhThucThamDu = {
  TRUC_TIEP: "TRUC_TIEP",
  TRUC_TUYEN: "TRUC_TUYEN",
} as const;
export type HinhThucThamDu = (typeof HinhThucThamDu)[keyof typeof HinhThucThamDu];

export const LoaiCuocHop = {
  CO_BIEU_QUYET: "CO_BIEU_QUYET",
  KHONG_BIEU_QUYET: "KHONG_BIEU_QUYET",
} as const;
export type LoaiCuocHop = (typeof LoaiCuocHop)[keyof typeof LoaiCuocHop];

export const TrangThaiCuocHop = {
  DANG_CHUAN_BI_TAI_LIEU: "DANG_CHUAN_BI_TAI_LIEU",
  DA_LEN_LICH: "DA_LEN_LICH",
  DANG_DIEN_RA: "DANG_DIEN_RA",
  DA_KET_THUC: "DA_KET_THUC",
  DA_HUY: "DA_HUY",
} as const;
export type TrangThaiCuocHop = (typeof TrangThaiCuocHop)[keyof typeof TrangThaiCuocHop];

export const TrangThaiTaiLieu = {
  DANG_SOAN: "DANG_SOAN",
  CHO_CHU_TRI_DUYET: "CHO_CHU_TRI_DUYET",
  DANG_THAM_VAN: "DANG_THAM_VAN",
  DA_NHAN_GOP_Y: "DA_NHAN_GOP_Y",
  CHO_DUYET_CUOI: "CHO_DUYET_CUOI",
  DA_CHOT: "DA_CHOT",
} as const;
export type TrangThaiTaiLieu = (typeof TrangThaiTaiLieu)[keyof typeof TrangThaiTaiLieu];

export const LoaiThongBao = {
  THU_MOI: "THU_MOI",
  NHAC_LICH: "NHAC_LICH",
  TAI_LIEU_CHOT: "TAI_LIEU_CHOT",
  BIEN_BAN_CONG_BO: "BIEN_BAN_CONG_BO",
  YEU_CAU_HO_TRO: "YEU_CAU_HO_TRO",
  BAT_DAU_HOP: "BAT_DAU_HOP",
  THAY_DOI_LICH: "THAY_DOI_LICH",
  HUY_HOP: "HUY_HOP",
  TAI_LIEU: "TAI_LIEU",
  LAY_Y_KIEN: "LAY_Y_KIEN",
  GIAO_VIEC: "GIAO_VIEC",
  BIEN_BAN_DUYET: "BIEN_BAN_DUYET",
} as const;
export type LoaiThongBao = (typeof LoaiThongBao)[keyof typeof LoaiThongBao];

export const TrangThaiPhatBieu = {
  DANG_CHO: "DANG_CHO",
  DA_CHAP_NHAN: "DA_CHAP_NHAN",
  TU_CHOI: "TU_CHOI",
  DA_HUY: "DA_HUY",
  DA_PHAT_BIEU: "DA_PHAT_BIEU",
} as const;
export type TrangThaiPhatBieu = (typeof TrangThaiPhatBieu)[keyof typeof TrangThaiPhatBieu];

export const TrangThaiPhien = {
  ACTIVE: "ACTIVE",
  ENDED: "ENDED",
} as const;
export type TrangThaiPhien = (typeof TrangThaiPhien)[keyof typeof TrangThaiPhien];

export const TrangThaiPhienBieuQuyet = {
  DANG_DIEN_RA: "DANG_DIEN_RA",
  DA_KET_THUC: "DA_KET_THUC",
} as const;
export type TrangThaiPhienBieuQuyet = (typeof TrangThaiPhienBieuQuyet)[keyof typeof TrangThaiPhienBieuQuyet];

export const TrangThaiBienBan = {
  DU_THAO: "DU_THAO",
  CHO_DUYET: "CHO_DUYET",
  DA_DUYET: "DA_DUYET",
} as const;
export type TrangThaiBienBan = (typeof TrangThaiBienBan)[keyof typeof TrangThaiBienBan];

export const TrangThaiYeuCauHoTro = {
  CHO_XU_LY: "CHO_XU_LY",
  DA_XU_LY: "DA_XU_LY",
  DA_HUY: "DA_HUY",
} as const;
export type TrangThaiYeuCauHoTro = (typeof TrangThaiYeuCauHoTro)[keyof typeof TrangThaiYeuCauHoTro];
