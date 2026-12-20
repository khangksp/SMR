import { downloadFile, request } from "@/api/client";
import type { AgendaItem } from "@/types";

export interface AgendaItemPayload {
  tieu_de: string;
  thu_tu?: number;
  mo_ta?: string;
  thoi_luong_phut?: number;
  /** null (khác undefined) để CHỦ ĐỘNG bỏ người trình bày đã chọn trước đó. */
  nguoi_trinh_bay_user_id?: number | null;
  file?: File;
}

function toFormData(payload: Partial<AgendaItemPayload>) {
  const formData = new FormData();
  if (payload.tieu_de !== undefined) formData.append("tieu_de", payload.tieu_de);
  if (payload.thu_tu !== undefined) formData.append("thu_tu", String(payload.thu_tu));
  if (payload.mo_ta !== undefined) formData.append("mo_ta", payload.mo_ta);
  if (payload.thoi_luong_phut !== undefined) {
    formData.append("thoi_luong_phut", String(payload.thoi_luong_phut));
  }
  if (payload.nguoi_trinh_bay_user_id !== undefined) {
    formData.append(
      "nguoi_trinh_bay_user_id",
      payload.nguoi_trinh_bay_user_id == null ? "" : String(payload.nguoi_trinh_bay_user_id),
    );
  }
  if (payload.file) formData.append("file", payload.file);
  return formData;
}

export const agendaItemService = {
  list(meetingId: number) {
    return request<AgendaItem[]>({ method: "GET", url: `/meetings/${meetingId}/agenda-items` });
  },

  create(meetingId: number, payload: AgendaItemPayload) {
    return request<AgendaItem>({
      method: "POST",
      url: `/meetings/${meetingId}/agenda-items`,
      data: toFormData(payload),
    });
  },

  update(meetingId: number, itemId: number, payload: Partial<AgendaItemPayload>) {
    return request<AgendaItem>({
      method: "PUT",
      url: `/meetings/${meetingId}/agenda-items/${itemId}`,
      data: toFormData(payload),
    });
  },

  remove(meetingId: number, itemId: number) {
    return request<null>({
      method: "DELETE",
      url: `/meetings/${meetingId}/agenda-items/${itemId}`,
    });
  },

  downloadFile(meetingId: number, itemId: number, tieuDe: string) {
    return downloadFile(`/meetings/${meetingId}/agenda-items/${itemId}/file`, tieuDe);
  },
};
