import { QueryClient } from "@tanstack/react-query";

/** Một QueryClient dùng chung toàn app — để authStore xoá sạch cache khi đổi/đăng xuất tài khoản. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false },
  },
});
