import { request } from "@/api/client";
import type { GoogleLoginPayload, LoginResult, User } from "@/types";

export const authService = {
  loginWithGoogle(payload: GoogleLoginPayload) {
    return request<LoginResult>({ method: "POST", url: "/auth/google", data: payload });
  },

  me() {
    return request<User>({ method: "GET", url: "/auth/me" });
  },

  /** Thu hồi phiên trên server (cả cookie gia hạn) và xoá cookie phiên. */
  logout() {
    return request<null>({ method: "POST", url: "/auth/logout" });
  },

  updateMe(payload: { don_vi_id: number | null }) {
    return request<User>({ method: "PATCH", url: "/auth/me", data: payload });
  },
};
