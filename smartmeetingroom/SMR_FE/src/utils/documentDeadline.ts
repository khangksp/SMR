import dayjs from "dayjs";

import type { Meeting } from "@/types";

/**
 * Khung thời gian tài liệu trước giờ họp — cùng luật với BE (services/documentDeadline.py):
 *   trước hạn nộp  : Thư ký tải tài liệu MỚI lên
 *   trước hạn duyệt: mọi bước duyệt (gửi duyệt, tham vấn, hoàn thiện, chốt)
 * Hạn null = không giới hạn.
 */
export function documentWindow(meeting: Pick<Meeting, "han_nop_tai_lieu" | "han_duyet_tai_lieu"> | undefined, now = dayjs()) {
  const submitDeadline = meeting?.han_nop_tai_lieu ? dayjs(meeting.han_nop_tai_lieu) : null;
  const reviewDeadline = meeting?.han_duyet_tai_lieu ? dayjs(meeting.han_duyet_tai_lieu) : null;
  return {
    submitDeadline,
    reviewDeadline,
    submitOpen: !submitDeadline || now.isBefore(submitDeadline),
    reviewOpen: !reviewDeadline || now.isBefore(reviewDeadline),
  };
}

/** "2 ngày 3 giờ", "5 giờ 12 phút", "8 phút" — khoảng cách từ bây giờ tới `to` (dương). */
export function formatRemaining(to: dayjs.Dayjs, now = dayjs()) {
  const minutes = Math.max(0, to.diff(now, "minute"));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return hours > 0 ? `${days} ngày ${hours} giờ` : `${days} ngày`;
  if (hours > 0) return mins > 0 ? `${hours} giờ ${mins} phút` : `${hours} giờ`;
  return `${Math.max(1, mins)} phút`;
}
