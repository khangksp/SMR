import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import { AppHeader } from '@/components/common/AppHeader';
import { guideTarget, useScreenGuide } from '@/components/guide';
import { DatePickModal } from '@/components/common/DatePickModal';
import { CapturedPhoto, PhotoCaptureModal } from '@/components/common/PhotoCaptureModal';
import { useSocketEvent } from '@/hooks/useSocketEvent';
import {
  addTaskEvidence,
  deleteTaskEvidence,
  getManagedTasks,
  getMyTasks,
  updateTaskDeadline,
  updateTaskStatus,
} from '@/services/taskService';
import { MeetingTask, RaciRole, TaskEvidence, TaskStatus } from '@/types';
import { getAuthToken } from '@/utils/apiClient';
import { API_BASE_URL } from '@/utils/config';
import { pickFile } from '@/utils/files';
import { triggerHaptic } from '@/utils/haptics';
import { rf } from '@/utils/responsive';
import { refreshBadges } from '@/utils/badges';
import { deadlineInfo } from '@/utils/taskDeadline';

const STATUS: Record<TaskStatus, { label: string; color: string; bg: string; icon: keyof typeof Ionicons.glyphMap }> = {
  CHUA_LAM: { label: 'Chưa làm', color: '#64748B', bg: '#F1F5F9', icon: 'ellipse-outline' },
  DANG_LAM: { label: 'Đang làm', color: '#2563EB', bg: '#DBEAFE', icon: 'time-outline' },
  HOAN_THANH: { label: 'Hoàn thành', color: '#059669', bg: '#D1FAE5', icon: 'checkmark-circle' },
};

function grouped(list: MeetingTask['assignees']) {
  const out: { user_id: number; ho_va_ten: string | null; roles: RaciRole[] }[] = [];
  list.forEach((a) => {
    let g = out.find((x) => x.user_id === a.user_id);
    if (!g) out.push((g = { user_id: a.user_id, ho_va_ten: a.ho_va_ten, roles: [] }));
    if (!g.roles.includes(a.vai_tro)) g.roles.push(a.vai_tro);
  });
  out.forEach((g) => g.roles.sort((x, y) => 'RACI'.indexOf(x) - 'RACI'.indexOf(y)));
  return out;
}

/**
 * Tab Công việc. "Việc của tôi": việc mình là R/A. "Tôi theo dõi" (chỉ hiện với ai làm Chủ trì / Thư ký):
 * mọi việc của các cuộc họp mình quản lý — gia hạn / sửa hạn ngay tại đây, khỏi phải tìm lại từng cuộc họp.
 */
