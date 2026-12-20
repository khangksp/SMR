import { useQuery, useQueryClient } from "@tanstack/react-query";

import { opinionPollService } from "@/services/opinionPollService";
import type { OpinionPollListItem } from "@/types";

import { useSocketEvent } from "./useSocketEvent";

/** Danh sách nội dung lấy ý kiến của mình. Có người tạo phiếu mới hỏi mình ⇒ BE bắn
 * `notification_created` (loai LAY_Y_KIEN) vào room cá nhân — nạp lại ngay. */
export function useOpinionPolls() {
  const queryClient = useQueryClient();
  useSocketEvent<{ loai?: string }>("notification_created", (d) => {
    if (d?.loai === "LAY_Y_KIEN") queryClient.invalidateQueries({ queryKey: ["opinion-polls"] });
  });
  useSocketEvent("opinion_poll_updated", () => queryClient.invalidateQueries({ queryKey: ["opinion-polls"] }));
  return useQuery({ queryKey: ["opinion-polls"], queryFn: () => opinionPollService.list() });
}

export function useOpinionPoll(id: number) {
  const queryClient = useQueryClient();
  // Ai đó vừa gửi ý kiến / người tạo sửa, đóng phiếu ⇒ tải lại chi tiết + kết quả ngay.
  useSocketEvent<{ poll_id?: number }>("opinion_poll_updated", (d) => {
    if (d?.poll_id !== id) return;
    queryClient.invalidateQueries({ queryKey: ["opinion-poll", id] });
    queryClient.invalidateQueries({ queryKey: ["opinion-poll-results", id] });
  });
  return useQuery({
    queryKey: ["opinion-poll", id],
    queryFn: () => opinionPollService.get(id),
    enabled: Number.isFinite(id),
  });
}

export function usePollResults(id: number, enabled: boolean) {
  return useQuery({
    queryKey: ["opinion-poll-results", id],
    queryFn: () => opinionPollService.results(id),
    enabled: enabled && Number.isFinite(id),
  });
}

/** Còn chờ mình trả lời: được hỏi, phiếu còn mở, chưa gửi (nháp vẫn tính là chưa gửi). */
export function needsMyAnswer(p: OpinionPollListItem) {
  return p.duoc_bau && p.dang_mo && p.phieu_cua_toi?.trang_thai !== "DA_GUI";
}
