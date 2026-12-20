import React, { useState } from 'react';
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

import {
  agendaItemFileEndpoint,
  createAgendaItem,
  deleteAgendaItem,
  updateAgendaItem,
  type AgendaItemPayload,
} from '@/services/agendaService';
import type { AgendaItem } from '@/types';
import { displayFilename, pickFile, type PickedFile } from '@/utils/files';

import { useFileActions } from '../hooks/useFileActions';
import { useMeetingDetailContext } from '../MeetingContext';
import { styles } from '../styles';

interface AgendaForm {
  tieu_de: string;
  mo_ta: string;
  thoi_luong_phut: string;
  thu_tu: string;
  nguoi_trinh_bay_user_id: number | null;
  file: PickedFile | null;
}

const emptyForm = (nextOrder: number): AgendaForm => ({
  tieu_de: '',
  mo_ta: '',
  thoi_luong_phut: '',
  thu_tu: String(nextOrder),
  nguoi_trinh_bay_user_id: null,
  file: null,
});

/** Tab AGENDA — danh sách chương trình họp; Thư ký thêm/sửa/xoá (kèm file), mọi người mở file đính kèm. */
export function AgendaTab() {
  const ctx = useMeetingDetailContext();
  const { agendaItems, participants, isSecretary, meetingId, triggerHaptic, loadMeetingData } = ctx;
  const { openFile, busyEndpoint } = useFileActions();

  const [editing, setEditing] = useState<{ mode: 'create' | 'edit'; item?: AgendaItem } | null>(null);
  const [form, setForm] = useState<AgendaForm>(emptyForm(1));
  const [saving, setSaving] = useState(false);

  const sorted = [...agendaItems].sort((a, b) => a.thu_tu - b.thu_tu);

  const openCreate = () => {
    triggerHaptic('light');
    setForm(emptyForm(sorted.length + 1));
    setEditing({ mode: 'create' });
  };
  const openEdit = (item: AgendaItem) => {
    triggerHaptic('light');
    setForm({
      tieu_de: item.tieu_de,
      mo_ta: item.mo_ta || '',
      thoi_luong_phut: item.thoi_luong_phut ? String(item.thoi_luong_phut) : '',
      thu_tu: String(item.thu_tu),
      nguoi_trinh_bay_user_id: item.nguoi_trinh_bay_user_id ?? null,
      file: null,
    });
    setEditing({ mode: 'edit', item });
  };

  const handlePick = async () => {
    try {
      const files = await pickFile();
      if (files?.[0]) setForm((f) => ({ ...f, file: files[0] }));
    } catch (e: any) {
      Alert.alert('Không chọn được file', e?.message || 'Vui lòng thử lại.');
    }
  };

  const handleSave = async () => {
    if (!form.tieu_de.trim()) {
      Alert.alert('Thiếu thông tin', 'Vui lòng nhập tiêu đề mục chương trình.');
      return;
    }
    const payload: AgendaItemPayload = {
      tieu_de: form.tieu_de.trim(),
      mo_ta: form.mo_ta.trim() || undefined,
      thu_tu: parseInt(form.thu_tu, 10) || sorted.length + 1,
      thoi_luong_phut: form.thoi_luong_phut ? parseInt(form.thoi_luong_phut, 10) : null,
      nguoi_trinh_bay_user_id: form.nguoi_trinh_bay_user_id,
      file: form.file,
    };
    setSaving(true);
    try {
      if (editing?.mode === 'edit' && editing.item) {
        await updateAgendaItem(meetingId, editing.item.id, payload);
      } else {
        await createAgendaItem(meetingId, payload);
      }
      triggerHaptic('success');
      setEditing(null);
      loadMeetingData(false);
    } catch (e: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi', e.message || 'Không lưu được mục chương trình.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (item: AgendaItem) => {
    triggerHaptic('medium');
    Alert.alert('Xoá mục chương trình?', `"${item.tieu_de}" sẽ bị xoá khỏi chương trình họp.`, [
      { text: 'Đóng', style: 'cancel' },
      {
        text: 'Xoá',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteAgendaItem(meetingId, item.id);
            triggerHaptic('success');
            loadMeetingData(false);
          } catch (e: any) {
            Alert.alert('Lỗi', e.message || 'Không xoá được.');
          }
        },
      },
    ]);
  };

  return (
    <View style={styles.tabSection}>
      {isSecretary && (
        <View style={styles.tabToolbar}>
          <TouchableOpacity style={styles.btnTabPrimary} onPress={openCreate} activeOpacity={0.8}>
            <Ionicons name="add" size={16} color="#FFFFFF" />
            <Text style={styles.btnTabPrimaryText}>Thêm mục</Text>
          </TouchableOpacity>
        </View>
      )}

      {sorted.length === 0 ? (
        <View style={styles.emptyTabBox}>
          <Ionicons name="document-text-outline" size={40} color="#CBD5E1" />
          <Text style={styles.emptyTabText}>Chưa có mục chương trình nào được tạo.</Text>
        </View>
      ) : (
        sorted.map((item) => {
          const fileEndpoint = agendaItemFileEndpoint(meetingId, item.id);
          return (
            <View key={item.id} style={styles.agendaCard}>
              <View style={styles.agendaOrderBox}>
                <Text style={styles.agendaOrderText}>{item.thu_tu}</Text>
              </View>

              <View style={styles.agendaContent}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                  <Text style={[styles.agendaTitle, { flex: 1 }]}>{item.tieu_de}</Text>
                  {isSecretary && (
                    <View style={{ flexDirection: 'row', gap: 4 }}>
                      <TouchableOpacity
                        onPress={() => openEdit(item)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons name="create-outline" size={18} color="#64748B" />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => handleDelete(item)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons name="trash-outline" size={18} color="#DC2626" />
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
                {item.mo_ta ? <Text style={styles.agendaDesc}>{item.mo_ta}</Text> : null}
                <View style={styles.agendaFooter}>
                  {item.thoi_luong_phut ? (
                    <View style={styles.agendaMeta}>
                      <Ionicons name="hourglass-outline" size={13} color="#64748B" />
                      <Text style={styles.agendaMetaText}>{item.thoi_luong_phut} phút</Text>
                    </View>
                  ) : null}
                  {item.nguoi_trinh_bay?.ho_va_ten ? (
                    <View style={styles.agendaMeta}>
                      <Ionicons name="person-circle-outline" size={13} color="#64748B" />
                      <Text style={styles.agendaMetaText}>{item.nguoi_trinh_bay.ho_va_ten}</Text>
                    </View>
                  ) : null}
                </View>
                {item.file_path ? (
                  <View style={styles.fileRow}>
                    <Ionicons name="attach-outline" size={14} color="#64748B" />
                    <Text style={styles.fileRowText} numberOfLines={1}>
                      {displayFilename(item.file_path)}
                    </Text>
                    <TouchableOpacity
                      style={styles.fileOpenBtn}
                      onPress={() => openFile(fileEndpoint, displayFilename(item.file_path))}
                      disabled={busyEndpoint === fileEndpoint}
                    >
                      {busyEndpoint === fileEndpoint ? (
                        <ActivityIndicator size="small" color="#AD171C" />
                      ) : (
                        <Ionicons name="open-outline" size={13} color="#AD171C" />
                      )}
                      <Text style={styles.fileOpenBtnText}>Mở</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
              </View>
            </View>
          );
        })
      )}

      {/* Modal thêm/sửa mục chương trình */}
      <Modal visible={!!editing} transparent animationType="fade" onRequestClose={() => setEditing(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>
                  {editing?.mode === 'edit' ? 'Sửa mục chương trình' : 'Thêm mục chương trình'}
                </Text>
                <Text style={styles.modalSubtitle}>Nội dung sẽ hiển thị cho toàn bộ người tham dự</Text>
              </View>
              <TouchableOpacity onPress={() => setEditing(null)}>
                <Ionicons name="close" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 420 }} keyboardShouldPersistTaps="handled">
              <Text style={styles.modalFieldLabel}>Tiêu đề (*)</Text>
              <TextInput
                style={styles.modalSingleInput}
                placeholder="VD: Báo cáo kết quả quý III"
                placeholderTextColor="#94A3B8"
                value={form.tieu_de}
                onChangeText={(t) => setForm((f) => ({ ...f, tieu_de: t }))}
              />

              <Text style={[styles.modalFieldLabel, { marginTop: 12 }]}>Mô tả</Text>
              <TextInput
                style={[styles.modalSingleInput, { minHeight: 70, textAlignVertical: 'top' }]}
                placeholder="Nội dung, yêu cầu chuẩn bị..."
                placeholderTextColor="#94A3B8"
                multiline
                value={form.mo_ta}
                onChangeText={(t) => setForm((f) => ({ ...f, mo_ta: t }))}
              />

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalFieldLabel}>Thứ tự</Text>
                  <TextInput
                    style={styles.modalSingleInput}
                    keyboardType="number-pad"
                    value={form.thu_tu}
                    onChangeText={(t) => setForm((f) => ({ ...f, thu_tu: t.replace(/[^0-9]/g, '') }))}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalFieldLabel}>Thời lượng (phút)</Text>
                  <TextInput
                    style={styles.modalSingleInput}
                    keyboardType="number-pad"
                    placeholder="VD: 15"
                    placeholderTextColor="#94A3B8"
                    value={form.thoi_luong_phut}
                    onChangeText={(t) =>
                      setForm((f) => ({ ...f, thoi_luong_phut: t.replace(/[^0-9]/g, '') }))
                    }
                  />
                </View>
              </View>

              <Text style={[styles.modalFieldLabel, { marginTop: 12 }]}>Người trình bày</Text>
              <View style={styles.seatChipWrap}>
                <TouchableOpacity
                  style={[styles.seatChip, form.nguoi_trinh_bay_user_id === null && styles.seatChipActive]}
                  onPress={() => setForm((f) => ({ ...f, nguoi_trinh_bay_user_id: null }))}
                >
                  <Text
                    style={[
                      styles.seatChipText,
                      form.nguoi_trinh_bay_user_id === null && { color: '#FFFFFF' },
                    ]}
                  >
                    Không chọn
                  </Text>
                </TouchableOpacity>
                {participants.map((p) => {
                  const active = form.nguoi_trinh_bay_user_id === p.user_id;
                  return (
                    <TouchableOpacity
                      key={p.id}
                      style={[styles.seatChip, active && styles.seatChipActive]}
                      onPress={() => setForm((f) => ({ ...f, nguoi_trinh_bay_user_id: p.user_id }))}
                    >
                      <Text style={[styles.seatChipText, active && { color: '#FFFFFF' }]} numberOfLines={1}>
                        {p.user?.ho_va_ten || `User #${p.user_id}`}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                style={[styles.attachRow, { marginTop: 14 }]}
                onPress={handlePick}
                activeOpacity={0.7}
              >
                <Ionicons name={form.file ? 'document-attach' : 'attach-outline'} size={18} color="#AD171C" />
                <Text style={styles.attachText} numberOfLines={1}>
                  {form.file
                    ? form.file.name
                    : editing?.item?.file_path
                      ? `Đang có: ${displayFilename(editing.item.file_path)} — chọn để thay`
                      : 'Đính kèm file (tuỳ chọn)'}
                </Text>
                {form.file ? (
                  <TouchableOpacity onPress={() => setForm((f) => ({ ...f, file: null }))}>
                    <Ionicons name="close-circle" size={18} color="#94A3B8" />
                  </TouchableOpacity>
                ) : null}
              </TouchableOpacity>
            </ScrollView>

            <View style={styles.modalBtnRow}>
              <TouchableOpacity style={styles.btnModalCancel} onPress={() => setEditing(null)}>
                <Text style={styles.btnModalCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.btnModalSubmit} onPress={handleSave} disabled={saving}>
                {saving ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.btnModalSubmitText}>{editing?.mode === 'edit' ? 'Lưu' : 'Thêm'}</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
