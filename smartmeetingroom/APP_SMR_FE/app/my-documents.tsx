import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/common/AppHeader';
import { guideTarget, useScreenGuide } from '@/components/guide';
import { PersonalDocViewer } from '@/components/document/PersonalDocViewer';
import { fileIcon, shortDate } from '@/components/document/personalDocUi';
import {
  PREVIEWABLE,
  PersonalDoc,
  deletePersonalDoc,
  formatBytes,
  getPersonalDocs,
  personalDocFileEndpoint,
  renamePersonalDoc,
  uploadPersonalDoc,
} from '@/services/personalDocService';
import { downloadAndOpen, pickFile } from '@/utils/files';
import { triggerHaptic } from '@/utils/haptics';
import { rf } from '@/utils/responsive';

/**
 * Kho tài liệu cá nhân — như trang "Tài liệu của tôi" trên web: tải lên, xem ngay (PDF, Word, ảnh), mở bằng
 * app khác, đổi tên, xoá. Thư ký đưa tài liệu từ kho vào cuộc họp ở tab Tài liệu của cuộc họp; tài liệu cuộc
 * họp cũng lưu ngược về kho được (nút "Lưu" cạnh file).
 */
export default function MyDocumentsScreen() {
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<PersonalDoc[]>([]);
  const [used, setUsed] = useState(0);
  const [limit, setLimit] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [uploading, setUploading] = useState<string | null>(null);
  const [viewing, setViewing] = useState<PersonalDoc | null>(null);
  const [menuFor, setMenuFor] = useState<PersonalDoc | null>(null);
  const [renaming, setRenaming] = useState<PersonalDoc | null>(null);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const queryRef = useRef('');
  useScreenGuide('my-documents', !loading);

  const load = useCallback(async (q = queryRef.current) => {
    try {
      const res = await getPersonalDocs(q.trim() || undefined);
      if (q !== queryRef.current) return; // đã gõ tiếp, kết quả cũ bỏ đi
      setItems(res.items);
      setUsed(res.da_dung);
      setLimit(res.gioi_han);
      setError(null);
    } catch (e: any) {
      setError(e?.message || 'Không tải được kho tài liệu.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load('');
  }, [load]);

  // Tìm theo tên: chờ ngừng gõ 300 ms rồi mới hỏi máy chủ
  useEffect(() => {
    queryRef.current = query;
    const t = setTimeout(() => load(query), 300);
    return () => clearTimeout(t);
  }, [query, load]);

  const upload = async () => {
    let files;
    try {
      files = await pickFile({ multiple: true });
    } catch (e: any) {
      Alert.alert('Không chọn được file', e?.message || 'Vui lòng thử lại.');
      return;
    }
    if (!files?.length) return;
    let done = 0;
    try {
      for (const f of files) {
        setUploading(files.length > 1 ? `Đang tải lên ${done + 1}/${files.length}…` : 'Đang tải lên…');
        await uploadPersonalDoc(f);
        done += 1;
      }
      triggerHaptic('success');
    } catch (e: any) {
      triggerHaptic('error');
      Alert.alert(
        'Tải lên chưa xong',
        done > 0 ? `Đã tải ${done}/${files.length} file. ${e?.message ?? ''}` : e?.message || 'Vui lòng thử lại.',
      );
    } finally {
      setUploading(null);
      load();
    }
  };

  const open = async (doc: PersonalDoc) => {
    triggerHaptic('light');
    if (PREVIEWABLE.has(doc.dinh_dang)) {
      setViewing(doc);
      return;
    }
    openOutside(doc);
  };

  const openOutside = async (doc: PersonalDoc) => {
    setBusy(true);
    try {
      await downloadAndOpen(personalDocFileEndpoint(doc.id), doc.ten_file);
    } catch (e: any) {
      Alert.alert('Không mở được file', e?.message || 'Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  };

  const askDelete = (doc: PersonalDoc) => {
    Alert.alert('Xoá tài liệu?', `"${doc.tieu_de}" sẽ bị xoá khỏi kho của bạn. Bản đã đưa vào cuộc họp vẫn giữ nguyên.`, [
      { text: 'Huỷ', style: 'cancel' },
      {
        text: 'Xoá',
        style: 'destructive',
        onPress: async () => {
          try {
            await deletePersonalDoc(doc.id);
            triggerHaptic('success');
            load();
          } catch (e: any) {
            Alert.alert('Không xoá được', e?.message || 'Vui lòng thử lại.');
          }
        },
      },
    ]);
  };

  const saveName = async () => {
    if (!renaming) return;
    const name = newName.trim();
    if (!name) return;
    setBusy(true);
    try {
      await renamePersonalDoc(renaming.id, name);
      triggerHaptic('success');
      setRenaming(null);
      load();
    } catch (e: any) {
      Alert.alert('Không đổi được tên', e?.message || 'Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  };

  const pct = limit > 0 ? Math.min(1, used / limit) : 0;

  return (
    <View style={s.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <AppHeader
        title="Tài liệu của tôi"
        subtitle="Kho riêng, chỉ bạn xem được"
        guide="my-documents"
        rightAction={
          <TouchableOpacity ref={guideTarget('my-documents.upload')} style={s.addBtn} onPress={upload} disabled={!!uploading} activeOpacity={0.8}>
            <Ionicons name="cloud-upload-outline" size={16} color="#FFFFFF" />
            <Text style={s.addText}>Tải lên</Text>
          </TouchableOpacity>
        }
      />

      <View style={s.top} ref={guideTarget('my-documents.search')} collapsable={false}>
        <View style={s.search}>
          <Ionicons name="search" size={16} color="#94A3B8" />
          <TextInput
            style={s.searchInput}
            placeholder="Tìm theo tên tài liệu hoặc tên file"
            placeholderTextColor="#94A3B8"
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
          />
          {!!query && (
            <TouchableOpacity onPress={() => setQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close-circle" size={16} color="#94A3B8" />
            </TouchableOpacity>
          )}
        </View>
        {limit > 0 && (
          <View style={s.quota}>
            <View style={s.quotaBar}>
              <View style={[s.quotaFill, { width: `${Math.max(2, pct * 100)}%` }, pct > 0.9 && { backgroundColor: '#DC2626' }]} />
            </View>
            <Text style={s.quotaText}>
              Đã dùng {formatBytes(used)} / {formatBytes(limit)}
            </Text>
          </View>
        )}
        {!!uploading && (
          <View style={s.uploading}>
            <ActivityIndicator size="small" color="#AD171C" />
            <Text style={s.uploadingText}>{uploading}</Text>
          </View>
        )}
      </View>

      {loading ? (
        <View style={s.center}>
          <ActivityIndicator size="large" color="#AD171C" />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(d) => String(d.id)}
          contentContainerStyle={s.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                load();
              }}
              colors={['#AD171C']}
            />
          }
          renderItem={({ item, index }) => {
            const ic = fileIcon(item.dinh_dang);
            return (
              <TouchableOpacity
                ref={index === 0 ? guideTarget('my-documents.list') : undefined}
                style={s.card}
                activeOpacity={0.75} onPress={() => open(item)} onLongPress={() => setMenuFor(item)}>
                <View style={[s.iconBox, { backgroundColor: `${ic.color}14` }]}>
                  <Ionicons name={ic.name} size={22} color={ic.color} />
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={s.title} numberOfLines={2}>
                    {item.tieu_de}
                  </Text>
                  <Text style={s.meta} numberOfLines={1}>
                    {item.dinh_dang.toUpperCase()} · {formatBytes(item.kich_thuoc)} · {shortDate(item.created_at)}
                  </Text>
                  {!!item.nguon_meeting_title && (
                    <View style={s.source}>
                      <Ionicons name="people-outline" size={12} color="#0369A1" />
                      <Text style={s.sourceText} numberOfLines={1}>
                        Từ cuộc họp: {item.nguon_meeting_title}
                      </Text>
                    </View>
                  )}
                </View>
                <TouchableOpacity
                  style={s.more}
                  onPress={() => {
                    triggerHaptic('light');
                    setMenuFor(item);
                  }}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Ionicons name="ellipsis-vertical" size={18} color="#64748B" />
                </TouchableOpacity>
              </TouchableOpacity>
            );
          }}
          ListEmptyComponent={
            <View style={s.empty}>
              <Ionicons name="folder-open-outline" size={52} color="#CBD5E1" />
              <Text style={s.emptyText}>
                {error ??
                  (query.trim()
                    ? 'Không có tài liệu nào khớp.'
                    : 'Kho của bạn chưa có tài liệu. Bấm "Tải lên" để thêm, hoặc lưu tài liệu từ một cuộc họp.')}
              </Text>
            </View>
          }
        />
      )}

      {/* Bảng thao tác của một tài liệu (Android chỉ cho 3 nút trong hộp thoại nên dùng bảng riêng) */}
      <Modal visible={!!menuFor} transparent animationType="fade" onRequestClose={() => setMenuFor(null)}>
        <Pressable style={s.backdrop} onPress={() => setMenuFor(null)}>
          <Pressable style={[s.sheet, { paddingBottom: 14 + insets.bottom }]}>
            <Text style={s.sheetTitle} numberOfLines={2}>
              {menuFor?.tieu_de}
            </Text>
            {(
              [
                ['eye-outline', 'Xem', () => menuFor && open(menuFor)],
                ['open-outline', 'Mở bằng ứng dụng khác', () => menuFor && openOutside(menuFor)],
                [
                  'create-outline',
                  'Đổi tên',
                  () => {
                    if (!menuFor) return;
                    setNewName(menuFor.tieu_de);
                    setRenaming(menuFor);
                  },
                ],
                ['trash-outline', 'Xoá khỏi kho', () => menuFor && askDelete(menuFor)],
              ] as [keyof typeof Ionicons.glyphMap, string, () => void][]
            ).map(([icon, label, act]) => (
              <TouchableOpacity
                key={label}
                style={s.sheetRow}
                onPress={() => {
                  setMenuFor(null);
                  act();
                }}
              >
                <Ionicons name={icon} size={20} color={icon === 'trash-outline' ? '#DC2626' : '#334155'} />
                <Text style={[s.sheetText, icon === 'trash-outline' && { color: '#DC2626' }]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Đổi tên */}
      <Modal visible={!!renaming} transparent animationType="fade" onRequestClose={() => setRenaming(null)}>
        <Pressable style={[s.backdrop, { justifyContent: 'center' }]} onPress={() => setRenaming(null)}>
          <Pressable style={s.dialog}>
            <Text style={s.dialogTitle}>Đổi tên tài liệu</Text>
            <TextInput style={s.input} value={newName} onChangeText={setNewName} maxLength={255} placeholder="Tên tài liệu" />
            <View style={s.dialogBtns}>
              <TouchableOpacity style={s.btnGhost} onPress={() => setRenaming(null)}>
                <Text style={s.btnGhostText}>Huỷ</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.btnMain, (!newName.trim() || busy) && { opacity: 0.5 }]} disabled={!newName.trim() || busy} onPress={saveName}>
                <Text style={s.btnMainText}>Lưu</Text>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {busy && !renaming && (
        <View style={s.busy} pointerEvents="none">
          <ActivityIndicator size="large" color="#FFFFFF" />
        </View>
      )}

      <PersonalDocViewer doc={viewing} onClose={() => setViewing(null)} />
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F1F5F9' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#AD171C',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
  },
  addText: { color: '#FFFFFF', fontWeight: '700', fontSize: rf(13) },
  top: { paddingHorizontal: 12, paddingTop: 10, gap: 8 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, paddingVertical: 9, fontSize: rf(14), color: '#0F172A' },
  quota: { gap: 4 },
  quotaBar: { height: 6, borderRadius: 3, backgroundColor: '#E2E8F0', overflow: 'hidden' },
  quotaFill: { height: 6, borderRadius: 3, backgroundColor: '#0891B2' },
  quotaText: { fontSize: rf(12), color: '#64748B' },
  uploading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  uploadingText: { fontSize: rf(13), color: '#AD171C', fontWeight: '600' },
  list: { padding: 12, paddingBottom: 40, gap: 10 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  iconBox: { width: 42, height: 42, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: rf(15), fontWeight: '700', color: '#0F172A' },
  meta: { fontSize: rf(12), color: '#64748B' },
  source: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    backgroundColor: '#E0F2FE',
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
    maxWidth: '100%',
  },
  sourceText: { fontSize: rf(11), color: '#0369A1', fontWeight: '600', flexShrink: 1 },
  more: { padding: 4 },
  empty: { alignItems: 'center', gap: 10, paddingTop: 70, paddingHorizontal: 28 },
  emptyText: { fontSize: rf(14), color: '#64748B', textAlign: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingTop: 16, paddingHorizontal: 8 },
  sheetTitle: { fontSize: rf(14), fontWeight: '700', color: '#0F172A', paddingHorizontal: 12, paddingBottom: 8 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 12, paddingVertical: 13 },
  sheetText: { fontSize: rf(15), color: '#334155' },
  dialog: { marginHorizontal: 24, backgroundColor: '#FFFFFF', borderRadius: 16, padding: 18, gap: 12 },
  dialogTitle: { fontSize: rf(16), fontWeight: '700', color: '#0F172A' },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: rf(14),
    color: '#0F172A',
  },
  dialogBtns: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  btnGhost: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 10 },
  btnGhostText: { color: '#475569', fontWeight: '600', fontSize: rf(14) },
  btnMain: { paddingHorizontal: 18, paddingVertical: 9, borderRadius: 10, backgroundColor: '#AD171C' },
  btnMainText: { color: '#FFFFFF', fontWeight: '700', fontSize: rf(14) },
  busy: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(15,23,42,0.25)', alignItems: 'center', justifyContent: 'center' },
});
