import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  Animated,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';

import { rf } from '@/utils/responsive';

import { WHEEL_ITEM_H, WheelPicker } from './WheelPicker';

/** `start: null` = họp ngay (lấy giờ lúc bấm Tạo, không đóng băng lúc chọn). */
export type MeetingTime = { start: Date | null; durationMin: number };

export const DEFAULT_MEETING_TIME: MeetingTime = { start: null, durationMin: 120 };

/** Thời điểm bắt đầu / kết thúc thật từ lựa chọn trên form. */
export function resolveMeetingTime(t: MeetingTime): { start: Date; end: Date } {
  const start = t.start ? new Date(t.start) : new Date();
  return { start, end: new Date(start.getTime() + t.durationMin * 60_000) };
}

const BRAND = '#AD171C';
const WEEKDAY_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const WEEK_HEAD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
// Luôn đủ 6 hàng: lịch đổi số hàng theo tháng thì bảng đổi chiều cao, nút chuyển tháng bị dịch
// và lần bấm kế tiếp trúng vùng tối làm đóng bảng.
const CALENDAR_ROWS = 6;
// Dùng spring, không dùng timing: timing với native driver tính sẵn khung theo 60 Hz, trên màn 90 Hz cứ 3 khung
// lại lặp 1 khung nên chuyển động khựng đều. Spring tính theo từng khung thật của màn hình.
const PAGE_SPRING = { stiffness: 240, damping: 31, mass: 1, overshootClamping: true };
// Chờ bảng trượt lên xong mới dựng bánh xe (gần 100 dòng), kẻo bảng khựng lúc mở.
const WHEELS_MOUNT_DELAY_MS = 350;
const SHEET_PADDING_X = 20;
const HOURS = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));
const DURATIONS = [15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480];
const MAX_AHEAD_DAYS = 365; // BE MAX_BOOK_AHEAD_DAYS

const pad = (n: number) => String(n).padStart(2, '0');
const hm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const sameDay = (a: Date, b: Date) => dayStart(a).getTime() === dayStart(b).getTime();

function durationLabel(min: number) {
  if (min < 60) return `${min} phút`;
  const h = Math.floor(min / 60);
  return min % 60 ? `${h} giờ ${min % 60}′` : `${h} giờ`;
}
const DURATION_LABELS = DURATIONS.map(durationLabel);

