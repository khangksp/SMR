import { MeetingTask } from '@/types';

/** Còn ≤ chừng này ngày (hoặc đã quá hạn) thì coi là "sắp đến hạn": đẩy lên đầu trang chủ. */
export const DUE_SOON_DAYS = 3;

/** Số ngày từ hôm nay (giờ máy) tới hạn: âm = quá hạn, 0 = hôm nay; null nếu chưa đặt hạn. */
export function daysLeft(task: Pick<MeetingTask, 'thoi_han'>): number | null {
  if (!task.thoi_han) return null;
  const [y, m, d] = task.thoi_han.split('-').map(Number);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((new Date(y, m - 1, d).getTime() - today.getTime()) / 86400000);
}

/** Việc chưa xong, đã quá hạn hoặc còn ≤ DUE_SOON_DAYS ngày. */
export function isDueSoon(task: MeetingTask): boolean {
  const days = daysLeft(task);
  return task.trang_thai !== 'HOAN_THANH' && days !== null && days <= DUE_SOON_DAYS;
}

/** Chữ + màu cho hạn việc (thẻ việc, popup). `short`: bỏ ngày cụ thể, dùng ở chỗ chật. */
export function deadlineInfo(task: MeetingTask, short = false): { text: string; color: string; bg: string } {
  if (!task.thoi_han) return { text: 'Chưa đặt hạn', color: '#94A3B8', bg: '#F8FAFC' };
  const days = daysLeft(task) as number;
  const [y, m, d] = task.thoi_han.split('-');
  const date = `${d}/${m}/${y}`;
  const withDate = (s: string) => (short ? s : `${s} · ${date}`);
  if (task.trang_thai === 'HOAN_THANH') return { text: `Hạn ${date}`, color: '#64748B', bg: '#F1F5F9' };
  if (days < 0) return { text: withDate(`Quá hạn ${-days} ngày`), color: '#DC2626', bg: '#FEF2F2' };
  if (days === 0) return { text: withDate('Hạn hôm nay'), color: '#EA580C', bg: '#FFF7ED' };
  if (days <= DUE_SOON_DAYS) return { text: withDate(`Còn ${days} ngày`), color: '#EA580C', bg: '#FFF7ED' };
  return { text: withDate(`Còn ${days} ngày`), color: '#334155', bg: '#F1F5F9' };
}
