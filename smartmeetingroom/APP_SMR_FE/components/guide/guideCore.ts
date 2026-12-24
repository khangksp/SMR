import { useCallback, useRef, useSyncExternalStore } from 'react';
import { Platform, StatusBar, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollView, type View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';

import { getAuthToken } from '@/utils/apiClient';

import { APP_GUIDES, type GuideDef } from './guides';

/**
 * HƯỚNG DẪN TỪNG BƯỚC trên app (giống nút "?" trên web): lần đầu mở một màn thì tự hiện, sau đó chỉ hiện khi
 * bấm dấu hỏi ở đầu màn. Màn hình đánh dấu chỗ cần chỉ bằng `ref={guideTarget('id')}` (kèm collapsable={false}
 * để Android không gộp mất View), lớp phủ GuideOverlay đo vị trí rồi khoanh sáng chỗ đó.
 */

// ---------- chỗ cần khoanh sáng ----------
export const targets = new Map<string, View>();
const refCache = new Map<string, (v: View | null) => void>();

/** Gắn vào `ref` của View cần chỉ. Trả về cùng một hàm cho cùng một id để React không gắn lại liên tục. */
export function guideTarget(id: string) {
  let fn = refCache.get(id);
  if (!fn) {
    fn = (v: View | null) => {
      if (v) targets.set(id, v);
      else targets.delete(id);
    };
    refCache.set(id, fn);
  }
  return fn;
}

export type Rect = { x: number; y: number; w: number; h: number };

/** Vị trí trên màn hình (null nếu View chưa vẽ hoặc rộng/cao bằng 0). */
export function measureView(v: View): Promise<Rect | null> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), 800);
    try {
      v.measureInWindow((x, y, w, h) => {
        clearTimeout(t);
        // Android tràn viền: y trả về đã trừ thanh trạng thái, còn lớp phủ vẽ từ mép trên màn hình.
        const top = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) : 0;
        resolve(w > 0 && h > 0 ? { x, y: y + top, w, h } : null);
      });
    } catch {
      clearTimeout(t);
      resolve(null);
    }
  });
}

// ---------- ScrollView có thể cuộn tới chỗ cần chỉ ----------
export const scrollers = new Map<string, { view: ScrollView | null; y: number }>();

/** Trải vào ScrollView: `<ScrollView {...guideScroll} ...>` để bước hướng dẫn cuộn tới chỗ nằm dưới màn hình. */
export function useGuideScroll(id: string) {
  const entry = useRef({ view: null as ScrollView | null, y: 0 }).current;
  const ref = useCallback(
    (v: ScrollView | null) => {
      entry.view = v;
      if (v) scrollers.set(id, entry);
      else if (scrollers.get(id) === entry) scrollers.delete(id);
    },
    [id, entry],
  );
  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      entry.y = e.nativeEvent.contentOffset.y;
    },
    [entry],
  );
  return { ref, onScroll, scrollEventThrottle: 32 };
}

// ---------- đã xem (lưu trên máy, theo từng tài khoản) ----------
let seenCache: { uid: string; ids: Set<string> } | null = null;

async function currentUid(): Promise<string> {
  try {
    const token = await getAuthToken();
    const part = token?.split('.')[1];
    if (!part) return 'x';
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(globalThis.atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)));
    return String(json.sub ?? 'x').replace(/[^\w.-]/g, '') || 'x';
  } catch {
    return 'x';
  }
}

async function loadSeen(): Promise<{ uid: string; ids: Set<string> }> {
  const uid = await currentUid();
  if (seenCache?.uid === uid) return seenCache;
  let ids = new Set<string>();
  try {
    const raw = await SecureStore.getItemAsync(`smr_guide_seen_v1_${uid}`);
    if (raw) ids = new Set(JSON.parse(raw));
  } catch {
    /* không đọc được thì coi như chưa xem */
  }
  seenCache = { uid, ids };
  return seenCache;
}

async function markSeen(id: string) {
  const s = await loadSeen();
  if (s.ids.has(id)) return;
  s.ids.add(id);
  SecureStore.setItemAsync(`smr_guide_seen_v1_${s.uid}`, JSON.stringify([...s.ids])).catch(() => {});
}

// ---------- hướng dẫn đang mở ----------
export type ActiveGuide = { guide: GuideDef; index: number } | null;
let active: ActiveGuide = null;
let starting = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function useActiveGuide(): ActiveGuide {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => active,
  );
}

/** Mở hướng dẫn `id`. `force` = người dùng bấm "?" (mở dù đã xem). Bước nào màn hình chưa có chỗ để chỉ thì bỏ. */
export async function startGuide(id: string, force = false) {
  if (active || starting) return;
  const def = APP_GUIDES[id];
  if (!def) return;
  starting = true;
  try {
    if (!force && (await loadSeen()).ids.has(id)) return;
    // Bỏ bước mà chỗ cần chỉ không có hoặc đang ẩn (nút không hiện với vai của người này…)
    const shown = await Promise.all(
      def.steps.map(async (s) => {
        if (!s.target) return true;
        const v = targets.get(s.target);
        return !!v && !!(await measureView(v));
      }),
    );
    const steps = def.steps.filter((_, i) => shown[i]);
    if (!steps.some((s) => s.target)) return; // màn chưa vẽ xong
    if (active) return;
    active = { guide: { ...def, steps }, index: 0 };
    emit();
  } finally {
    starting = false;
  }
}

export function goToStep(index: number) {
  if (!active) return;
  active = { ...active, index: Math.max(0, Math.min(index, active.guide.steps.length - 1)) };
  emit();
}

export function closeGuide() {
  if (!active) return;
  markSeen(active.guide.id);
  active = null;
  emit();
}

/** Gọi trong màn hình: lần đầu màn được mở (và đã sẵn dữ liệu) thì tự hiện hướng dẫn. */
export function useScreenGuide(id: string, ready = true) {
  useFocusEffect(
    useCallback(() => {
      if (!ready) return;
      const t = setTimeout(() => startGuide(id), 900);
      return () => clearTimeout(t);
    }, [id, ready]),
  );
}
