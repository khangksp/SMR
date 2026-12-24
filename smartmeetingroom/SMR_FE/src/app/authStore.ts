import { create } from "zustand";

import { clearLocalSession, hasSession, migrateLegacySession, waitForEmbeddedToken } from "@/api/client";
import { queryClient } from "@/app/queryClient";
import { disconnectSocket } from "@/services/socketClient";
import { authService } from "@/services/authService";
import type { GoogleLoginPayload, User } from "@/types";

/** Báo các tab khác cùng trình duyệt khi đăng nhập / đăng xuất (cookie phiên dùng chung mọi tab). */
const authChannel: BroadcastChannel | null =
  typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("smr_auth") : null;

export type AuthBroadcast = { type: "login"; uid: number } | { type: "logout" };

export function onAuthBroadcast(handler: (msg: AuthBroadcast) => void): () => void {
  if (!authChannel) return () => undefined;
  const listener = (e: MessageEvent<AuthBroadcast>) => handler(e.data);
  authChannel.addEventListener("message", listener);
  return () => authChannel.removeEventListener("message", listener);
}

interface AuthState {
  user: User | null;
  /** true trong lúc kiểm tra phiên đã có lúc app khởi động (tránh flash màn hình login). */
  isInitializing: boolean;
  hydrate: () => Promise<void>;
  loginWithGoogle: (payload: GoogleLoginPayload) => Promise<void>;
  /** Thu hồi phiên trên server (best-effort) rồi xoá phiên cục bộ. */
  logout: () => Promise<void>;
  /** Cập nhật user hiện tại trong store sau khi PATCH /auth/me thành công — tránh phải hydrate lại
   * từ đầu chỉ để phản ánh 1 thay đổi nhỏ (vd đổi đơn vị). */
  setUser: (user: User) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isInitializing: true,

  async hydrate() {
    await waitForEmbeddedToken();
    // Phiên cũ (token trong localStorage) → chuyển sang cookie một lần.
    await migrateLegacySession();
    // Còn cookie gia hạn là đủ để khôi phục phiên: /auth/me dính 401 sẽ được client.ts tự gia hạn.
    if (!hasSession()) {
      set({ isInitializing: false });
      return;
    }
    try {
      const user = await authService.me();
      set({ user, isInitializing: false });
    } catch {
      set({ user: null, isInitializing: false });
    }
  },

  async loginWithGoogle(payload) {
    const result = await authService.loginWithGoogle(payload);
    // Dữ liệu đã tải (danh sách họp, thông báo...) là của người trước — không được để người mới thấy.
    queryClient.clear();
    set({ user: result.user });
    authChannel?.postMessage({ type: "login", uid: result.user.id } satisfies AuthBroadcast);
  },

  async logout() {
    try {
      await authService.logout();
    } catch {
      // phiên đã hết hạn/thu hồi sẵn — vẫn xoá phiên cục bộ
    }
    disconnectSocket();
    clearLocalSession();
    queryClient.clear();
    set({ user: null });
    authChannel?.postMessage({ type: "logout" } satisfies AuthBroadcast);
  },

  setUser(user) {
    set({ user });
  },
}));
