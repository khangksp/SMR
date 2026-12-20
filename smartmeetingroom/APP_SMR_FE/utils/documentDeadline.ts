import type { Meeting } from '@/types';

/**
 * Khung thời gian tài liệu trước giờ họp — cùng luật với BE (services/documentDeadline.py) và web:
 *   trước hạn nộp  : Thư ký tải tài liệu MỚI lên
 *   trước hạn duyệt: mọi bước duyệt (gửi duyệt, tham vấn, hoàn thiện, chốt)
 * Hạn null = không giới hạn.
 */
export function documentWindow(meeting?: Pick<Meeting, 'han_nop_tai_lieu' | 'han_duyet_tai_lieu'> | null, now = Date.now()) {
  const submit = meeting?.han_nop_tai_lieu ? new Date(meeting.han_nop_tai_lieu) : null;
  const review = meeting?.han_duyet_tai_lieu ? new Date(meeting.han_duyet_tai_lieu) : null;
  return {
    submitDeadline: submit,
    reviewDeadline: review,
    submitOpen: !submit || now < submit.getTime(),
    reviewOpen: !review || now < review.getTime(),
  };
}

/** "2 ngày 3 giờ", "5 giờ 12 phút", "8 phút" — từ bây giờ tới `to`. */
export function formatRemaining(to: Date, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((to.getTime() - now) / 60000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return hours > 0 ? `${days} ngày ${hours} giờ` : `${days} ngày`;
  if (hours > 0) return mins > 0 ? `${hours} giờ ${mins} phút` : `${hours} giờ`;
  return `${Math.max(1, mins)} phút`;
}

/** "08:30 19/10/2026" theo giờ máy (người dùng ở Việt Nam). */
export function formatDeadline(d: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}
