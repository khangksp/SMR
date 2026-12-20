import { apiGet, apiPost } from '@/utils/apiClient';
import { OpinionPoll, OpinionPollResults, OpinionPollVote } from '@/types';

/**
 * Lấy ý kiến / biểu quyết NGOÀI cuộc họp (BE routes/opinionPoll.py). App chỉ làm phần của người được hỏi:
 * xem danh sách, bình chọn (chạm là gửi, chạm lại là bỏ), thêm lựa chọn, xem kết quả. Tạo, sửa, đóng phiếu làm trên web.
 */

/** Mọi phiếu liên quan tới mình (được hỏi, theo dõi, tạo, hoặc được hỏi qua đơn vị mình làm trưởng). */
export async function getPolls(onlyOpen = false): Promise<OpinionPoll[]> {
  return apiGet<OpinionPoll[]>('/opinion-polls', onlyOpen ? { dang_mo: 1 } : undefined);
}

export async function getPoll(id: number): Promise<OpinionPoll> {
  return apiGet<OpinionPoll>(`/opinion-polls/${id}`);
}

/** Gửi lựa chọn (gửi lại để đổi). `lua_chon: []` = rút phiếu, BE trả null. */
export async function votePoll(
  id: number,
  body: { lua_chon: string[]; y_kien_khac?: string | null },
): Promise<OpinionPollVote | null> {
  return apiPost<OpinionPollVote | null>(`/opinion-polls/${id}/vote`, body);
}

/** Thêm một lựa chọn mới (phiếu cho phép) và chọn luôn nó. Trả chi tiết phiếu. */
export async function addPollOption(id: number, lua_chon: string): Promise<OpinionPoll> {
  return apiPost<OpinionPoll>(`/opinion-polls/${id}/options`, { lua_chon });
}

/** Gỡ lựa chọn do người được hỏi thêm (người thêm / người tạo, khi chưa ai khác chọn). */
export async function removePollOption(id: number, lua_chon: string): Promise<OpinionPoll> {
  return apiPost<OpinionPoll>(`/opinion-polls/${id}/options/remove`, { lua_chon });
}

/** Kết quả: số phiếu từng đáp án; phiếu thường kèm ai chọn gì, phiếu mật thì không. */
export async function getPollResults(id: number): Promise<OpinionPollResults> {
  return apiGet<OpinionPollResults>(`/opinion-polls/${id}/results`);
}

/** Phiếu đang chờ chính mình trả lời: được hỏi, còn mở, chưa gửi chính thức. */
export function needsMyAnswer(p: OpinionPoll): boolean {
  return p.duoc_bau && p.dang_mo && p.phieu_cua_toi?.trang_thai !== 'DA_GUI';
}
