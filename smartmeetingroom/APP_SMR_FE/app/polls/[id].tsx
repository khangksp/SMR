import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';

import { AppHeader } from '@/components/common/AppHeader';
import { PollChips, pollDeadline } from '@/components/poll/pollUi';
import { useSocketEvent } from '@/hooks/useSocketEvent';
import { addPollOption, getPoll, getPollResults, removePollOption, votePoll } from '@/services/pollService';
import { getMe } from '@/services/userService';
import { OpinionPoll, OpinionPollResults } from '@/types';
import { triggerHaptic } from '@/utils/haptics';
import { rf } from '@/utils/responsive';

const BRAND = '#AD171C';
const AVATAR_BG = ['#2563EB', '#059669', '#D97706', '#7C3AED', '#DB2777', '#0891B2', '#65A30D', '#DC2626'];
type Person = { user_id: number; ho_va_ten: string };

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  const last = parts[parts.length - 1] ?? '';
  const first = parts.length > 1 ? parts[0] : '';
  return ((first[0] ?? '') + (last[0] ?? '')).toUpperCase() || '?';
}

function NameAvatar({ person, size = 24 }: { person: Person; size?: number }) {
  return (
    <View
      style={[
        s.avatar,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: AVATAR_BG[person.user_id % AVATAR_BG.length] },
      ]}
    >
      <Text style={[s.avatarText, { fontSize: size * 0.4 }]}>{initials(person.ho_va_ten)}</Text>
    </View>
  );
}

function AvatarStack({ people }: { people: Person[] }) {
  if (!people.length) return null;
  const shown = people.slice(0, 2);
  const more = people.length - shown.length;
  return (
    <View style={s.stack}>
      {shown.map((p, i) => (
        <View key={p.user_id} style={i ? { marginLeft: -7 } : undefined}>
          <NameAvatar person={p} />
        </View>
      ))}
      {more > 0 && (
        <View style={[s.avatar, s.avatarMore, { marginLeft: -7 }]}>
          <Text style={s.avatarText}>+{more}</Text>
        </View>
      )}
    </View>
  );
}

/**
 * Một nội dung lấy ý kiến — bình chọn kiểu Zalo: CHẠM đáp án là gửi luôn, chạm lại là bỏ chọn (bỏ hết = rút
 * phiếu); phiếu cho phép thì thêm được lựa chọn mới. Gửi xong mới hiện thanh phần trăm (trước đó không lộ kết
 * quả để khỏi bầu theo số đông). Phiếu thường: bấm hình người trên đáp án để xem ai đã chọn; phiếu mật: không
 * ai xem được.
 *
 * Chạm liên tiếp nhiều đáp án không phải chờ: màn hình đổi ngay, các lần gửi xếp hàng và chỉ gửi trạng thái
 * cuối cùng (trước đây mỗi lần chạm phải đợi máy chủ trả lời ~1 giây mới chạm tiếp được).
 */
