import { LeftOutlined, RightOutlined } from "@ant-design/icons";
import { Button, Tour, type TourProps } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";

import { useAuth } from "@/hooks/useAuth";

import { findGuide, type Guide, type GuideStep } from "./guides";

/**
 * HƯỚNG DẪN TỪNG BƯỚC: lần đầu mở một trang thì tự hiện, những lần sau chỉ hiện khi bấm nút "?" trên thanh đầu
 * trang. Mỗi bước làm tối cả trang, khoanh sáng một chỗ và giải thích ngắn; có nút Trước / Tiếp theo và Bỏ qua.
 * Đã xem trang nào thì nhớ trên máy (theo từng tài khoản).
 */

// ---------- nút "?" mở lại hướng dẫn (AppHeader gọi openGuide) ----------
let openRequests = 0;
const listeners = new Set<() => void>();
export function openGuide() {
  openRequests += 1;
  listeners.forEach((l) => l());
}
function useOpenRequests() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => openRequests,
  );
}

/** Trang đang mở có hướng dẫn không (để làm mờ nút "?" khi không có). */
export function useHasGuide() {
  const { pathname, search } = useLocation();
  return !!findGuide(pathname, search);
}

// ---------- nhớ đã xem ----------
const seenKey = (uid: number | string) => `smr_guide_seen_v1:${uid}`;
function readSeen(uid: number | string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(seenKey(uid)) || "[]"));
  } catch {
    return new Set();
  }
}
function markSeen(uid: number | string, id: string) {
  try {
    const s = readSeen(uid);
    s.add(id);
    localStorage.setItem(seenKey(uid), JSON.stringify([...s]));
  } catch {
    /* chế độ riêng tư: lần sau lại hiện, không sao */
  }
}

// ---------- tìm chỗ khoanh sáng ----------
function isShown(el: Element) {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== "hidden" && cs.display !== "none";
}
function resolve(step: GuideStep): HTMLElement | null {
  let list: Element[];
  try {
    list = Array.from(document.querySelectorAll(step.sel));
  } catch {
    return null; // bộ chọn trình duyệt cũ không hiểu (vd :has) → bỏ bước
  }
  const want = step.text?.toLowerCase();
  const hit = list.find((el) => isShown(el) && (!want || (el.textContent ?? "").toLowerCase().includes(want)));
  return (hit as HTMLElement) ?? null;
}

/** Đợi trang tải xong (bước đầu tiên đã có chỗ để khoanh), tối đa `ms`. */
function waitForTargets(guide: Guide, ms: number, cancelled: () => boolean): Promise<GuideStep[]> {
  return new Promise((done) => {
    const t0 = performance.now();
    const tick = () => {
      if (cancelled()) return done([]);
      const ready = guide.steps.filter((s) => resolve(s));
      // đủ hết, hoặc đã có ít nhất một nửa mà chờ quá 1,5 s, hoặc hết giờ
      const elapsed = performance.now() - t0;
      if (ready.length === guide.steps.length || (ready.length && ready.length * 2 >= guide.steps.length && elapsed > 1500) || elapsed > ms) {
        return done(ready);
      }
      setTimeout(tick, 250);
    };
    setTimeout(tick, 400);
  });
}

export function GuideTour() {
  const { pathname, search } = useLocation();
  const { user } = useAuth();
  const guide = useMemo(() => findGuide(pathname, search), [pathname, search]);
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(0);
  const [steps, setSteps] = useState<GuideStep[]>([]);
  const requests = useOpenRequests();
  const lastRequest = useRef(requests);
  const uid = user?.id;

  const start = useCallback(
    async (g: Guide, manual: boolean, cancelled: () => boolean) => {
      const ready = await waitForTargets(g, manual ? 3000 : 6000, cancelled);
      if (cancelled() || !ready.length) return;
      setSteps(ready);
      setCurrent(0);
      setOpen(true);
    },
    [],
  );

  // Lần đầu vào trang có hướng dẫn → tự mở
  useEffect(() => {
    setOpen(false);
    if (!guide || uid == null || readSeen(uid).has(guide.id)) return;
    let stop = false;
    void start(guide, false, () => stop);
    return () => {
      stop = true;
    };
  }, [guide, uid, start]);

  // Bấm nút "?"
  useEffect(() => {
    if (requests === lastRequest.current) return;
    lastRequest.current = requests;
    if (!guide) return;
    let stop = false;
    void start(guide, true, () => stop);
    return () => {
      stop = true;
    };
  }, [requests, guide, start]);

  const close = useCallback(() => {
    setOpen(false);
    if (guide && uid != null) markSeen(uid, guide.id);
  }, [guide, uid]);

  // Đổi trang giữa chừng → đóng (bước cũ không còn chỗ để khoanh)
  useEffect(() => () => setOpen(false), [pathname]);

  const tourSteps: TourProps["steps"] = steps.map((s) => ({
    target: () => resolve(s) as HTMLElement,
    title: s.title,
    description: s.body,
    placement: s.placement,
  }));
  const last = steps.length - 1;

  return (
    <Tour
      open={open && steps.length > 0}
      current={current}
      onChange={setCurrent}
      onClose={close}
      onFinish={close}
      steps={tourSteps}
      rootClassName="smr-guide"
      mask={{ color: "rgba(15, 23, 42, 0.62)" }}
      gap={{ offset: 6, radius: 12 }}
      scrollIntoViewOptions={{ block: "center", behavior: "smooth" }}
      zIndex={1500}
      closeIcon={false}
      indicatorsRender={() => null}
      actionsRender={(_, { current: cur, total }) => (
        <div className="smr-guide-actions">
          <span className="smr-guide-count">
            {cur + 1} / {total}
          </span>
          <Button type="link" size="small" className="smr-guide-skip" onClick={close}>
            Bỏ qua
          </Button>
          {cur > 0 && (
            <Button icon={<LeftOutlined />} onClick={() => setCurrent(cur - 1)}>
              Trước
            </Button>
          )}
          {cur < last ? (
            <Button type="primary" onClick={() => setCurrent(cur + 1)}>
              Tiếp theo <RightOutlined />
            </Button>
          ) : (
            <Button type="primary" onClick={close}>
              Đã hiểu
            </Button>
          )}
        </div>
      )}
    />
  );
}
