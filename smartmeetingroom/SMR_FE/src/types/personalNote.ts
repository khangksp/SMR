export interface PersonalNote {
  id: number;
  meeting_id: number;
  document_id: number | null;
  user_id: number;
  noi_dung: string;
  /** Trang tài liệu được ghim (bắt đầu từ 1) — null nếu là ghi chú chung, không neo vị trí. */
  page_number: number | null;
  /** Toạ độ ghim tương đối theo kích thước trang (0..1), độc lập với zoom/độ phân giải. */
  pos_x: number | null;
  pos_y: number | null;
  /** Kích thước vùng tô vàng (0..1, tương đối theo trang) — null nghĩa là ghim 1 điểm, không tô. */
  width: number | null;
  height: number | null;
  created_at: string;
  updated_at: string;
}

/** Một nét bút / tô sáng vẽ trên app (toạ độ 0..1 theo trang: x theo bề rộng, y theo chiều cao;
 *  width tính theo bề rộng trang). Xem BE services/documentInk.py. */
export interface InkStroke {
  tool: "pen" | "highlighter";
  color: string;
  width: number;
  points: [number, number][];
}

/** Nét vẽ của CHÍNH người xem trên 1 trang, theo phiên bản hiện tại của tài liệu. */
export interface InkPage {
  page_number: number;
  version: number;
  strokes: InkStroke[];
  updated_at: string | null;
}
