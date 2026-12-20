import type { DonVi } from "./donVi";

/** Tư cách của mình đối với một nội dung lấy ý kiến (BE: services/opinionPoll.py::get_my_roles). */
export type PollRole = "NGUOI_TAO" | "NGUOI_CHO_Y_KIEN" | "NGUOI_THEO_DOI";

export interface PollVote {
  id: number;
  poll_id: number;
  user_id: number;
  lua_chon: string[];
  y_kien_khac: string | null;
  /** NHAP = lưu nháp (chưa tính vào kết quả), DA_GUI = đã gửi. */
  trang_thai: "NHAP" | "DA_GUI";
  created_at: string;
  submitted_at: string | null;
}

export interface OpinionPoll {
  id: number;
  tieu_de: string;
  noi_dung: string | null;
  cac_lua_chon: string[];
  cho_chon_nhieu: boolean;
  /** Người được hỏi được THÊM LỰA CHỌN mới (ai cũng chọn được, tính % như đáp án gốc). */
  cho_y_kien_khac: boolean;
  /** Lựa chọn do người được hỏi thêm vào, kèm ai thêm — người thêm / người tạo gỡ được khi chưa ai khác chọn. */
  lua_chon_them: { lua_chon: string; user_id: number; ho_va_ten: string | null }[];
  /** Biểu quyết mật = ẩn danh: ai cũng thấy số phiếu, không ai (kể cả người tạo) thấy ai chọn gì. */
  bi_mat: boolean;
  han_chot: string | null;
  trang_thai: "DANG_MO" | "DA_DONG";
  created_by: number | null;
  creator: { id: number; ho_va_ten: string } | null;
  created_at: string;
  closed_at: string | null;
}

/** Một dòng ở trang danh sách — kèm sẵn tư cách của mình và phiếu của mình. */
export interface OpinionPollListItem extends OpinionPoll {
  /** Còn mở: chưa đóng và chưa quá hạn chót. */
  dang_mo: boolean;
  vai_tro_cua_toi: PollRole[];
  duoc_bau: boolean;
  xem_duoc_ket_qua: boolean;
  phieu_cua_toi: PollVote | null;
}

export interface PollTarget {
  id: number;
  poll_id: number;
  user_id: number | null;
  don_vi_id: number | null;
  vai_tro: "NGUOI_CHO_Y_KIEN" | "NGUOI_THEO_DOI";
  user: { id: number; ho_va_ten: string; email: string } | null;
  don_vi: DonVi | null;
}

export interface OpinionPollDetail extends OpinionPollListItem {
  targets: PollTarget[];
}

export interface PollResults {
  poll: OpinionPoll;
  dang_mo: boolean;
  /** Phiếu mật: `nguoi_theo_dap_an` rỗng, `chi_tiet[].lua_chon` rỗng. */
  an_danh: boolean;
  tally: Record<string, number>;
  nguoi_theo_dap_an: Record<string, { user_id: number; ho_va_ten: string }[]>;
  /** Ý kiến gõ tay từ trước khi đổi sang "thêm lựa chọn" (phiếu mật thì không có tên). */
  cac_y_kien_khac: { ho_va_ten: string | null; noi_dung: string }[];
  chi_tiet: {
    user_id: number;
    ho_va_ten: string;
    don_vi: string | null;
    dai_dien_don_vi: string[];
    lua_chon: string[];
    y_kien_khac: string | null;
    submitted_at: string | null;
  }[];
  chua_bau: { user_id: number; ho_va_ten: string; dai_dien_don_vi: string[] }[];
  tong_duoc_hoi: number;
  tong_da_bau: number;
  /** Đơn vị được hỏi mà chưa có trưởng — không ai trả lời thay được. */
  don_vi_khong_co_truong: string[];
}

export interface PollPayload {
  tieu_de: string;
  noi_dung?: string | null;
  cac_lua_chon: string[];
  cho_chon_nhieu: boolean;
  cho_y_kien_khac: boolean;
  bi_mat: boolean;
  han_chot?: string | null;
  nguoi_cho_y_kien_ids: number[];
  don_vi_cho_y_kien_ids: number[];
  nguoi_theo_doi_ids: number[];
}
