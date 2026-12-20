import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fileIcon, shortDate } from '@/components/document/personalDocUi';
import { PersonalDoc, formatBytes, getPersonalDocs } from '@/services/personalDocService';
import { rf } from '@/utils/responsive';

/**
 * Thư ký chọn tài liệu trong kho cá nhân để đưa vào cuộc họp (như nút "Từ kho của tôi" trên web). Chọn được nhiều
 * tài liệu một lượt; `onPick` lo việc gửi lên máy chủ.
 */
export function PersonalDocPickerModal({
  visible,
  onClose,
  onPick,
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (docs: PersonalDoc[]) => Promise<void> | void;
}) {
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<PersonalDoc[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setItems(null);
    setError(null);
    setPicked(new Set());
    setQuery('');
    getPersonalDocs()
      .then((r) => setItems(r.items))
      .catch((e) => setError(e?.message || 'Không tải được kho tài liệu.'));
  }, [visible]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!items || !q) return items ?? [];
    return items.filter((d) => d.tieu_de.toLowerCase().includes(q) || d.ten_file.toLowerCase().includes(q));
  }, [items, query]);

  const toggle = (id: number) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const submit = async () => {
    if (!items || !picked.size) return;
    setSending(true);
    try {
      await onPick(items.filter((d) => picked.has(d.id)));
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose}>
        <Pressable style={[s.sheet, { paddingBottom: 12 + insets.bottom }]}>
          <View style={s.head}>
            <Text style={s.title}>Đưa tài liệu từ kho của tôi</Text>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close" size={22} color="#475569" />
            </TouchableOpacity>
          </View>
          <Text style={s.hint}>Máy chủ chép file sang cuộc họp, tài liệu vào vòng duyệt như khi tải lên.</Text>

          <View style={s.search}>
            <Ionicons name="search" size={16} color="#94A3B8" />
            <TextInput
              style={s.searchInput}
              placeholder="Tìm trong kho"
              placeholderTextColor="#94A3B8"
              value={query}
              onChangeText={setQuery}
            />
          </View>

          {!items && !error ? (
            <View style={s.center}>
              <ActivityIndicator color="#AD171C" />
            </View>
          ) : (
            <FlatList
              style={{ maxHeight: 380 }}
              data={shown}
              keyExtractor={(d) => String(d.id)}
              contentContainerStyle={{ paddingVertical: 6, gap: 6 }}
              renderItem={({ item }) => {
                const on = picked.has(item.id);
                const ic = fileIcon(item.dinh_dang);
                return (
                  <TouchableOpacity style={[s.row, on && s.rowOn]} onPress={() => toggle(item.id)} activeOpacity={0.75}>
                    <Ionicons name={on ? 'checkbox' : 'square-outline'} size={20} color={on ? '#AD171C' : '#94A3B8'} />
                    <Ionicons name={ic.name} size={20} color={ic.color} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.rowTitle} numberOfLines={1}>
                        {item.tieu_de}
                      </Text>
                      <Text style={s.rowMeta} numberOfLines={1}>
                        {item.dinh_dang.toUpperCase()} · {formatBytes(item.kich_thuoc)} · {shortDate(item.created_at)}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              }}
              ListEmptyComponent={
                <Text style={s.empty}>
                  {error ?? (query.trim() ? 'Không có tài liệu nào khớp.' : 'Kho của bạn chưa có tài liệu. Vào Hồ sơ → Tài liệu của tôi để tải lên.')}
                </Text>
              }
            />
          )}

          <TouchableOpacity
            style={[s.btn, (!picked.size || sending) && { opacity: 0.5 }]}
            disabled={!picked.size || sending}
            onPress={submit}
            activeOpacity={0.8}
          >
            {sending ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Ionicons name="add-circle-outline" size={18} color="#FFFFFF" />}
            <Text style={s.btnText}>{picked.size ? `Đưa ${picked.size} tài liệu vào cuộc họp` : 'Chọn tài liệu'}</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingTop: 16, paddingHorizontal: 14, gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: rf(16), fontWeight: '700', color: '#0F172A' },
  hint: { fontSize: rf(12), color: '#64748B' },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, paddingVertical: 8, fontSize: rf(14), color: '#0F172A' },
  center: { paddingVertical: 30, alignItems: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  rowOn: { borderColor: '#AD171C', backgroundColor: '#FEF2F2' },
  rowTitle: { fontSize: rf(14), fontWeight: '600', color: '#0F172A' },
  rowMeta: { fontSize: rf(12), color: '#64748B', marginTop: 1 },
  empty: { textAlign: 'center', color: '#64748B', fontSize: rf(13), paddingVertical: 24, paddingHorizontal: 12 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#AD171C',
    borderRadius: 12,
    paddingVertical: 12,
    marginTop: 4,
  },
  btnText: { color: '#FFFFFF', fontWeight: '700', fontSize: rf(14) },
});
