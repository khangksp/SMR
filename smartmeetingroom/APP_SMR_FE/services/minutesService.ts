import { apiGet, apiPost, apiPut } from '@/utils/apiClient';
import { MeetingMinutes, MinutesDocument } from '@/types';

export interface MinutesResponse {
  meeting?: any;
  participants?: any[];
  minutes: MeetingMinutes | null;
  /** Biên bản soạn trên web: Chủ trì, Thư ký luôn có; người khác có khi đã công bố. */
  document?: MinutesDocument | null;
}

/** Biên bản kèm toàn văn (GET /meetings/<id>/minutes). */
export async function getMinutesFull(meetingId: number): Promise<MinutesResponse> {
  return apiGet<MinutesResponse>(`/meetings/${meetingId}/minutes`);
}

/**
 * Lấy thông tin Biên bản cuộc họp (GET /meetings/<id>/minutes)
 */
export async function getMeetingMinutes(meetingId: number): Promise<MeetingMinutes | null> {
  const res = await apiGet<MinutesResponse | MeetingMinutes>(`/meetings/${meetingId}/minutes`);
  if (!res) return null;
  if ('minutes' in res) {
    return res.minutes;
  }
  return res as MeetingMinutes;
}

/**
 * Thư ký tạo bản dự thảo biên bản cuộc họp mới (POST /meetings/<id>/minutes)
 * Trạng thái khởi tạo: DU_THAO
 */
export async function createDraftMinutes(meetingId: number): Promise<MeetingMinutes> {
  return apiPost<MeetingMinutes>(`/meetings/${meetingId}/minutes`);
}

/**
 * Thư ký cập nhật nội dung biên bản cuộc họp (PUT /meetings/<id>/minutes)
 * Chỉ thực hiện được khi biên bản đang ở trạng thái DU_THAO
 */
export async function updateDraftMinutes(
  meetingId: number,
  payload: {
    noi_dung_chinh?: string;
    y_kien_thao_luan?: string;
    ket_luan_chu_tri?: string;
  },
): Promise<MeetingMinutes> {
  return apiPut<MeetingMinutes>(`/meetings/${meetingId}/minutes`, payload);
}

/**
 * Thư ký nộp biên bản lên Chủ trì phê duyệt (POST /meetings/<id>/minutes/submit)
 * Chuyển trạng thái: DU_THAO -> CHO_DUYET
 */
export async function submitMinutes(meetingId: number): Promise<MeetingMinutes> {
  return apiPost<MeetingMinutes>(`/meetings/${meetingId}/minutes/submit`);
}

/**
 * Chủ trì duyệt biên bản cuộc họp (POST /meetings/<id>/minutes/chair-review)
 * @param approved: true = Duyệt (DA_DUYET), false = Yêu cầu sửa lại (DU_THAO)
 */
export async function chairReviewMinutes(meetingId: number, approved: boolean): Promise<MeetingMinutes> {
  return apiPost<MeetingMinutes>(`/meetings/${meetingId}/minutes/chair-review`, {
    approved,
  });
}
