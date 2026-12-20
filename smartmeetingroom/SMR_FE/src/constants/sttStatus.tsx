import { CheckCircleOutlined, LoadingOutlined } from "@ant-design/icons";

import type { TrangThaiSTT } from "@/types";

/** Nhãn trạng thái gửi bản ghi sang AI Meeting (STT). Dùng chung cho tab Ghi âm và tab AI Meeting
 *  để hai nơi không nói hai kiểu về cùng một trạng thái. */
export const STT_TAG: Record<
  TrangThaiSTT | "CHUA_GUI",
  { color: string; label: string; icon?: React.ReactNode }
> = {
  CHO_XU_LY: { color: "gold", label: "Chờ AI xử lý", icon: <LoadingOutlined /> },
  DANG_XU_LY: { color: "processing", label: "AI đang chuyển thành chữ", icon: <LoadingOutlined /> },
  HOAN_THANH: { color: "success", label: "Đã có phụ đề", icon: <CheckCircleOutlined /> },
  LOI: { color: "error", label: "Lỗi STT" },
  TAT: { color: "default", label: "Tích hợp đang tắt" },
  CHUA_GUI: { color: "default", label: "Chưa gửi AI" },
};
