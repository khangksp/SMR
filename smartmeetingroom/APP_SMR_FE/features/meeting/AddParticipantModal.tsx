import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { addParticipant } from '@/services/participantService';
import { getDonViList, inviteUserByEmail, listUsersByDonVi, searchUsers } from '@/services/userService';
import type { DonVi, MeetingParticipant, ParticipantRole, User } from '@/types';

import { styles } from './styles';

const ROLE_OPTIONS: { value: ParticipantRole; label: string; chairOnly?: boolean }[] = [
  { value: 'THANH_VIEN', label: 'Thành viên' },
  { value: 'DON_VI_THAM_VAN', label: 'Đơn vị tham vấn' },
  // Không có Thư ký/Chủ trì: mỗi cuộc họp đúng một người mỗi vai — Chủ trì "Giao vai" ở tab Thành viên.
];

interface Props {
  visible: boolean;
  meetingId: number;
  participants: MeetingParticipant[];
  onClose: () => void;
  onAdded: () => void;
}

/**
 * Thêm người tham dự: tìm theo tên/email trong hệ thống, hoặc mời email chưa từng đăng nhập
 * (BE tạo sẵn tài khoản — người đó đăng nhập Google lần đầu là thấy cuộc họp). Chọn 1 vai trò;
 * người đã có trong cuộc họp thì được cộng thêm vai trò.
 * "Cả đơn vị": chọn một đơn vị → mời hết người thuộc đơn vị chưa có trong cuộc họp (khách luôn là Thành viên).
 */
