/* Service worker CHỈ để nhận thông báo đẩy bảo mật (Quản trị → Bảo mật → Thông báo đẩy về máy này).
 * Không có sự kiện fetch: không lưu đệm, không đụng tới cách trang tải — trang vẫn chạy y như trước. */

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "SMR: cảnh báo bảo mật";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      icon: "/apple-touch-icon.png",
      badge: "/apple-touch-icon.png",
      tag: data.tag || "smr-security",
      renotify: true,
      requireInteraction: data.tag === "smr-ban",
      data: { url: typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/admin/security" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/admin/security", self.location.origin);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      // Đã mở sẵn trang Bảo mật thì đưa lên trước; không thì mở tab mới (không đổi tab đang họp sang trang khác)
      const open = list.find((c) => new URL(c.url).pathname === url.pathname && "focus" in c);
      return open ? open.focus() : self.clients.openWindow(url.href);
    }),
  );
});
