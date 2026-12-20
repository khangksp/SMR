import { apiDelete, apiGet, apiPost, apiPut } from '@/utils/apiClient';
import { AgendaItem } from '@/types';
import { PickedFile, toFormFile } from '@/utils/files';

export interface AgendaItemPayload {
  tieu_de: string;
  thu_tu?: number;
  mo_ta?: string;
  thoi_luong_phut?: number | null;
  nguoi_trinh_bay_user_id?: number | null;
  /** File đính kèm (slide, tờ trình...) — tuỳ chọn */
  file?: PickedFile | null;
}

function toFormData(payload: AgendaItemPayload): FormData {
  const fd = new FormData();
  fd.append('tieu_de', payload.tieu_de);
  if (payload.thu_tu !== undefined) fd.append('thu_tu', String(payload.thu_tu));
  if (payload.mo_ta) fd.append('mo_ta', payload.mo_ta);
  if (payload.thoi_luong_phut) fd.append('thoi_luong_phut', String(payload.thoi_luong_phut));
  if (payload.nguoi_trinh_bay_user_id)
    fd.append('nguoi_trinh_bay_user_id', String(payload.nguoi_trinh_bay_user_id));
  if (payload.file) fd.append('file', toFormFile(payload.file));
  return fd;
}

/** Danh sách chương trình họp (GET /meetings/<id>/agenda-items) */
export async function getAgendaItems(meetingId: number): Promise<AgendaItem[]> {
  return apiGet<AgendaItem[]>(`/meetings/${meetingId}/agenda-items`);
}

/** Thêm mục chương trình (POST, multipart) — Thư ký */
export async function createAgendaItem(meetingId: number, payload: AgendaItemPayload): Promise<AgendaItem> {
  return apiPost<AgendaItem>(`/meetings/${meetingId}/agenda-items`, toFormData(payload));
}

/** Sửa mục chương trình (PUT, multipart) — Thư ký */
export async function updateAgendaItem(
  meetingId: number,
  itemId: number,
  payload: AgendaItemPayload,
): Promise<AgendaItem> {
  return apiPut<AgendaItem>(`/meetings/${meetingId}/agenda-items/${itemId}`, toFormData(payload));
}

/** Xoá mục chương trình — Thư ký */
export async function deleteAgendaItem(meetingId: number, itemId: number): Promise<void> {
  return apiDelete<void>(`/meetings/${meetingId}/agenda-items/${itemId}`);
}

/** Đường dẫn file đính kèm của mục (dùng với utils/files.downloadAndOpen) */
export function agendaItemFileEndpoint(meetingId: number, itemId: number): string {
  return `/meetings/${meetingId}/agenda-items/${itemId}/file`;
}