function dayLabel(d: Date) {
  const today = dayStart(new Date());
  const diff = Math.round((dayStart(d).getTime() - today.getTime()) / 86_400_000);
  const name = diff === 0 ? 'Hôm nay' : diff === 1 ? 'Ngày mai' : WEEKDAY_SHORT[d.getDay()];
  return `${name}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}

/** Phút kế tiếp tính từ bây giờ (giây làm tròn về 0). */
function nextMinute() {
  const d = new Date();
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() + 1);
  return d;
}

/**
 * Ô "Thời gian" trên form tạo họp: một dòng tóm tắt, bấm vào mở bảng chọn trượt từ dưới lên —
 * một khung duy nhất, chạm ngày trên lịch thì khung trượt sang bánh xe giờ, phút, thời lượng.
 */
export function MeetingTimeFields({ value, onChange }: { value: MeetingTime; onChange: (v: MeetingTime) => void }) {
  const [open, setOpen] = useState(false);
  const { start, end } = resolveMeetingTime(value);
  const summary = value.start
    ? `${dayLabel(start)} · ${hm(start)} – ${hm(end)}`
    : `Họp ngay · ${durationLabel(value.durationMin)}`;

  return (
    <>
      <TouchableOpacity style={s.field} onPress={() => setOpen(true)} activeOpacity={0.75}>
        <View style={s.fieldIcon}>
          <Ionicons name="calendar-outline" size={18} color={BRAND} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.fieldMain}>{summary}</Text>
          {!value.start && <Text style={s.fieldSub}>Bắt đầu lúc bấm Tạo · chạm để hẹn giờ khác</Text>}
        </View>
        <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
      </TouchableOpacity>
      {open && (
        <TimeSheet
          value={value}
          onClose={() => setOpen(false)}
          onDone={(v) => {
            onChange(v);
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

/**
 * Giờ hiện tại, tự cập nhật đúng lúc sang phút mới — để bảng chọn đang mở làm xám ngay phút vừa trôi qua
 * (người dùng chỉnh lâu thì 14:21 thành giờ đã qua mà không cần chạm gì). Hẹn đúng mốc phút thay vì đếm mỗi
 * giây: mỗi lần cập nhật vẽ lại ~100 dòng bánh xe.
 */
function useMinuteClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const t = new Date();
      const msToNextMinute = 60_000 - (t.getSeconds() * 1000 + t.getMilliseconds()) + 50;
      timer = setTimeout(() => {
        setNow(new Date());
        schedule();
      }, msToNextMinute);
    };
    schedule();
    return () => clearTimeout(timer);
  }, []);
  return now;
}

function TimeSheet({
  value,
  onClose,
  onDone,
}: {
  value: MeetingTime;
  onClose: () => void;
  onDone: (v: MeetingTime) => void;
}) {
  // Giờ đã chọn trước đó mà giờ đã qua (mở lại bảng sau một lúc) thì nhảy về phút kế tiếp, khỏi bị khoá "Xong".
  const [initial] = useState(() =>
    value.start && value.start.getTime() > Date.now() ? new Date(value.start) : nextMinute(),
  );
  const [day, setDay] = useState(dayStart(initial));
  const [hour, setHour] = useState(initial.getHours());
  const [minute, setMinute] = useState(initial.getMinutes());
  const [duration, setDuration] = useState(value.durationMin);
  const now = useMinuteClock();
  const [view, setView] = useState<'date' | 'time'>(value.start ? 'time' : 'date');
  const [wheelsReady, setWheelsReady] = useState(view === 'time');

  useEffect(() => {
    if (wheelsReady) return;
    const timer = setTimeout(() => setWheelsReady(true), WHEELS_MOUNT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [wheelsReady]);

  // Hai trang nằm cạnh nhau và luôn được giữ sẵn, khung cao bằng trang cao hơn nên không bao giờ đổi chiều cao.
  // Chỉ trượt bằng native driver: không đo lại layout, không dựng view mới giữa chừng, nên không giật.
  const pageWidth = useWindowDimensions().width - SHEET_PADDING_X * 2;
  const progress = useRef(new Animated.Value(view === 'time' ? 1 : 0)).current;
  const goTo = (next: 'date' | 'time') => {
    if (next === view) return;
    setView(next);
    Animated.spring(progress, { toValue: next === 'time' ? 1 : 0, ...PAGE_SPRING, useNativeDriver: true }).start();
  };
  const [month, setMonth] = useState(new Date(initial.getFullYear(), initial.getMonth(), 1));

  const today = dayStart(now);
  const lastDay = new Date(today.getTime() + MAX_AHEAD_DAYS * 86_400_000);
  const chosen = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute);
  const chosenEnd = new Date(chosen.getTime() + duration * 60_000);
  // Đã qua = trước phút hiện tại (đang 14:23:40 thì 14:23 vẫn chọn được, 14:22 thì không)
  const isPast = chosen.getTime() < new Date(now).setSeconds(0, 0);
  const isToday = sameDay(day, today);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  // Giữ nguyên tham chiếu để bánh xe không vẽ lại khi chỉ đổi ngày hoặc đổi thời lượng.
  const isHourOff = useCallback((i: number) => isToday && i * 60 + 59 < nowMin, [isToday, nowMin]);
  const isMinuteOff = useCallback((i: number) => isToday && hour * 60 + i < nowMin, [isToday, hour, nowMin]);
  const onDurationChange = useCallback((i: number) => setDuration(DURATIONS[i]), []);

  const cells = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1);
    const lead = (first.getDay() + 6) % 7; // tuần bắt đầu thứ Hai
    const daysIn = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    return [
      ...Array.from({ length: lead }, () => null),
      ...Array.from({ length: daysIn }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1)),
    ];
  }, [month]);

  const canPrev = month > new Date(today.getFullYear(), today.getMonth(), 1);
  const canNext = new Date(month.getFullYear(), month.getMonth() + 1, 1) <= lastDay;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={s.backdrop} onPress={onClose} />
      <View style={s.sheet}>
        <View style={s.handle} />

        <View style={s.summary}>
          <View style={{ flex: 1 }}>
            <Text style={s.summaryLabel}>Thời gian họp</Text>
            <Text style={s.summaryValue} numberOfLines={1}>
              {dayLabel(day)} · {hm(chosen)} – {hm(chosenEnd)}
              {sameDay(chosen, chosenEnd) ? '' : ' hôm sau'}
            </Text>
          </View>
          {/* Luôn giữ chỗ, chỉ mờ đi: dòng chữ bên cạnh không bị đẩy qua lại khi đổi trang. */}
          <Animated.View style={{ opacity: progress }} pointerEvents={view === 'time' ? 'auto' : 'none'}>
            <TouchableOpacity style={s.changeDay} onPress={() => goTo('date')} hitSlop={8}>
              <Ionicons name="calendar-outline" size={14} color={BRAND} />
              <Text style={s.changeDayText}>Đổi ngày</Text>
            </TouchableOpacity>
          </Animated.View>
        </View>

        <View style={{ width: pageWidth, overflow: 'hidden' }}>
          <Animated.View
            style={{
              flexDirection: 'row',
              width: pageWidth * 2,
              transform: [
                { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [0, -pageWidth] }) },
              ],
            }}
          >
            <View style={{ width: pageWidth }} pointerEvents={view === 'date' ? 'auto' : 'none'}>
            <View style={s.monthRow}>
              <TouchableOpacity
                disabled={!canPrev}
                onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
                style={s.monthBtn}
                hitSlop={10}
              >
                <Ionicons name="chevron-back" size={20} color={canPrev ? '#0F172A' : '#CBD5E1'} />
              </TouchableOpacity>
              <Text style={s.monthTitle}>
                Tháng {month.getMonth() + 1}, {month.getFullYear()}
              </Text>
              <TouchableOpacity
                disabled={!canNext}
                onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
                style={s.monthBtn}
                hitSlop={10}
              >
                <Ionicons name="chevron-forward" size={20} color={canNext ? '#0F172A' : '#CBD5E1'} />
              </TouchableOpacity>
            </View>
            {/* Từng hàng 7 ô flex:1 — chia % (100/7) thì Android làm tròn dư, ô cuối rớt xuống hàng sau. */}
            <View style={s.row7}>
              {WEEK_HEAD.map((w) => (
                <Text key={w} style={[s.weekHead, w === 'CN' && { color: BRAND }]}>
                  {w}
                </Text>
              ))}
            </View>
            {Array.from({ length: CALENDAR_ROWS }, (_, r) => (
              <View key={r} style={s.row7}>
                {Array.from({ length: 7 }, (_, c) => {
                  const d = cells[r * 7 + c];
                  if (!d) return <View key={c} style={s.cell} />;
                  const off = d < today || d > lastDay;
                  const on = sameDay(d, day);
                  const isTd = sameDay(d, today);
                  return (
                    <TouchableOpacity
                      key={c}
                      style={s.cell}
                      disabled={off}
                      onPress={() => {
                        setDay(d);
                        goTo('time'); // chọn ngày xong chuyển ngay sang chọn giờ
                      }}
                    >
                      {/* collapsable={false}: ô không màu nền bị Fabric gộp mất; khi được chọn lại, view tạo mới chỉ nhận
                          phần thay đổi (màu nền), thiếu borderRadius nên hiện thành ô vuông. */}
                      <View collapsable={false} style={[s.dayDot, isTd && !on && s.dayToday, on && s.dayOn]}>
                        <Text style={[s.dayText, off && s.dayOff, on && s.dayTextOn]}>{d.getDate()}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ))}
            <TouchableOpacity
              style={s.nowBtn}
              onPress={() => onDone({ start: null, durationMin: duration })}
            >
              <Ionicons name="flash-outline" size={16} color={BRAND} />
              <Text style={s.nowText}>Họp ngay bây giờ</Text>
            </TouchableOpacity>
            </View>

            <View style={[s.timePage, { width: pageWidth }]} pointerEvents={view === 'time' ? 'auto' : 'none'}>
            <View style={s.wheelHeads}>
              <Text style={[s.wheelHead, { width: 150 }]}>Bắt đầu</Text>
              <Text style={[s.wheelHead, { width: 130 }]}>Thời lượng</Text>
            </View>
            <View style={s.wheels}>
              <View style={s.band} pointerEvents="none" />
              {wheelsReady && (
                <>
                  <WheelPicker width={64} items={HOURS} initialIndex={initial.getHours()} onChange={setHour} isDisabled={isHourOff} />
                  <Text style={s.colon}>:</Text>
                  <WheelPicker width={64} items={MINUTES} initialIndex={initial.getMinutes()} onChange={setMinute} isDisabled={isMinuteOff} />
                  <View style={{ width: 18 }} />
                  <WheelPicker
                    width={130}
                    items={DURATION_LABELS}
                    initialIndex={Math.max(0, DURATIONS.indexOf(value.durationMin))}
                    onChange={onDurationChange}
                  />
                </>
              )}
            </View>
            {/* Giữ sẵn một dòng để báo lỗi hiện ra không làm bánh xe xê dịch. */}
            <Text style={s.pastHint} numberOfLines={1}>
              {isPast ? 'Giờ này đã qua, kéo sang giờ muộn hơn.' : ' '}
            </Text>
            </View>
          </Animated.View>
        </View>

        <TouchableOpacity
          style={[s.done, view === 'time' && isPast && s.doneOff]}
          disabled={view === 'time' && isPast}
          onPress={() => (view === 'date' ? goTo('time') : onDone({ start: chosen, durationMin: duration }))}
          activeOpacity={0.85}
        >
          <Text style={s.doneText}>{view === 'date' ? 'Tiếp: chọn giờ' : 'Xong'}</Text>
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  fieldIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#FEF2F2', alignItems: 'center', justifyContent: 'center' },
  fieldMain: { fontSize: rf(14.5), fontWeight: '700', color: '#0F172A' },
  fieldSub: { fontSize: rf(11.5), color: '#64748B', marginTop: 2 },

  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)' },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: SHEET_PADDING_X,
    paddingBottom: 28,
    paddingTop: 10,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#E2E8F0', marginBottom: 14 },

  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 56,
    marginBottom: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#FEF2F2',
  },
  summaryLabel: { fontSize: rf(11), color: '#64748B', fontWeight: '600' },
  summaryValue: { fontSize: rf(14.5), fontWeight: '700', color: BRAND, marginTop: 1 },
  changeDay: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
  },
  changeDayText: { fontSize: rf(12), fontWeight: '700', color: BRAND },

  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  monthBtn: { padding: 6 },
  monthTitle: { fontSize: rf(15.5), fontWeight: '700', color: '#0F172A' },
  row7: { flexDirection: 'row' },
  weekHead: { flex: 1, textAlign: 'center', fontSize: rf(11.5), fontWeight: '700', color: '#94A3B8', paddingVertical: 6 },
  cell: { flex: 1, height: 46, alignItems: 'center', justifyContent: 'center' },
  dayDot: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  dayToday: { borderWidth: 1.5, borderColor: BRAND },
  dayOn: { backgroundColor: BRAND },
  dayText: { fontSize: rf(15), fontWeight: '600', color: '#0F172A' },
  dayTextOn: { color: '#FFFFFF' },
  dayOff: { color: '#CBD5E1' },
  nowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    alignSelf: 'center',
    marginTop: 8,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: '#FEF2F2',
  },
  nowText: { fontSize: rf(13), fontWeight: '700', color: BRAND },

  timePage: { justifyContent: 'center' },
  wheelHeads: { flexDirection: 'row', justifyContent: 'center', gap: 18 },
  wheelHead: { textAlign: 'center', fontSize: rf(11.5), fontWeight: '700', color: '#94A3B8', letterSpacing: 0.3 },
  wheels: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 4, height: WHEEL_ITEM_H * 5 },
  band: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: WHEEL_ITEM_H * 2,
    height: WHEEL_ITEM_H,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
  },
  colon: { fontSize: rf(22), fontWeight: '700', color: '#0F172A', marginHorizontal: 2, marginTop: -2 },
  pastHint: { textAlign: 'center', fontSize: rf(13), color: '#B91C1C', fontWeight: '600', marginTop: 10 },

  done: { marginTop: 18, backgroundColor: BRAND, borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  doneOff: { backgroundColor: '#E2E8F0' },
  doneText: { color: '#FFFFFF', fontSize: rf(15), fontWeight: '800' },
});
