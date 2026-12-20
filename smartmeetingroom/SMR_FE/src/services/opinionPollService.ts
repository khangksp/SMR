import { request } from "@/api/client";
import type {
  OpinionPoll,
  OpinionPollDetail,
  OpinionPollListItem,
  PollPayload,
  PollResults,
  PollVote,
} from "@/types";

/** Lấy ý kiến / biểu quyết NGOÀI cuộc họp — BE routes/opinionPoll.py. */
export const opinionPollService = {
  list() {
    return request<OpinionPollListItem[]>({ method: "GET", url: "/opinion-polls" });
  },

  get(id: number) {
    return request<OpinionPollDetail>({ method: "GET", url: `/opinion-polls/${id}` });
  },

  create(payload: PollPayload) {
    return request<OpinionPoll>({ method: "POST", url: "/opinion-polls", data: payload });
  },

  update(id: number, payload: Partial<PollPayload>) {
    return request<OpinionPoll>({ method: "PUT", url: `/opinion-polls/${id}`, data: payload });
  },

  remove(id: number) {
    return request<null>({ method: "DELETE", url: `/opinion-polls/${id}` });
  },

  close(id: number) {
    return request<OpinionPoll>({ method: "POST", url: `/opinion-polls/${id}/close` });
  },

  /** Gửi lựa chọn (gửi lại để đổi). `lua_chon: []` = rút phiếu, BE trả null. */
  vote(id: number, body: { lua_chon: string[]; y_kien_khac?: string | null }) {
    return request<PollVote | null>({ method: "POST", url: `/opinion-polls/${id}/vote`, data: body });
  },

  /** Thêm một lựa chọn mới (phiếu cho phép) và chọn luôn nó. */
  addOption(id: number, lua_chon: string) {
    return request<OpinionPollDetail>({ method: "POST", url: `/opinion-polls/${id}/options`, data: { lua_chon } });
  },

  /** Gỡ lựa chọn mình (hoặc người được hỏi) thêm — khi chưa ai khác chọn. */
  removeOption(id: number, lua_chon: string) {
    return request<OpinionPollDetail>({ method: "POST", url: `/opinion-polls/${id}/options/remove`, data: { lua_chon } });
  },

  results(id: number) {
    return request<PollResults>({ method: "GET", url: `/opinion-polls/${id}/results` });
  },
};
