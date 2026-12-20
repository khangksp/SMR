import { useEffect, useState } from "react";
import dayjs from "dayjs";

/** Đồng hồ cập nhật định kỳ — cho các chỗ hiện "còn x phút" và khoá nút đúng lúc hết hạn. */
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => dayjs());
  useEffect(() => {
    const id = window.setInterval(() => setNow(dayjs()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}
