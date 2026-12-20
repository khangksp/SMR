import { useSyncExternalStore } from 'react';

/** Thứ tự các tab dưới (= tên file trong app/(tabs)/). Dùng chung cho thanh tab và vuốt chuyển tab. */
export const TAB_ORDER = ['home', 'tasks', 'rooms', 'notifications', 'profile'] as const;
export type TabName = (typeof TAB_ORDER)[number];

// Tab Phòng họp chỉ dành cho người quản lý phòng — thanh tab tải quyền từ hồ sơ rồi báo vào đây.
let canManageRooms = false;
const listeners = new Set<() => void>();

export function setCanManageRooms(value: boolean) {
  if (value === canManageRooms) return;
  canManageRooms = value;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
const getSnapshot = () => canManageRooms;

/** Danh sách tab đang hiện, tự cập nhật khi quyền quản lý phòng đổi (đổi tài khoản).
 *  Phải đọc qua useSyncExternalStore: app bật React Compiler, gọi thẳng một hàm đọc biến ngoài React
 *  thì kết quả bị ghi nhớ mãi, không tính lại khi quyền đổi. */
export function useVisibleTabs(): TabName[] {
  const manage = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return TAB_ORDER.filter((t) => t !== 'rooms' || manage);
}
