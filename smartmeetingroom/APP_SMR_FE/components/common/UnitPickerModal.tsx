import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import { getDonViList, updateMyProfile } from '@/services/userService';
import type { DonVi, User } from '@/types';
import { rf } from '@/utils/responsive';

interface Props {
  visible: boolean;
  currentId: number | null;
  onClose: () => void;
  onSaved: (user: User) => void;
}

/** Chọn đơn vị cho hồ sơ cá nhân — danh mục từ GET /don-vi, lưu bằng PATCH /auth/me. */
export function UnitPickerModal({ visible, currentId, onClose, onSaved }: Props) {
  const [units, setUnits] = useState<DonVi[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState<number | 'none' | null>(null);

  useEffect(() => {
    if (!visible) return;
    setLoading(true);
    getDonViList()
      .then((list) => setUnits(Array.isArray(list) ? list : []))
      .catch((e) => Alert.alert('Lỗi', e?.message || 'Không tải được danh sách đơn vị.'))
      .finally(() => setLoading(false));
  }, [visible]);

  const choose = async (id: number | null) => {
    setSaving(id ?? 'none');
    try {
      const user = await updateMyProfile({ don_vi_id: id });
      onSaved(user);
      onClose();
    } catch (e: any) {
      Alert.alert('Không lưu được', e?.message || 'Vui lòng thử lại.');
    } finally {
      setSaving(null);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={s.overlay}>
        <View style={s.sheet}>
          <View style={s.header}>
            <View>
              <Text style={s.title}>Đơn vị công tác</Text>
              <Text style={s.subtitle}>Dùng để mời cả đơn vị vào cuộc họp</Text>
            </View>
            <TouchableOpacity onPress={onClose}>
              <Ionicons name="close" size={22} color="#64748B" />
            </TouchableOpacity>
          </View>

          {loading ? (
            <ActivityIndicator size="small" color="#AD171C" style={{ marginVertical: 20 }} />
          ) : (
            <ScrollView style={{ maxHeight: 360 }}>
              <TouchableOpacity
                style={[s.row, currentId === null && s.rowActive]}
                onPress={() => choose(null)}
              >
                <Ionicons
                  name={currentId === null ? 'radio-button-on' : 'radio-button-off'}
                  size={18}
                  color={currentId === null ? '#AD171C' : '#94A3B8'}
                />
                <Text style={[s.rowText, currentId === null && s.rowTextActive]}>Không thuộc đơn vị nào</Text>
                {saving === 'none' && <ActivityIndicator size="small" color="#AD171C" />}
              </TouchableOpacity>
              {units.map((u) => {
                const active = currentId === u.id;
                return (
                  <TouchableOpacity
                    key={u.id}
                    style={[s.row, active && s.rowActive]}
                    onPress={() => choose(u.id)}
                    disabled={saving !== null}
                  >
                    <Ionicons
                      name={active ? 'radio-button-on' : 'radio-button-off'}
                      size={18}
                      color={active ? '#AD171C' : '#94A3B8'}
                    />
                    <Text style={[s.rowText, active && s.rowTextActive]}>{u.ten_don_vi}</Text>
                    {saving === u.id && <ActivityIndicator size="small" color="#AD171C" />}
                  </TouchableOpacity>
                );
              })}
              {!loading && units.length === 0 && (
                <Text style={s.empty}>Chưa có đơn vị nào trong danh mục.</Text>
              )}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.55)', justifyContent: 'center', padding: 20 },
  sheet: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 18 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  title: { fontSize: rf(17), fontWeight: '800', color: '#0F172A' },
  subtitle: { fontSize: rf(12.5), color: '#64748B', marginTop: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  rowActive: { backgroundColor: '#FDECEC' },
  rowText: { flex: 1, fontSize: rf(14), color: '#334155', fontWeight: '500' },
  rowTextActive: { color: '#AD171C', fontWeight: '700' },
  empty: { textAlign: 'center', color: '#94A3B8', fontSize: rf(13), marginVertical: 12 },
});
