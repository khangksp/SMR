/**
 * Số trên thanh tab dưới (việc cần làm, thông báo chưa đọc). Thanh tab tự tải lại khi đổi tab, khi có
 * socket `notification_created` / `tasks_updated` và khi app mở lại; màn nào tự làm đổi số (đọc thông
 * báo, đổi trạng thái việc) thì gọi `refreshBadges()` để số đổi ngay.
 */
type Listener = () => void;
const listeners = new Set<Listener>();

export function onBadgesRefresh(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function refreshBadges() {
  listeners.forEach((l) => l());
}
