import { useCallback, useRef, useState } from "react";

/** Đo bề rộng một khung (không phải cửa sổ) — bảng / danh sách đổi bố cục theo chỗ thật có, kể cả khi menu bên
 * trái mở hay thu gọn. Gắn `ref` trả về vào phần tử cần đo; 0 = chưa đo. */
export function useElementWidth<T extends HTMLElement>() {
  const [width, setWidth] = useState(0);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: T | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el) return;
    setWidth(el.clientWidth);
    observer.current = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    observer.current.observe(el);
  }, []);
  return [ref, width] as const;
}
