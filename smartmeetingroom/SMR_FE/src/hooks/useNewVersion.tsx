import { useCallback, useEffect, useRef } from "react";
import { App, Button } from "antd";
import { useLocation } from "react-router-dom";

import { useSocketEvent } from "@/hooks/useSocketEvent";

const ENTRY = /\/assets\/index-[\w-]+\.js/;
const CHECK_EVERY_MS = 2 * 60_000;
const RELOADED_FOR = "smr.reloadedForVersion";

/** Tên file chính (có mã băm) mà thẻ này đang chạy; chạy bằng Vite dev thì không có → bỏ qua. */
const running = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')?.src.match(ENTRY)?.[0];

async function deployedVersion(): Promise<string | null> {
  try {
    const res = await fetch("/", { cache: "no-store" });
    return res.ok ? ((await res.text()).match(ENTRY)?.[0] ?? null) : null;
  } catch {
    return null; // mất mạng / máy chủ đang khởi động lại: lần sau hỏi tiếp
  }
}

/**
 * Thẻ trình duyệt mở từ trước vẫn chạy bản web CŨ tới khi được tải lại: đăng xuất rồi đăng nhập tài khoản khác, hay
 * bấm qua lại giữa các trang đều không nạp bản mới (14/12: thẻ cũ vẫn hiện nút mic cho mọi người dù bản mới đã khoá).
 *
 * - Chuyển trang (kể cả vừa đăng nhập): có bản mới thì tải lại luôn, lúc này chưa ai nhập dở gì.
 * - Đang ở yên một trang (vd trong phòng họp): chỉ hiện thông báo kèm nút, không tự tải lại để khỏi cắt ngang người
 *   đang nói hay mất chữ đang gõ.
 */
export function useNewVersion() {
  const { notification } = App.useApp();
  const { pathname } = useLocation();
  const noticed = useRef<string | null>(null);

  const check = useCallback(
    async (reloadNow: boolean) => {
      if (!running) return;
      const latest = await deployedVersion();
      if (!latest || latest === running) return;
      // Mỗi bản mới chỉ tự tải lại một lần, phòng khi bộ đệm ở giữa vẫn trả bản cũ → khỏi lặp vô tận
      if (reloadNow && sessionStorage.getItem(RELOADED_FOR) !== latest) {
        sessionStorage.setItem(RELOADED_FOR, latest);
        window.location.reload();
        return;
      }
      if (noticed.current === latest) return;
      noticed.current = latest;
      notification.warning({
        key: "new-version",
        title: "Trang web vừa có bản mới",
        description: "Bạn đang xem bản cũ. Tải lại trang để các nút và quyền trong phòng họp hiện đúng.",
        duration: 0,
        placement: "top",
        actions: (
          <Button type="primary" size="small" onClick={() => window.location.reload()}>
            Tải lại trang
          </Button>
        ),
      });
    },
    [notification],
  );

  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false; // vừa mở trang: đang là bản mới nhất
    else void check(true);
  }, [pathname, check]);

  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && void check(false);
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(() => void check(false), CHECK_EVERY_MS);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [check]);

  // Nối lại được với máy chủ thường là lúc vừa cập nhật xong
  useSocketEvent("connect", () => void check(false));
}
