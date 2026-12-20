import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { rf } from '@/utils/responsive';

const SKIP_SEC = 10;
const HOLD_DELAY_MS = 380; // giữ nút lâu hơn ngưỡng này thì bắt đầu tua liên tục
const HOLD_REPEAT_MS = 180; // mỗi nhịp khi giữ = +/-10s nữa
const SEEK_DEBOUNCE_MS = 90; // gom nhiều lần bấm liên tiếp thành 1 lệnh seek

interface Props {
  uri: string;
  title: string;
  meta?: string;
  /** Thời lượng do BE lưu — dùng làm mốc khi player chưa đọc được duration. */
  durationHint?: number | null;
  onClose: () => void;
  triggerHaptic: (t: 'light' | 'medium' | 'success' | 'error') => void;
}

function fmt(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const mm = h > 0 ? String(m % 60).padStart(2, '0') : String(m);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Trình phát 1 bản ghi âm đã tải về cache: thanh kéo + tua lùi/tới 10s + play/pause.
 *
 * Tua mượt: vị trí hiển thị đổi NGAY khi bấm (không chờ native seek), nhiều lần bấm liên tiếp được gom
 * lại thành 1 lệnh seekTo (debounce), giữ nút thì tự lặp +/-10s; sau khi seek xong vẫn bỏ qua vài
 * status cũ để thanh không "giật" ngược về chỗ cũ.
 */
export function RecordingPlayerCard({ uri, title, meta, durationHint, onClose, triggerHaptic }: Props) {
  const player = useMemo(() => createAudioPlayer({ uri }, { updateInterval: 250 }), [uri]);
  const [playing, setPlaying] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [duration, setDuration] = useState(durationHint || 0);
  const [position, setPosition] = useState(0); // giây — vị trí đang hiển thị
  const [trackWidth, setTrackWidth] = useState(0);

  // Vị trí "mục tiêu" khi người dùng đang tua/kéo; null = đang theo player.
  const targetRef = useRef<number | null>(null);
  const durationRef = useRef(duration);
  const positionRef = useRef(0);
  const ignoreStatusUntilRef = useRef(0);
  const seekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const trackRef = useRef<View>(null);
  const trackPageXRef = useRef(0);

  durationRef.current = duration;
  positionRef.current = position;

  useEffect(() => {
    let alive = true;
    setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
    const sub = player.addListener('playbackStatusUpdate', (st) => {
      if (!alive) return;
      if (st.isLoaded) setLoaded(true);
      if (st.duration > 0 && Math.abs(st.duration - durationRef.current) > 0.5) setDuration(st.duration);
      setPlaying(st.playing);
      if (st.didJustFinish) {
        setPlaying(false);
        setPosition(0);
        player.pause();
        player.seekTo(0).catch(() => {});
        return;
      }
      // Đang tua/kéo hoặc vừa seek xong → bỏ qua status cũ để thanh không nhảy ngược
      if (targetRef.current !== null || Date.now() < ignoreStatusUntilRef.current) return;
      setPosition(st.currentTime);
    });
    player.play();
    return () => {
      alive = false;
      sub.remove();
      try {
        player.pause();
        player.remove();
      } catch {}
    };
  }, [player]);

  useEffect(
    () => () => {
      if (seekTimerRef.current) clearTimeout(seekTimerRef.current);
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
      if (holdIntervalRef.current) clearInterval(holdIntervalRef.current);
    },
    [],
  );

  const clamp = useCallback((v: number) => {
    const d = durationRef.current || 0;
    return Math.min(Math.max(0, v), d > 0 ? Math.max(0, d - 0.25) : v);
  }, []);

  /** Thực hiện seek tới targetRef rồi thả cho player điều khiển lại thanh. */
  const commitSeek = useCallback(() => {
    const target = targetRef.current;
    if (target === null) return;
    ignoreStatusUntilRef.current = Date.now() + 600;
    player
      .seekTo(target)
      .catch(() => {})
      .finally(() => {
        // Nếu trong lúc seek người dùng lại bấm tiếp thì targetRef đã đổi → lần commit sau lo
        if (targetRef.current === target) targetRef.current = null;
      });
  }, [player]);

  const scheduleSeek = useCallback(() => {
    if (seekTimerRef.current) clearTimeout(seekTimerRef.current);
    seekTimerRef.current = setTimeout(commitSeek, SEEK_DEBOUNCE_MS);
  }, [commitSeek]);

  const skip = useCallback(
    (delta: number) => {
      const base = targetRef.current ?? positionRef.current;
      const next = clamp(base + delta);
      targetRef.current = next;
      setPosition(next);
      triggerHaptic('light');
      scheduleSeek();
    },
    [clamp, scheduleSeek, triggerHaptic],
  );

  const startHold = (delta: number) => {
    skip(delta);
    holdTimerRef.current = setTimeout(() => {
      holdIntervalRef.current = setInterval(() => skip(delta), HOLD_REPEAT_MS);
    }, HOLD_DELAY_MS);
  };
  const endHold = () => {
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    if (holdIntervalRef.current) clearInterval(holdIntervalRef.current);
    holdTimerRef.current = null;
    holdIntervalRef.current = null;
  };

  const togglePlay = () => {
    triggerHaptic('light');
    if (playing) player.pause();
    else player.play();
  };

  // ---- thanh kéo (tự vẽ, không cần native slider)
  const positionFromPageX = useCallback(
    (pageX: number) => {
      if (trackWidth <= 0) return positionRef.current;
      const ratio = Math.min(1, Math.max(0, (pageX - trackPageXRef.current) / trackWidth));
      return clamp(ratio * (durationRef.current || 0));
    },
    [trackWidth, clamp],
  );
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          if (seekTimerRef.current) clearTimeout(seekTimerRef.current);
          const pageX = evt.nativeEvent.pageX;
          // đo lại vị trí thanh mỗi lần chạm (list có thể đã cuộn)
          trackRef.current?.measureInWindow((x) => {
            trackPageXRef.current = x;
            const p = positionFromPageX(pageX);
            targetRef.current = p;
            setPosition(p);
          });
        },
        onPanResponderMove: (evt) => {
          const p = positionFromPageX(evt.nativeEvent.pageX);
          targetRef.current = p;
          setPosition(p);
        },
        onPanResponderRelease: () => {
          triggerHaptic('light');
          commitSeek();
        },
        onPanResponderTerminate: () => commitSeek(),
      }),
    [positionFromPageX, commitSeek, triggerHaptic],
  );

  const ratio = duration > 0 ? Math.min(1, position / duration) : 0;

  return (
    <View style={s.card}>
      <View style={s.head}>
        <View style={s.iconBox}>
          <Ionicons name="musical-notes" size={16} color="#AD171C" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.title} numberOfLines={1}>
            {title}
          </Text>
          {meta ? <Text style={s.meta}>{meta}</Text> : null}
        </View>
        <Pressable onPress={onClose} hitSlop={10} style={s.closeBtn}>
          <Ionicons name="close" size={18} color="#64748B" />
        </Pressable>
      </View>

      <View
        ref={trackRef}
        style={s.trackHit}
        onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
        {...pan.panHandlers}
      >
        <View style={s.track}>
          <View style={[s.trackFill, { width: `${ratio * 100}%` }]} />
        </View>
        <View style={[s.thumb, { left: Math.max(0, ratio * trackWidth - 8) }]} />
      </View>
      <View style={s.timeRow}>
        <Text style={s.time}>{fmt(position)}</Text>
        <Text style={s.time}>{duration > 0 ? fmt(duration) : '--:--'}</Text>
      </View>

      <View style={s.controls}>
        <Pressable
          onPressIn={() => startHold(-SKIP_SEC)}
          onPressOut={endHold}
          style={({ pressed }) => [s.skipBtn, pressed && s.skipBtnPressed]}
          hitSlop={6}
        >
          <Ionicons name="play-back" size={18} color="#0F172A" />
          <Text style={s.skipLabel}>10</Text>
        </Pressable>
        <Pressable onPress={togglePlay} style={({ pressed }) => [s.playBtn, pressed && { opacity: 0.85 }]}>
          {!loaded ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Ionicons
              name={playing ? 'pause' : 'play'}
              size={26}
              color="#FFFFFF"
              style={playing ? undefined : { marginLeft: 3 }}
            />
          )}
        </Pressable>
        <Pressable
          onPressIn={() => startHold(SKIP_SEC)}
          onPressOut={endHold}
          style={({ pressed }) => [s.skipBtn, pressed && s.skipBtnPressed]}
          hitSlop={6}
        >
          <Text style={s.skipLabel}>10</Text>
          <Ionicons name="play-forward" size={18} color="#0F172A" />
        </Pressable>
      </View>
      <Text style={s.hint}>Bấm 1 lần = 10 giây · Giữ để tua nhanh · Kéo thanh để chọn vị trí</Text>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#F5C6C8',
    padding: 14,
    marginBottom: 10,
    shadowColor: '#AD171C',
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FDECEC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: rf(14), fontWeight: '700', color: '#0F172A' },
  meta: { fontSize: rf(12), color: '#64748B', marginTop: 1 },
  closeBtn: { padding: 4 },
  trackHit: { height: 28, justifyContent: 'center' },
  track: { height: 5, borderRadius: 3, backgroundColor: '#E2E8F0', overflow: 'hidden' },
  trackFill: { height: '100%', backgroundColor: '#AD171C', borderRadius: 3 },
  thumb: {
    position: 'absolute',
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 3,
    borderColor: '#AD171C',
  },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
  time: { fontSize: rf(12), color: '#64748B', fontVariant: ['tabular-nums'] },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 22, marginTop: 8 },
  skipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: '#F1F5F9',
  },
  skipBtnPressed: { backgroundColor: '#E2E8F0', transform: [{ scale: 0.95 }] },
  skipLabel: { fontSize: rf(11), fontWeight: '800', color: '#0F172A' },
  playBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#AD171C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: { fontSize: rf(11), color: '#94A3B8', textAlign: 'center', marginTop: 10 },
});