export default function PollDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const pollId = Number(id);
  const [poll, setPoll] = useState<OpinionPoll | null>(null);
  const [results, setResults] = useState<OpinionPollResults | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [newOption, setNewOption] = useState('');
  const [adding, setAdding] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meId, setMeId] = useState<number | null>(null);
  const [voters, setVoters] = useState<{ open: boolean; focus: string | null }>({ open: false, focus: null });

  const desired = useRef<string[] | null>(null); // lựa chọn mới nhất chưa gửi
  const inflight = useRef(false);

  const serverMine = useMemo(
    () => (poll?.phieu_cua_toi?.trang_thai === 'DA_GUI' ? poll.phieu_cua_toi.lua_chon : []),
    [poll?.phieu_cua_toi],
  );

  const load = useCallback(async () => {
    try {
      const p = await getPoll(pollId);
      setPoll(p);
      // đang gửi dở thì giữ lựa chọn trên màn hình, khỏi nhảy ngược
      if (!inflight.current && desired.current === null) {
        setPicked(p.phieu_cua_toi?.trang_thai === 'DA_GUI' ? p.phieu_cua_toi.lua_chon : []);
      }
      setResults(p.xem_duoc_ket_qua ? await getPollResults(pollId).catch(() => null) : null);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Không tải được nội dung lấy ý kiến.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [pollId]);

  useEffect(() => {
    load();
    getMe()
      .then((u) => setMeId(u.id))
      .catch(() => {});
  }, [load]);
  // Người khác bình chọn / người tạo đóng phiếu → cập nhật phần trăm
  useSocketEvent<{ poll_id?: number }>('opinion_poll_updated', (e) => (!e?.poll_id || e.poll_id === pollId) && load());

  const flush = async () => {
    if (inflight.current) return;
    inflight.current = true;
    try {
      while (desired.current !== null) {
        const choice = desired.current;
        desired.current = null;
        try {
          await votePoll(pollId, { lua_chon: choice });
        } catch (err: any) {
          desired.current = null;
          setError(err.message || 'Không gửi được, thử lại nhé.');
          setPicked(serverMine);
          break;
        }
      }
    } finally {
      inflight.current = false;
      load();
    }
  };

  const canVote = !!poll?.duoc_bau && !!poll?.dang_mo;
  const tap = (opt: string) => {
    if (!poll || !canVote) return;
    triggerHaptic('light');
    setError(null);
    const on = picked.includes(opt);
    const next = poll.cho_chon_nhieu ? (on ? picked.filter((x) => x !== opt) : [...picked, opt]) : on ? [] : [opt];
    setPicked(next);
    desired.current = next;
    flush();
  };

  const addOption = async () => {
    const text = newOption.trim();
    if (!text || !poll) return;
    setAdding(true);
    try {
      await addPollOption(poll.id, text);
      triggerHaptic('success');
      setNewOption('');
      desired.current = null;
      await load();
    } catch (err: any) {
      setError(err.message || 'Không thêm được lựa chọn.');
    } finally {
      setAdding(false);
    }
  };

  const askRemove = (opt: string) => {
    if (!poll) return;
    Alert.alert('Gỡ lựa chọn này?', `"${opt}"`, [
      { text: 'Huỷ', style: 'cancel' },
      {
        text: 'Gỡ',
        style: 'destructive',
        onPress: async () => {
          try {
            await removePollOption(poll.id, opt);
            await load();
          } catch (err: any) {
            setError(err.message || 'Không gỡ được lựa chọn.');
          }
        },
      },
    ]);
  };

  // Số phiếu hiển thị = của máy chủ, thay phần "phiếu của mình" bằng lựa chọn đang chọn trên màn hình
  const tally = useMemo(() => {
    const t: Record<string, number> = {};
    for (const o of poll?.cac_lua_chon ?? []) {
      const base = results?.tally[o] ?? 0;
      t[o] = Math.max(0, base - (serverMine.includes(o) ? 1 : 0) + (picked.includes(o) ? 1 : 0));
    }
    return t;
  }, [poll?.cac_lua_chon, results, serverMine, picked]);
  const voterCount = Math.max(0, (results?.tong_da_bau ?? 0) - (serverMine.length ? 1 : 0) + (picked.length ? 1 : 0));
  const totalVotes = Object.values(tally).reduce((a, b) => a + b, 0);
  const voted = picked.length > 0;
  const showBars = !!results && (!poll?.duoc_bau || voted || !poll?.dang_mo);
  const anonymous = !!poll?.bi_mat;
  const people = results?.nguoi_theo_dap_an ?? {};
  const addedBy = new Map((poll?.lua_chon_them ?? []).map((x) => [x.lua_chon, x]));
  const isOwner = !!poll?.vai_tro_cua_toi.includes('NGUOI_TAO');
  const oldOthers = results?.cac_y_kien_khac ?? [];

  return (
    <View style={s.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <AppHeader title="Lấy ý kiến" subtitle={poll?.tieu_de} />
      {loading ? (
        <View style={s.center}>
          <ActivityIndicator size="large" color={BRAND} />
        </View>
      ) : !poll ? (
        <View style={s.center}>
          <Ionicons name="alert-circle-outline" size={52} color="#CBD5E1" />
          <Text style={s.emptyText}>{error}</Text>
        </View>
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            contentContainerStyle={s.content}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  load();
                }}
                colors={[BRAND]}
              />
            }
          >
            <View style={s.card}>
              <Text style={s.title}>{poll.tieu_de}</Text>
              <PollChips poll={poll} />
              {!!poll.noi_dung && <Text style={s.body}>{poll.noi_dung}</Text>}
              <View style={s.metaRow}>
                <Ionicons name="time-outline" size={14} color="#64748B" />
                <Text style={s.meta}>Hạn chót: {pollDeadline(poll)}</Text>
              </View>
              {!!poll.creator && (
                <View style={s.metaRow}>
                  <Ionicons name="person-outline" size={14} color="#64748B" />
                  <Text style={s.meta}>Người tạo: {poll.creator.ho_va_ten}</Text>
                </View>
              )}

              <View style={s.divider} />
              {canVote && (
                <Text style={s.hint}>
                  {poll.cho_chon_nhieu ? 'Chạm để chọn, chọn được nhiều đáp án' : 'Chạm vào đáp án để bình chọn'} · chạm lại để
                  bỏ chọn
                </Text>
              )}

              {poll.cac_lua_chon.map((opt) => {
                const on = picked.includes(opt);
                const n = tally[opt] ?? 0;
                const pct = voterCount ? Math.min(100, Math.round((n / voterCount) * 100)) : 0;
                const add = addedBy.get(opt);
                const ps = people[opt] ?? [];
                const othersChose = ps.some((p) => p.user_id !== add?.user_id);
                const canRemove =
                  !!add && poll.dang_mo && (add.user_id === meId || isOwner) && (anonymous || !othersChose);
                return (
                  <View key={opt} style={s.optRow}>
                    <TouchableOpacity
                      style={[s.option, on && s.optionOn]}
                      onPress={() => tap(opt)}
                      activeOpacity={canVote ? 0.7 : 1}
                      disabled={!canVote}
                    >
                      {showBars && (
                        // thanh phần trăm chia bằng flex (pct : 100 − pct) — dùng width/right theo % thì Android
                        // tính lệch, 0% vẫn còn một mẩu xám
                        <View style={s.fillWrap} pointerEvents="none">
                          <View style={[s.fill, { flex: pct }, on && s.fillOn]} />
                          <View style={{ flex: 100 - pct }} />
                        </View>
                      )}
                      <Ionicons
                        name={on ? 'checkmark-circle' : poll.cho_chon_nhieu ? 'square-outline' : 'ellipse-outline'}
                        size={20}
                        color={on ? BRAND : '#94A3B8'}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={[s.optionText, on && s.optionTextOn]}>{opt}</Text>
                        {!!add && <Text style={s.addedBy}>Thêm bởi {add.ho_va_ten ?? 'người được hỏi'}</Text>}
                      </View>
                      {showBars && !anonymous && ps.length > 0 && (
                        <TouchableOpacity hitSlop={8} onPress={() => setVoters({ open: true, focus: opt })}>
                          <AvatarStack people={ps} />
                        </TouchableOpacity>
                      )}
                      {showBars && <Text style={[s.count, on && { color: BRAND }]}>{n}</Text>}
                    </TouchableOpacity>
                    {canRemove && (
                      <TouchableOpacity hitSlop={8} onPress={() => askRemove(opt)} style={s.removeBtn}>
                        <Ionicons name="close-circle" size={20} color="#94A3B8" />
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })}

              {canVote && poll.cho_y_kien_khac && (
                <View style={s.otherRow}>
                  <TextInput
                    style={s.input}
                    value={newOption}
                    onChangeText={setNewOption}
                    maxLength={200}
                    placeholder="Thêm lựa chọn khác…"
                    placeholderTextColor="#94A3B8"
                    returnKeyType="done"
                    onSubmitEditing={addOption}
                  />
                  <TouchableOpacity
                    style={[s.sendBtn, (!newOption.trim() || adding) && s.sendOff]}
                    disabled={!newOption.trim() || adding}
                    onPress={addOption}
                  >
                    {adding ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Ionicons name="add" size={22} color="#FFFFFF" />}
                  </TouchableOpacity>
                </View>
              )}

              {!!error && <Text style={s.error}>{error}</Text>}
              {showBars && results && (
                anonymous ? (
                  <View style={s.metaRow}>
                    <Ionicons name="lock-closed-outline" size={13} color="#64748B" />
                    <Text style={s.note}>
                      {voterCount}/{results.tong_duoc_hoi} người đã trả lời · biểu quyết mật: không ai xem được ai chọn gì
                    </Text>
                  </View>
                ) : (
                  <TouchableOpacity style={s.votersLink} onPress={() => setVoters({ open: true, focus: null })}>
                    <Text style={s.votersLinkText}>
                      {voterCount}/{results.tong_duoc_hoi} người đã bình chọn, {totalVotes} lượt chọn
                    </Text>
                    <Ionicons name="chevron-forward" size={14} color="#1D4ED8" />
                  </TouchableOpacity>
                )
              )}
              {!poll.dang_mo && <Text style={s.note}>Nội dung đã đóng hoặc quá hạn, không nhận thêm ý kiến.</Text>}
              {!poll.duoc_bau && (
                <Text style={s.note}>
                  {poll.vai_tro_cua_toi.includes('NGUOI_THEO_DOI')
                    ? 'Bạn theo dõi nội dung này: xem được kết quả, không bình chọn.'
                    : 'Bạn tạo nội dung này. Sửa hoặc đóng phiếu trên web.'}
                </Text>
              )}
            </View>

            {/* Ý kiến gõ tay từ trước + ai chưa trả lời (cho người tạo / theo dõi) */}
            {showBars && results && (oldOthers.length > 0 || (!poll.duoc_bau && results.chua_bau.length > 0)) && (
              <View style={s.card}>
                {oldOthers.length > 0 && (
                  <>
                    <Text style={s.section}>Ý kiến khác</Text>
                    {oldOthers.map((c, i) => (
                      <View key={i} style={s.otherItem}>
                        {!!c.ho_va_ten && <Text style={s.otherName}>{c.ho_va_ten}</Text>}
                        <Text style={s.otherText}>{c.noi_dung}</Text>
                      </View>
                    ))}
                  </>
                )}
                {!poll.duoc_bau && results.chua_bau.length > 0 && (
                  <Text style={s.note}>Chưa trả lời: {results.chua_bau.map((c) => c.ho_va_ten).join(', ')}</Text>
                )}
              </View>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      )}

      {/* Ai đã chọn gì (kiểu "Vote details" của Zalo) — phiếu mật không có */}
      <Modal
        visible={voters.open && !anonymous}
        transparent
        animationType="fade"
        onRequestClose={() => setVoters({ open: false, focus: null })}
      >
        <Pressable style={s.overlay} onPress={() => setVoters({ open: false, focus: null })}>
          <Pressable style={s.sheet} onPress={() => {}}>
            <View style={s.sheetHead}>
              <Text style={s.sheetTitle}>{voters.focus ? 'Người đã chọn' : 'Chi tiết bình chọn'}</Text>
              <TouchableOpacity hitSlop={10} onPress={() => setVoters({ open: false, focus: null })}>
                <Ionicons name="close" size={22} color="#334155" />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ gap: 14, paddingBottom: 4 }}>
              {(voters.focus ? [voters.focus] : poll?.cac_lua_chon ?? []).map((opt) => {
                const ps = people[opt] ?? [];
                return (
                  <View key={opt} style={{ gap: 8 }}>
                    <Text style={s.section}>
                      {opt} ({ps.length})
                    </Text>
                    {ps.length === 0 ? (
                      <Text style={s.note}>Chưa ai chọn.</Text>
                    ) : (
                      ps.map((p) => (
                        <View key={p.user_id} style={s.voterRow}>
                          <NameAvatar person={p} size={30} />
                          <Text style={s.voterName} numberOfLines={1}>
                            {p.ho_va_ten}
                          </Text>
                        </View>
                      ))
                    )}
                  </View>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F1F5F9' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 10, padding: 24 },
  content: { padding: 12, paddingBottom: 48, gap: 10 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 14, padding: 14, gap: 8, borderWidth: 1, borderColor: '#E2E8F0' },
  title: { fontSize: rf(17), fontWeight: '800', color: '#0F172A' },
  body: { fontSize: rf(14), color: '#1E293B', lineHeight: rf(20) },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  meta: { fontSize: rf(13), color: '#475569', flex: 1 },
  divider: { height: 1, backgroundColor: '#F1F5F9', marginVertical: 2 },
  hint: { fontSize: rf(12), color: '#64748B' },
  section: { fontSize: rf(14), fontWeight: '700', color: '#0F172A' },
  optRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  option: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  optionOn: { borderColor: BRAND },
  // thanh phần trăm nằm SAU chữ, phủ từ trái sang
  fillWrap: { ...StyleSheet.absoluteFillObject, flexDirection: 'row' },
  fill: { backgroundColor: '#E2E8F0' },
  fillOn: { backgroundColor: '#FBE3E4' },
  optionText: { fontSize: rf(14), color: '#1E293B' },
  optionTextOn: { fontWeight: '700', color: '#7F1D1D' },
  addedBy: { fontSize: rf(11), color: '#64748B', marginTop: 1 },
  count: { minWidth: 18, textAlign: 'right', fontSize: rf(13), fontWeight: '800', color: '#334155' },
  removeBtn: { padding: 2 },
  stack: { flexDirection: 'row', alignItems: 'center' },
  avatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  avatarMore: { backgroundColor: '#64748B' },
  avatarText: { color: '#FFFFFF', fontSize: rf(10), fontWeight: '800' },
  otherRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: rf(14),
    color: '#0F172A',
  },
  sendBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: BRAND, alignItems: 'center', justifyContent: 'center' },
  sendOff: { opacity: 0.35 },
  votersLink: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', paddingVertical: 2 },
  votersLinkText: { fontSize: rf(13), fontWeight: '600', color: '#1D4ED8' },
  note: { fontSize: rf(12), color: '#64748B', flexShrink: 1 },
  error: { fontSize: rf(12), color: '#DC2626' },
  otherItem: { backgroundColor: '#F8FAFC', borderRadius: 8, padding: 8, gap: 2 },
  otherName: { fontSize: rf(12), fontWeight: '700', color: '#334155' },
  otherText: { fontSize: rf(13), color: '#1E293B' },
  emptyText: { fontSize: rf(14), color: '#64748B', textAlign: 'center' },
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'center', padding: 18 },
  sheet: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, gap: 12 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontSize: rf(16), fontWeight: '800', color: '#0F172A' },
  voterRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  voterName: { flex: 1, fontSize: rf(14), color: '#1E293B' },
});