export default function TasksScreen() {
  const router = useRouter();
  const [tasks, setTasks] = useState<MeetingTask[]>([]);
  const [managed, setManaged] = useState<MeetingTask[]>([]);
  const [scope, setScope] = useState<'mine' | 'managed'>('mine');
  const [deadlineFor, setDeadlineFor] = useState<MeetingTask | null>(null);
  const [savingDeadline, setSavingDeadline] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  useScreenGuide('tasks', !isLoading);
  const [tab, setTab] = useState<'open' | 'done'>('open');
  const [pickedId, setPickedId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [camera, setCamera] = useState(false);
  const [viewer, setViewer] = useState<TaskEvidence | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [bodyOpen, setBodyOpen] = useState(false);
  const [bodyLines, setBodyLines] = useState(0);
  const [broken, setBroken] = useState<Record<number, boolean>>({});
  const { task: taskParam } = useLocalSearchParams<{ task?: string }>();
  const openedFromLink = useRef<string | null>(null);

  useEffect(() => {
    getAuthToken().then(setToken);
  }, []);

  const load = useCallback(async (spinner = true) => {
    if (spinner) setIsLoading(true);
    try {
      const [mine, watch] = await Promise.all([getMyTasks(), getManagedTasks().catch(() => [] as MeetingTask[])]);
      setTasks(mine);
      setManaged(watch);
    } catch (err: any) {
      console.warn('[Tasks] Lỗi tải công việc:', err.message);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load(tasks.length === 0);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load]),
  );
  // Được giao việc mới, hoặc người cùng việc đổi trạng thái / gửi minh chứng: tải lại ngay
  useSocketEvent('tasks_updated', () => load(false));

  const list = scope === 'managed' ? managed : tasks;
  const open = useMemo(() => list.filter((t) => t.trang_thai !== 'HOAN_THANH'), [list]);
  const done = useMemo(() => list.filter((t) => t.trang_thai === 'HOAN_THANH'), [list]);
  const shown = tab === 'open' ? open : done;
  const overdue = tasks.filter((t) => t.trang_thai !== 'HOAN_THANH' && t.qua_han).length;
  const picked = tasks.find((t) => t.id === pickedId) ?? managed.find((t) => t.id === pickedId) ?? null;
  useEffect(() => setBodyOpen(false), [pickedId]);
  // Mở từ thông báo của một việc (push / chuông): hiện luôn popup việc đó, đúng tab, một lần
  useEffect(() => {
    if (!taskParam || openedFromLink.current === taskParam) return;
    const mineT = tasks.find((x) => x.id === Number(taskParam));
    const t = mineT ?? managed.find((x) => x.id === Number(taskParam));
    if (!t) return;
    openedFromLink.current = taskParam;
    setScope(mineT ? 'mine' : 'managed');
    setTab(t.trang_thai === 'HOAN_THANH' ? 'done' : 'open');
    setPickedId(t.id);
  }, [taskParam, tasks, managed]);
  // Đóng popup mở từ thông báo: xoá tham số để lần sau bấm thông báo của chính việc đó vẫn mở lại được
  // (màn Công việc nằm trên thanh tab nên không bị huỷ, tham số cũ vẫn còn)
  useEffect(() => {
    if (pickedId === null && openedFromLink.current) {
      openedFromLink.current = null;
      router.setParams({ task: undefined } as never);
    }
  }, [pickedId, router]);
  const replace = (updated: MeetingTask) => {
    const merge = (prev: MeetingTask[]) => prev.map((t) => (t.id === updated.id ? { ...t, ...updated } : t));
    setTasks(merge);
    setManaged(merge);
  };
  const saveDeadline = async (date: string | null, reason: string) => {
    if (!deadlineFor) return;
    setSavingDeadline(true);
    try {
      replace(await updateTaskDeadline(deadlineFor.id, date, reason));
      triggerHaptic('success');
      setDeadlineFor(null);
      Alert.alert(date ? 'Đã đổi thời hạn' : 'Đã bỏ thời hạn', 'Người thực hiện và người chịu trách nhiệm đã được báo.');
    } catch (err: any) {
      Alert.alert('Không đổi được thời hạn', err.message || 'Vui lòng thử lại.');
    } finally {
      setSavingDeadline(false);
    }
  };
  const imgSource = (ev: TaskEvidence) => ({
    uri: `${API_BASE_URL}${ev.url}`,
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });

  // Đổi ngay trên màn hình rồi mới gọi máy chủ (lỗi thì trả lại như cũ): popup không chờ, không nhảy
  const saveStatus = async (task: MeetingTask, status: TaskStatus) => {
    const before = task.trang_thai;
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, trang_thai: status, qua_han: status === 'HOAN_THANH' ? false : t.qua_han } : t)));
    triggerHaptic(status === 'HOAN_THANH' ? 'success' : 'light');
    setSaving(true);
    try {
      replace(await updateTaskStatus(task.id, status));
      refreshBadges();
    } catch (err: any) {
      setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, trang_thai: before } : t)));
      Alert.alert('Không cập nhật được', err.message || 'Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  };
  const changeStatus = (task: MeetingTask, status: TaskStatus) => {
    if (status === task.trang_thai) return;
    // Hoàn thành mà chưa có minh chứng: nhắc gửi ảnh (không bắt buộc)
    if (status === 'HOAN_THANH' && !(task.minh_chung?.length ?? 0)) {
      Alert.alert('Chưa có ảnh minh chứng', 'Bạn có muốn chụp ảnh minh chứng trước khi đánh dấu hoàn thành?', [
        { text: 'Chụp ảnh', onPress: () => setCamera(true) },
        { text: 'Vẫn hoàn thành', onPress: () => saveStatus(task, status) },
      ]);
      return;
    }
    saveStatus(task, status);
  };

  const upload = async (task: MeetingTask, photos: CapturedPhoto[]) => {
    if (!photos.length) return;
    setUploading(true);
    try {
      replace(await addTaskEvidence(task.id, photos));
      triggerHaptic('success');
    } catch (err: any) {
      Alert.alert('Không gửi được ảnh', err.message || 'Vui lòng thử lại.');
    } finally {
      setUploading(false);
    }
  };
  const pickImages = async (task: MeetingTask) => {
    try {
      const files = await pickFile({ type: 'image/*', multiple: true });
      if (!files) return;
      await upload(
        task,
        files.map((f) => ({ uri: f.uri, name: f.name || `anh-${Date.now()}.jpg`, type: f.mimeType || 'image/jpeg' })),
      );
    } catch (err: any) {
      Alert.alert('Không mở được thư viện ảnh', err.message || '');
    }
  };
  const removeEvidence = (task: MeetingTask, ev: TaskEvidence) =>
    Alert.alert('Xoá ảnh minh chứng?', ev.ten_file, [
      { text: 'Đóng', style: 'cancel' },
      {
        text: 'Xoá',
        style: 'destructive',
        onPress: async () => {
          try {
            replace(await deleteTaskEvidence(task.id, ev.id));
            setViewer(null);
          } catch (err: any) {
            Alert.alert('Không xoá được', err.message || '');
          }
        },
      },
    ]);

  const renderItem = ({ item }: { item: MeetingTask }) => {
    const st = STATUS[item.trang_thai];
    const dl = deadlineInfo(item);
    const roles = (item.vai_tro_cua_toi ?? []).filter((r) => r === 'R' || r === 'A');
    const evCount = item.minh_chung?.length ?? 0;
    return (
      <TouchableOpacity
        style={[styles.card, item.qua_han && styles.cardOverdue, { borderLeftColor: st.color }]}
        activeOpacity={0.75}
        onPress={() => {
          triggerHaptic('light');
          setPickedId(item.id);
        }}
      >
        <View style={styles.cardTop}>
          <View style={[styles.statusPill, { backgroundColor: st.bg }]}>
            <Ionicons name={st.icon} size={13} color={st.color} />
            <Text style={[styles.statusText, { color: st.color }]}>{st.label}</Text>
          </View>
          {roles.map((r) => (
            <View key={r} style={styles.rolePill}>
              <Text style={styles.roleText}>{r}</Text>
            </View>
          ))}
          {evCount > 0 && (
            <View style={styles.evPill}>
              <Ionicons name="image-outline" size={12} color="#475569" />
              <Text style={styles.evPillText}>{evCount}</Text>
            </View>
          )}
        </View>
        <Text style={[styles.title, item.trang_thai === 'HOAN_THANH' && styles.titleDone]} numberOfLines={2}>
          {item.ten_cong_viec}
        </Text>
        <View style={[styles.deadline, { backgroundColor: dl.bg }]}>
          <Ionicons name="calendar-outline" size={13} color={dl.color} />
          <Text style={[styles.deadlineText, { color: dl.color }]}>{dl.text}</Text>
        </View>
        {scope === 'managed' && (
          <Text style={styles.doers} numberOfLines={1}>
            {grouped(item.assignees)
              .filter((g) => g.roles.includes('R') || g.roles.includes('A'))
              .map((g) => `${g.roles.filter((r) => r === 'R' || r === 'A').join('')} · ${g.ho_va_ten}`)
              .join('   ')}
          </Text>
        )}
        {item.meeting_tieu_de && (
          <Text style={styles.meeting} numberOfLines={1}>
            {item.meeting_tieu_de}
          </Text>
        )}
        {scope === 'managed' && item.co_the_sua_han && (
          <TouchableOpacity
            style={styles.dlBtn}
            hitSlop={6}
            onPress={() => {
              triggerHaptic('light');
              setDeadlineFor(item);
            }}
          >
            <Ionicons name="create-outline" size={14} color="#AD171C" />
            <Text style={styles.dlBtnText}>{item.thoi_han ? 'Gia hạn / sửa hạn' : 'Đặt hạn'}</Text>
          </TouchableOpacity>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <AppHeader showBack={false} title="Công việc" subtitle={overdue ? `${overdue} việc quá hạn` : undefined} guide="tasks" />

      {managed.length > 0 && (
        <View style={styles.scopes} ref={guideTarget('tasks.scopes')} collapsable={false}>
          {(
            [
              ['mine', `Việc của tôi (${tasks.length})`],
              ['managed', `Tôi theo dõi (${managed.length})`],
            ] as const
          ).map(([key, label]) => (
            <TouchableOpacity
              key={key}
              style={[styles.scopeBtn, scope === key && styles.scopeOn]}
              onPress={() => {
                triggerHaptic('light');
                setScope(key);
              }}
            >
              <Text style={[styles.scopeText, scope === key && styles.scopeTextOn]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      <View style={styles.tabs} ref={guideTarget('tasks.tabs')} collapsable={false}>
        {(
          [
            ['open', `${scope === 'managed' ? 'Chưa xong' : 'Cần làm'} (${open.length})`],
            ['done', `Hoàn thành (${done.length})`],
          ] as const
        ).map(([key, label]) => (
          <TouchableOpacity
            key={key}
            style={[styles.tab, tab === key && styles.tabActive]}
            onPress={() => {
              triggerHaptic('light');
              setTab(key);
            }}
          >
            <Text style={[styles.tabText, tab === key && styles.tabTextActive]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#AD171C" />
        </View>
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(t) => String(t.id)}
          renderItem={renderItem}
          contentContainerStyle={shown.length ? styles.list : styles.emptyWrap}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => {
                setIsRefreshing(true);
                load(false);
              }}
              colors={['#AD171C']}
            />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name={tab === 'open' ? 'checkmark-done-circle-outline' : 'file-tray-outline'} size={56} color="#CBD5E1" />
              <Text style={styles.emptyText}>
                {tab === 'open'
                  ? scope === 'managed'
                    ? 'Các cuộc họp bạn quản lý không còn việc nào chưa xong.'
                    : 'Không có việc nào cần làm.'
                  : 'Chưa có việc nào hoàn thành.'}
              </Text>
            </View>
          }
        />
      )}

      {/* Chi tiết công việc: popup giữa màn hình */}
      <Modal visible={!!picked && !camera} transparent animationType="fade" onRequestClose={() => setPickedId(null)}>
        <Pressable style={styles.backdrop} onPress={() => !saving && setPickedId(null)}>
          <Pressable style={styles.popup} onPress={() => undefined}>
            {picked && (
              <>
                {/* Hàng đầu: trạng thái, hạn, nút đóng */}
                <View style={styles.popHead}>
                  <View style={styles.popPills}>
                    <View style={[styles.statusPill, { backgroundColor: STATUS[picked.trang_thai].bg }]}>
                      <Ionicons name={STATUS[picked.trang_thai].icon} size={13} color={STATUS[picked.trang_thai].color} />
                      <Text style={[styles.statusText, { color: STATUS[picked.trang_thai].color }]}>
                        {STATUS[picked.trang_thai].label}
                      </Text>
                    </View>
                    {(() => {
                      const dl = deadlineInfo(picked);
                      return (
                        <View style={[styles.deadline, { backgroundColor: dl.bg }]}>
                          <Ionicons name="calendar-outline" size={13} color={dl.color} />
                          <Text style={[styles.deadlineText, { color: dl.color }]}>{dl.text}</Text>
                        </View>
                      );
                    })()}
                  </View>
                  <TouchableOpacity style={styles.close} onPress={() => setPickedId(null)} accessibilityLabel="Đóng" hitSlop={8}>
                    <Ionicons name="close" size={18} color="#475569" />
                  </TouchableOpacity>
                </View>

                <ScrollView style={styles.popBody} showsVerticalScrollIndicator={false} bounces={false}>
                  <Text style={styles.popTitle}>{picked.ten_cong_viec}</Text>

                  {/* Nội dung đoạn biên bản: dài thì thu gọn 3 dòng */}
                  {picked.noi_dung.trim().replace(/[.]$/, '') !== picked.ten_cong_viec.trim().replace(/[.]$/, '') && (
                    <View>
                      {/* Đo số dòng thật (bản ẩn, không giới hạn dòng): quá 3 dòng mới có "Xem thêm" */}
                      <Text
                        style={[styles.body, styles.measure]}
                        onTextLayout={(e) => setBodyLines(e.nativeEvent.lines.length)}
                        accessibilityElementsHidden
                        importantForAccessibility="no-hide-descendants"
                      >
                        {picked.noi_dung}
                      </Text>
                      <TouchableOpacity activeOpacity={0.7} onPress={() => setBodyOpen((o) => !o)} disabled={bodyLines <= 3}>
                        <Text style={styles.body} numberOfLines={bodyOpen ? undefined : 3}>
                          {picked.noi_dung}
                        </Text>
                        {bodyLines > 3 && <Text style={styles.more}>{bodyOpen ? 'Thu gọn' : 'Xem thêm'}</Text>}
                      </TouchableOpacity>
                    </View>
                  )}

                  <View style={styles.people}>
                    {grouped(picked.assignees).map((g) => (
                      <View key={g.user_id} style={styles.personChip}>
                        <Text style={styles.personRoles}>{g.roles.join('')}</Text>
                        <Text style={styles.personName} numberOfLines={1}>
                          {g.ho_va_ten}
                        </Text>
                      </View>
                    ))}
                  </View>

                  {picked.co_the_cap_nhat !== false && (
                    <View style={styles.seg}>
                      {(Object.keys(STATUS) as TaskStatus[]).map((st) => {
                        const on = picked.trang_thai === st;
                        return (
                          <TouchableOpacity
                            key={st}
                            disabled={saving}
                            style={[styles.segBtn, on && { backgroundColor: STATUS[st].color }]}
                            onPress={() => changeStatus(picked, st)}
                          >
                            <Ionicons name={STATUS[st].icon} size={15} color={on ? '#FFFFFF' : '#94A3B8'} />
                            <Text style={[styles.segText, on && { color: '#FFFFFF' }]}>{STATUS[st].label}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}

                  {/* Ảnh minh chứng: một hàng nhỏ, nút + để chụp hoặc chọn ảnh */}
                  <View style={styles.evHead}>
                    <Text style={styles.evLabel}>Ảnh minh chứng{picked.minh_chung?.length ? ` (${picked.minh_chung.length})` : ''}</Text>
                    {picked.co_the_cap_nhat === false && !(picked.minh_chung?.length ?? 0) && <Text style={styles.muted}>chưa có</Text>}
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.evRow}>
                    {picked.co_the_cap_nhat !== false && (
                      <TouchableOpacity
                        style={styles.evAdd}
                        disabled={uploading}
                        onPress={() =>
                          Alert.alert('Thêm ảnh minh chứng', 'Chụp bằng camera hoặc chọn ảnh có sẵn trong máy.', [
                            { text: 'Chụp ảnh', onPress: () => setCamera(true) },
                            { text: 'Chọn từ máy', onPress: () => pickImages(picked) },
                            { text: 'Huỷ', style: 'cancel' },
                          ])
                        }
                      >
                        {uploading ? <ActivityIndicator color="#AD171C" /> : <Ionicons name="camera-outline" size={22} color="#AD171C" />}
                        {!uploading && <Text style={styles.evAddText}>Thêm</Text>}
                      </TouchableOpacity>
                    )}
                    {(picked.minh_chung ?? []).map((ev) => (
                      <TouchableOpacity key={ev.id} onPress={() => setViewer(ev)} activeOpacity={0.8}>
                        {broken[ev.id] ? (
                          <View style={[styles.evThumb, styles.evBroken]}>
                            <Ionicons name="image-outline" size={20} color="#94A3B8" />
                          </View>
                        ) : (
                          <Image source={imgSource(ev)} style={styles.evThumb} onError={() => setBroken((b) => ({ ...b, [ev.id]: true }))} />
                        )}
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </ScrollView>

                {picked.co_the_sua_han && (
                  <TouchableOpacity
                    style={styles.linkBtn}
                    onPress={() => {
                      const t = picked;
                      setPickedId(null);
                      setDeadlineFor(t);
                    }}
                  >
                    <Ionicons name="create-outline" size={15} color="#AD171C" />
                    <Text style={styles.linkText}>{picked.thoi_han ? 'Gia hạn / sửa hạn' : 'Đặt hạn'}</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={styles.linkBtn}
                  onPress={() => {
                    const t = picked;
                    setPickedId(null);
                    router.push({ pathname: '/minutes/[id]', params: { id: String(t.meeting_id), block: t.block_id ?? '' } });
                  }}
                >
                  <Ionicons name="document-text-outline" size={15} color="#AD171C" />
                  <Text style={styles.linkText}>Xem đoạn này trong biên bản</Text>
                </TouchableOpacity>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      <DatePickModal
        visible={!!deadlineFor}
        title="Thời hạn công việc"
        subtitle={deadlineFor?.ten_cong_viec}
        initial={deadlineFor?.thoi_han ?? null}
        saving={savingDeadline}
        onClose={() => setDeadlineFor(null)}
        onSave={saveDeadline}
      />

      <PhotoCaptureModal
        visible={camera}
        title={picked?.ten_cong_viec}
        onClose={() => setCamera(false)}
        onDone={(photo) => {
          setCamera(false);
          if (picked) upload(picked, [photo]);
        }}
      />

      {/* Xem ảnh lớn */}
      <Modal visible={!!viewer} transparent animationType="fade" onRequestClose={() => setViewer(null)}>
        <View style={styles.viewer}>
          {viewer && <Image source={imgSource(viewer)} style={styles.viewerImg} resizeMode="contain" />}
          <View style={styles.viewerBar}>
            <Text style={styles.viewerText} numberOfLines={1}>
              {viewer?.ho_va_ten}
            </Text>
            {picked?.co_the_cap_nhat !== false && viewer && picked && (
              <TouchableOpacity style={styles.viewerBtn} onPress={() => removeEvidence(picked, viewer)}>
                <Ionicons name="trash-outline" size={20} color="#FFF" />
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.viewerBtn} onPress={() => setViewer(null)}>
              <Ionicons name="close" size={22} color="#FFF" />
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  scopes: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 12 },
  scopeBtn: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 10, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0' },
  scopeOn: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
  scopeText: { fontSize: rf(13), fontWeight: '700', color: '#475569' },
  scopeTextOn: { color: '#FFFFFF' },
  doers: { fontSize: rf(12), color: '#334155', fontWeight: '600' },
  dlBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingVertical: 2 },
  dlBtnText: { fontSize: rf(12), fontWeight: '700', color: '#AD171C' },
  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginTop: 12 }, // margin: không tính vào ô hướng dẫn khoanh
  tab: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0' },
  tabActive: { backgroundColor: '#AD171C', borderColor: '#AD171C' },
  tabText: { fontSize: rf(13), fontWeight: '600', color: '#475569' },
  tabTextActive: { color: '#FFFFFF' },
  list: { padding: 16, gap: 10 },
  emptyWrap: { flexGrow: 1, justifyContent: 'center' },
  empty: { alignItems: 'center', gap: 10 },
  emptyText: { fontSize: rf(14), color: '#94A3B8' },
  card: { backgroundColor: '#FFFFFF', borderRadius: 12, padding: 14, borderWidth: 1, borderLeftWidth: 4, borderColor: '#E2E8F0', gap: 6 },
  cardOverdue: { borderColor: '#FCA5A5', backgroundColor: '#FFFBFB' },
  cardTop: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, alignSelf: 'flex-start' },
  statusText: { fontSize: rf(11), fontWeight: '700' },
  rolePill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8, backgroundColor: '#FDECEC' },
  roleText: { fontSize: rf(11), fontWeight: '800', color: '#AD171C' },
  evPill: { flexDirection: 'row', alignItems: 'center', gap: 3, marginLeft: 'auto' },
  evPillText: { fontSize: rf(11), color: '#475569', fontWeight: '600' },
  title: { fontSize: rf(15), fontWeight: '700', color: '#0F172A', lineHeight: rf(21) },
  titleDone: { color: '#64748B', textDecorationLine: 'line-through' },
  deadline: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  deadlineText: { fontSize: rf(12), fontWeight: '700' },
  meeting: { fontSize: rf(12), color: '#94A3B8' },
  // Neo theo mép trên (không canh giữa): popup đổi chiều cao thì phần trên vẫn đứng yên, không nhảy
  // Giữa màn hình: đổi trạng thái là đổi ngay trên máy (không spinner), chiều cao popup không đổi nên không nhảy
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 24 },
  popup: { backgroundColor: '#FFFFFF', borderRadius: 16, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8, maxHeight: '80%' },
  popHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  popPills: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  close: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  popBody: { flexGrow: 0 },
  popTitle: { marginTop: 10, fontSize: rf(17), fontWeight: '800', color: '#0F172A', lineHeight: rf(23) },
  body: { marginTop: 8, fontSize: rf(13), color: '#475569', lineHeight: rf(19) },
  measure: { position: 'absolute', left: 0, right: 0, opacity: 0 },
  more: { marginTop: 2, fontSize: rf(12), color: '#AD171C', fontWeight: '600' },
  people: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  personChip: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%', paddingLeft: 4, paddingRight: 10, paddingVertical: 3, borderRadius: 14, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0' },
  personRoles: { minWidth: 22, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 10, overflow: 'hidden', backgroundColor: '#FDECEC', color: '#AD171C', fontSize: rf(11), fontWeight: '800', textAlign: 'center' },
  personName: { fontSize: rf(13), color: '#1E293B', fontWeight: '600', flexShrink: 1 },
  seg: { flexDirection: 'row', marginTop: 12, padding: 3, borderRadius: 10, backgroundColor: '#F1F5F9', gap: 3 },
  segBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 8, borderRadius: 8 },
  segText: { fontSize: rf(12), fontWeight: '700', color: '#64748B' },
  evHead: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 12, marginBottom: 6 },
  evLabel: { fontSize: rf(12), fontWeight: '700', color: '#64748B' },
  evRow: { gap: 8, alignItems: 'center', paddingRight: 4 },
  evAdd: { width: 60, height: 60, borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', borderColor: '#CBD5E1', alignItems: 'center', justifyContent: 'center' },
  evAddText: { fontSize: rf(10), color: '#475569', fontWeight: '600' },
  evThumb: { width: 60, height: 60, borderRadius: 10, backgroundColor: '#E2E8F0' },
  evBroken: { alignItems: 'center', justifyContent: 'center' },
  muted: { fontSize: rf(12), color: '#94A3B8' },
  linkBtn: { marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 6 },
  linkText: { fontSize: rf(13), color: '#AD171C', fontWeight: '600' },
  viewer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.95)', justifyContent: 'center' },
  viewerImg: { width: '100%', height: '80%' },
  viewerBar: { position: 'absolute', top: 40, left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  viewerText: { flex: 1, color: '#FFF', fontSize: rf(14), fontWeight: '600' },
  viewerBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
});