export function AddParticipantModal({ visible, meetingId, participants, onClose, onAdded }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<User[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<User | null>(null);
  const [role, setRole] = useState<ParticipantRole>('THANH_VIEN');
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState<'person' | 'unit'>('person');
  const [units, setUnits] = useState<DonVi[] | null>(null);
  const [unit, setUnit] = useState<DonVi | null>(null);
  const [members, setMembers] = useState<User[] | null>(null);
  const [loadingMembers, setLoadingMembers] = useState(false);

  useEffect(() => {
    if (!visible) {
      setQuery('');
      setResults([]);
      setSelected(null);
      setRole('THANH_VIEN');
      setMode('person');
      setUnit(null);
      setMembers(null);
      return;
    }
  }, [visible]);

  // danh mục đơn vị: tải một lần khi mở chế độ "Cả đơn vị"
  useEffect(() => {
    if (!visible || mode !== 'unit' || units) return;
    getDonViList()
      .then((list) => setUnits(Array.isArray(list) ? list : []))
      .catch(() => setUnits([]));
  }, [visible, mode, units]);

  const pickUnit = async (d: DonVi) => {
    setUnit(d);
    setMembers(null);
    setLoadingMembers(true);
    try {
      const list = await listUsersByDonVi(d.id);
      setMembers(Array.isArray(list) ? list : []);
    } catch {
      setMembers([]);
    } finally {
      setLoadingMembers(false);
    }
  };

  // debounce tìm kiếm
  useEffect(() => {
    if (!visible) return;
    const q = query.trim();
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const users = await searchUsers(q, 20);
        setResults(Array.isArray(users) ? users : []);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [query, visible]);

  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(query.trim());
  const alreadyIn = (userId: number) => participants.find((p) => p.user_id === userId);

  const handleAdd = async (user: User) => {
    setSaving(true);
    try {
      await addParticipant(meetingId, user.id, role);
      onAdded();
      onClose();
    } catch (e: any) {
      Alert.alert('Không thêm được', e.message || 'Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  };

  const newMembers = (members ?? []).filter((u) => !participants.some((p) => p.user_id === u.id));

  const handleAddUnit = async () => {
    if (!unit || newMembers.length === 0) return;
    setSaving(true);
    try {
      const settled = await Promise.allSettled(
        newMembers.map((u) => addParticipant(meetingId, u.id, u.is_guest ? 'THANH_VIEN' : role)),
      );
      const failed = settled.filter((r) => r.status === 'rejected').length;
      onAdded();
      if (failed) {
        Alert.alert(
          'Thêm chưa đủ',
          `Đã thêm ${newMembers.length - failed}/${newMembers.length} người của ${unit.ten_don_vi}. Kiểm tra lại danh sách rồi thử thêm những người còn thiếu.`,
        );
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleInvite = async () => {
    setSaving(true);
    try {
      const user = await inviteUserByEmail(query.trim().toLowerCase());
      await addParticipant(meetingId, user.id, role);
      onAdded();
      onClose();
    } catch (e: any) {
      Alert.alert('Không mời được', e.message || 'Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <View style={styles.modalHeader}>
            <View>
              <Text style={styles.modalTitle}>Thêm người tham dự</Text>
              <Text style={styles.modalSubtitle}>
                {mode === 'unit' ? 'Mời mọi người thuộc một đơn vị' : 'Tìm trong hệ thống hoặc mời bằng email'}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose}>
              <Ionicons name="close" size={22} color="#64748B" />
            </TouchableOpacity>
          </View>

          <View style={[styles.seatChipWrap, { marginBottom: 4 }]}>
            {(
              [
                ['person', 'Từng người', 'person-outline'],
                ['unit', 'Cả đơn vị', 'business-outline'],
              ] as const
            ).map(([value, label, icon]) => {
              const active = mode === value;
              return (
                <TouchableOpacity
                  key={value}
                  style={[styles.seatChip, { flexDirection: 'row', alignItems: 'center', gap: 4 }, active && styles.seatChipActive]}
                  onPress={() => setMode(value)}
                >
                  <Ionicons name={icon} size={13} color={active ? '#FFFFFF' : '#475569'} />
                  <Text style={[styles.seatChipText, active && { color: '#FFFFFF' }]}>{label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={styles.modalFieldLabel}>1. Vai trò</Text>
          <View style={styles.seatChipWrap}>
            {ROLE_OPTIONS.map((r) => {
              const active = role === r.value;
              return (
                <TouchableOpacity
                  key={r.value}
                  style={[styles.seatChip, active && styles.seatChipActive]}
                  onPress={() => setRole(r.value)}
                >
                  <Text style={[styles.seatChipText, active && { color: '#FFFFFF' }]}>{r.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {mode === 'unit' ? (
            <>
              <Text style={[styles.modalFieldLabel, { marginTop: 12 }]}>2. Chọn đơn vị</Text>
              <ScrollView style={{ maxHeight: 240 }} keyboardShouldPersistTaps="handled">
                {!units && <ActivityIndicator size="small" color="#AD171C" style={{ marginVertical: 8 }} />}
                {units?.length === 0 && (
                  <Text style={[styles.delegateUnit, { textAlign: 'center', marginVertical: 8 }]}>Chưa có đơn vị nào.</Text>
                )}
                {units?.map((d) => {
                  const active = unit?.id === d.id;
                  return (
                    <TouchableOpacity
                      key={d.id}
                      style={[styles.delegateItem, active && styles.delegateItemActive]}
                      onPress={() => pickUnit(d)}
                    >
                      <Ionicons
                        name={active ? 'radio-button-on' : 'radio-button-off'}
                        size={18}
                        color={active ? '#AD171C' : '#94A3B8'}
                      />
                      <Text
                        style={[styles.delegateName, { flex: 1, marginLeft: 8 }, active && { color: '#AD171C', fontWeight: '700' }]}
                      >
                        {d.ten_don_vi}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              {unit && (
                <Text style={[styles.delegateUnit, { marginTop: 8 }]}>
                  {loadingMembers || !members
                    ? 'Đang lấy danh sách người…'
                    : members.length === 0
                      ? `${unit.ten_don_vi} chưa có ai gắn vào đơn vị này.`
                      : `${members.length} người thuộc đơn vị` +
                        (members.length > newMembers.length
                          ? `, ${members.length - newMembers.length} người đã trong cuộc họp`
                          : '') +
                        (newMembers.some((u) => u.is_guest) ? ' · tài khoản khách luôn là Thành viên' : '')}
                </Text>
              )}
              <View style={styles.modalBtnRow}>
                <TouchableOpacity style={styles.btnModalCancel} onPress={onClose}>
                  <Text style={styles.btnModalCancelText}>Hủy</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.btnModalSubmit, newMembers.length === 0 && { opacity: 0.5 }]}
                  onPress={handleAddUnit}
                  disabled={saving || newMembers.length === 0}
                >
                  {saving ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <Text style={styles.btnModalSubmitText}>
                      {newMembers.length ? `Thêm ${newMembers.length} người` : 'Thêm'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </>
          ) : (
          <>
          <Text style={[styles.modalFieldLabel, { marginTop: 12 }]}>2. Tìm người (tên hoặc email)</Text>
          <TextInput
            style={styles.modalSingleInput}
            placeholder="VD: Nguyễn Văn A hoặc a@bdu.edu.vn"
            placeholderTextColor="#94A3B8"
            autoCapitalize="none"
            keyboardType="email-address"
            value={query}
            onChangeText={(t) => {
              setQuery(t);
              setSelected(null);
            }}
          />

          <ScrollView style={{ maxHeight: 220, marginTop: 8 }} keyboardShouldPersistTaps="handled">
            {searching && <ActivityIndicator size="small" color="#AD171C" style={{ marginVertical: 8 }} />}
            {results.map((u) => {
              const existing = alreadyIn(u.id);
              const active = selected?.id === u.id;
              return (
                <TouchableOpacity
                  key={u.id}
                  style={[styles.delegateItem, active && styles.delegateItemActive]}
                  onPress={() => setSelected(u)}
                >
                  <Ionicons
                    name={active ? 'radio-button-on' : 'radio-button-off'}
                    size={18}
                    color={active ? '#AD171C' : '#94A3B8'}
                  />
                  <View style={{ flex: 1, marginLeft: 8 }}>
                    <Text style={[styles.delegateName, active && { color: '#AD171C', fontWeight: '700' }]}>
                      {u.ho_va_ten}
                      {u.is_guest ? ' (khách)' : ''}
                      {existing ? ' — đã trong cuộc họp' : ''}
                    </Text>
                    <Text style={styles.delegateUnit}>
                      {u.email}
                      {u.don_vi?.ten_don_vi ? ` · ${u.don_vi.ten_don_vi}` : ''}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
            {!searching && results.length === 0 && query.trim() ? (
              <Text style={[styles.delegateUnit, { textAlign: 'center', marginVertical: 8 }]}>
                {isEmail
                  ? 'Email chưa có trong hệ thống — bấm "Mời qua email" bên dưới.'
                  : 'Không tìm thấy người phù hợp.'}
              </Text>
            ) : null}
          </ScrollView>

          <View style={styles.modalBtnRow}>
            <TouchableOpacity style={styles.btnModalCancel} onPress={onClose}>
              <Text style={styles.btnModalCancelText}>Hủy</Text>
            </TouchableOpacity>
            {selected ? (
              <TouchableOpacity
                style={styles.btnModalSubmit}
                onPress={() => handleAdd(selected)}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.btnModalSubmitText}>Thêm</Text>
                )}
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[styles.btnModalSubmit, !isEmail && { opacity: 0.5 }]}
                onPress={handleInvite}
                disabled={saving || !isEmail}
              >
                {saving ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.btnModalSubmitText}>Mời qua email</Text>
                )}
              </TouchableOpacity>
            )}
          </View>
          </>
          )}
        </View>
      </View>
    </Modal>
  );
}
