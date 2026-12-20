import { request } from "@/api/client";
import type { AppNotification } from "@/types";

export const notificationService = {
  list() {
    return request<AppNotification[]>({ method: "GET", url: "/notifications" });
  },

  markAsRead(notificationId: number) {
    return request<AppNotification>({
      method: "POST",
      url: `/notifications/${notificationId}/read`,
    });
  },

  markAllAsRead() {
    return request<{ updated: number }>({ method: "POST", url: "/notifications/read-all" });
  },

  unreadCount() {
    return request<{ count: number }>({ method: "GET", url: "/notifications/unread-count" });
  },
};
