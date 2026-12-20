import { apiGet, apiPost } from '@/utils/apiClient';
import { Notification, Paginated } from '@/types';

/**
 * Danh sách thông báo có phân trang (GET /notifications?page=&page_size=), mới nhất trước.
 * unreadOnly: chỉ lấy thông báo chưa đọc.
 */
export async function getNotificationsPage(
  page = 1,
  pageSize = 20,
  unreadOnly = false,
): Promise<Paginated<Notification>> {
  return apiGet<Paginated<Notification>>('/notifications', {
    page,
    page_size: pageSize,
    ...(unreadOnly ? { unread: 1 } : {}),
  });
}

/** Toàn bộ thông báo (không phân trang) — chỉ dùng khi thật sự cần cả danh sách. */
export async function getNotifications(): Promise<Notification[]> {
  return apiGet<Notification[]>('/notifications');
}

/** Số thông báo chưa đọc — cho badge (GET /notifications/unread-count). */
export async function getUnreadNotificationCount(): Promise<number> {
  const res = await apiGet<{ count: number }>('/notifications/unread-count');
  return res?.count ?? 0;
}

/** Đánh dấu đã đọc 1 thông báo (POST /notifications/<id>/read). */
export async function markNotificationRead(id: number): Promise<Notification> {
  return apiPost<Notification>(`/notifications/${id}/read`);
}

/** Đánh dấu TẤT CẢ thông báo là đã đọc (POST /notifications/read-all) — 1 request duy nhất. */
export async function markAllNotificationsRead(): Promise<number> {
  const res = await apiPost<{ updated: number }>('/notifications/read-all');
  return res?.updated ?? 0;
}
