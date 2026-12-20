import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StatusBar,
  ActivityIndicator,
  Alert,
  Platform,
  RefreshControl,
  TextInput,
  Modal,
  FlatList,
} from 'react-native';
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { AppHeader } from '@/components/common/AppHeader';
import { 
  getRooms, 
  createRoom, 
  updateRoom, 
  deleteRoom 
} from '@/services/roomService';
import { getProfileBackend } from '@/utils/auth';
import { Room, RoomStatus } from '@/types';
import { getRoomStatusBadge } from '@/utils/room';
import { rf } from '@/utils/responsive';
import { triggerHaptic } from '@/utils/haptics';

export default function RoomsScreen() {
  const router = useRouter();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Modal thêm/sửa phòng họp
  const [isRoomModalVisible, setIsRoomModalVisible] = useState(false);
  const [editingRoom, setEditingRoom] = useState<Room | null>(null);
  const [tenPhong, setTenPhong] = useState('');
  const [sucChua, setSucChua] = useState('');
  const [viTri, setViTri] = useState('');
  const [trangThai, setTrangThai] = useState<RoomStatus>('SAN_SANG');
  const [ghiChu, setGhiChu] = useState('');


  const loadRoomsData = useCallback(async (showLoading = true) => {
    if (showLoading) setIsLoading(true);
    setErrorMsg(null);

    try {
      const data = await getRooms();
      setRooms(Array.isArray(data) ? data : []);
    } catch (err: any) {
      console.error('[RoomsScreen] Lỗi tải danh sách phòng:', err.message);
      setErrorMsg(err.message || 'Không thể tải danh sách phòng họp.');
      setRooms([]);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadRoomsData();
  }, [loadRoomsData]);

  // Người không có quyền chỉ xem danh sách, không thấy các nút server sẽ từ chối.
  const [canManage, setCanManage] = useState(false);
  useEffect(() => {
    getProfileBackend()
      .then((u) => setCanManage(!!u?.can_manage_rooms))
      .catch(() => setCanManage(false));
  }, []);

  const onRefresh = () => {
    setIsRefreshing(true);
    triggerHaptic('light');
    loadRoomsData(false);
  };

  const handleOpenAddModal = () => {
    triggerHaptic('light');
    setEditingRoom(null);
    setTenPhong('');
    setSucChua('20');
    setViTri('');
    setTrangThai('SAN_SANG');
    setGhiChu('');
    setIsRoomModalVisible(true);
  };

  const handleOpenEditModal = (room: Room) => {
    triggerHaptic('light');
    setEditingRoom(room);
    setTenPhong(room.ten_phong || '');
    setSucChua(room.suc_chua ? String(room.suc_chua) : '');
    setViTri(room.vi_tri || '');
    setTrangThai((room.trang_thai as RoomStatus) || 'SAN_SANG');
    setGhiChu(room.ghi_chu || '');
    setIsRoomModalVisible(true);
  };

  const handleSaveRoom = async () => {
    if (!tenPhong.trim()) {
      Alert.alert('Thông báo', 'Vui lòng nhập tên phòng họp.');
      return;
    }
    const cap = parseInt(sucChua, 10);
    if (isNaN(cap) || cap <= 0) {
      Alert.alert('Thông báo', 'Vui lòng nhập sức chứa hợp lệ (số nguyên dương).');
      return;
    }
    if (!viTri.trim()) {
      Alert.alert('Thông báo', 'Vui lòng nhập vị trí phòng họp.');
      return;
    }

    setIsActionLoading(true);
    try {
      if (editingRoom) {
        // Cập nhật
        await updateRoom(editingRoom.id, {
          ten_phong: tenPhong.trim(),
          suc_chua: cap,
          vi_tri: viTri.trim(),
          trang_thai: trangThai,
          ghi_chu: ghiChu.trim() || undefined,
        });
        triggerHaptic('success');
        Alert.alert('Thành công', 'Đã cập nhật thông tin phòng họp.');
      } else {
        // Thêm mới
        await createRoom({
          ten_phong: tenPhong.trim(),
          suc_chua: cap,
          vi_tri: viTri.trim(),
          trang_thai: trangThai,
          ghi_chu: ghiChu.trim() || undefined,
        });
        triggerHaptic('success');
        Alert.alert('Thành công', 'Đã thêm phòng họp mới vào hệ thống.');
      }
      setIsRoomModalVisible(false);
      loadRoomsData(false);
    } catch (err: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi', err.message || 'Không thể lưu thông tin phòng họp.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleDeleteRoom = (room: Room) => {
    triggerHaptic('medium');
    Alert.alert(
      'Xóa phòng họp',
      `Bạn có chắc chắn muốn xóa "${room.ten_phong}" khỏi danh sách hệ thống?`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Xóa',
          style: 'destructive',
          onPress: async () => {
            setIsActionLoading(true);
            try {
              await deleteRoom(room.id);
              triggerHaptic('success');
              Alert.alert('Thành công', 'Đã xóa phòng họp.');
              loadRoomsData(false);
            } catch (e: any) {
              triggerHaptic('error');
              Alert.alert('Lỗi', e.message || 'Không thể xóa phòng họp.');
            } finally {
              setIsActionLoading(false);
            }
          },
        },
      ]
    );
  };

  const filteredRooms = rooms.filter((r) => {
    if (statusFilter !== 'ALL' && r.trang_thai !== statusFilter) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const matchName = r.ten_phong?.toLowerCase().includes(q);
      const matchPos = r.vi_tri?.toLowerCase().includes(q);
      return matchName || matchPos;
    }
    return true;
  });

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <AppHeader
        showBack={false}
        title="Danh mục Phòng họp"
        rightAction={
          canManage ? (
            <TouchableOpacity
              style={styles.btnAddRoomHeader}
              onPress={handleOpenAddModal}
              activeOpacity={0.8}
            >
              <Ionicons name="add" size={16} color="#FFFFFF" />
              <Text style={styles.btnAddRoomHeaderText}>Thêm phòng</Text>
            </TouchableOpacity>
          ) : undefined
        }
      />

      <View style={styles.searchSection}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color="#94A3B8" />
          <TextInput
            style={styles.searchInput}
            placeholder="Tìm theo tên phòng, vị trí..."
            placeholderTextColor="#94A3B8"
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <Ionicons name="close-circle" size={16} color="#94A3B8" />
            </TouchableOpacity>
          )}
        </View>

        {/* Lọc trạng thái */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
          <TouchableOpacity
            style={[styles.filterChip, statusFilter === 'ALL' && styles.filterChipActive]}
            onPress={() => setStatusFilter('ALL')}
          >
            <Text style={[styles.filterChipText, statusFilter === 'ALL' && styles.filterChipTextActive]}>
              Tất cả ({rooms.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterChip, statusFilter === 'SAN_SANG' && styles.filterChipActive]}
            onPress={() => setStatusFilter('SAN_SANG')}
          >
            <View style={[styles.filterDot, { backgroundColor: '#22C55E' }]} />
            <Text style={[styles.filterChipText, statusFilter === 'SAN_SANG' && styles.filterChipTextActive]}>
              Sẵn sàng ({rooms.filter(r => r.trang_thai === 'SAN_SANG').length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterChip, statusFilter === 'DANG_SU_DUNG' && styles.filterChipActive]}
            onPress={() => setStatusFilter('DANG_SU_DUNG')}
          >
            <View style={[styles.filterDot, { backgroundColor: '#EF4444' }]} />
            <Text style={[styles.filterChipText, statusFilter === 'DANG_SU_DUNG' && styles.filterChipTextActive]}>
              Đang họp ({rooms.filter(r => r.trang_thai === 'DANG_SU_DUNG').length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterChip, statusFilter === 'BAO_TRI' && styles.filterChipActive]}
            onPress={() => setStatusFilter('BAO_TRI')}
          >
            <View style={[styles.filterDot, { backgroundColor: '#F59E0B' }]} />
            <Text style={[styles.filterChipText, statusFilter === 'BAO_TRI' && styles.filterChipTextActive]}>
              Bảo trì ({rooms.filter(r => r.trang_thai === 'BAO_TRI').length})
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </View>

      {isLoading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#1E293B" />
          <Text style={styles.loadingText}>Đang tải danh sách phòng họp...</Text>
        </View>
      ) : errorMsg ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="alert-circle-outline" size={48} color="#EF4444" />
          <Text style={styles.emptyTitle}>Lỗi tải dữ liệu</Text>
          <Text style={styles.emptySubtitle}>{errorMsg}</Text>
          <TouchableOpacity style={styles.btnRetry} onPress={() => loadRoomsData(true)}>
            <Text style={styles.btnRetryText}>Thử lại</Text>
          </TouchableOpacity>
        </View>
      ) : filteredRooms.length === 0 ? (
        <View style={styles.emptyContainer}>
          <MaterialIcons name="meeting-room" size={52} color="#CBD5E1" />
          <Text style={styles.emptyTitle}>Không có phòng họp nào</Text>
          <Text style={styles.emptySubtitle}>
            {searchQuery ? 'Không tìm thấy phòng phù hợp với từ khóa.' : 'Chưa có phòng họp nào được thiết lập.'}
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredRooms}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />}
          renderItem={({ item }) => {
            const badge = getRoomStatusBadge(item.trang_thai);
            return (
              <View style={styles.roomCard}>
                <View style={styles.roomCardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.roomName}>{item.ten_phong}</Text>
                    <View style={styles.roomMetaRow}>
                      <View style={styles.roomMetaItem}>
                        <Ionicons name="location-outline" size={13} color="#64748B" />
                        <Text style={styles.roomMetaText}>{item.vi_tri || 'Chưa cập nhật'}</Text>
                      </View>
                      <View style={styles.roomMetaItem}>
                        <Ionicons name="people-outline" size={13} color="#64748B" />
                        <Text style={styles.roomMetaText}>{item.suc_chua} chỗ ngồi</Text>
                      </View>
                    </View>
                  </View>

                  <View style={[styles.roomBadge, { backgroundColor: badge.bgColor, borderColor: badge.borderColor }]}>
                    <Ionicons name={badge.iconName as any} size={12} color={badge.color} />
                    <Text style={[styles.roomBadgeText, { color: badge.color }]}>{badge.label}</Text>
                  </View>
                </View>

                {item.ghi_chu ? (
                  <View style={styles.roomNoteBox}>
                    <Ionicons name="information-circle-outline" size={14} color="#64748B" />
                    <Text style={styles.roomNoteText}>{item.ghi_chu}</Text>
                  </View>
                ) : null}

                {canManage && (
                <View style={styles.roomActionRow}>
                  <TouchableOpacity
                    style={styles.btnEditRoom}
                    onPress={() => handleOpenEditModal(item)}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="create-outline" size={14} color="#2563EB" />
                    <Text style={styles.btnEditRoomText}>Sửa</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.btnDeleteRoom}
                    onPress={() => handleDeleteRoom(item)}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="trash-outline" size={14} color="#DC2626" />
                    <Text style={styles.btnDeleteRoomText}>Xóa</Text>
                  </TouchableOpacity>
                </View>
                )}
              </View>
            );
          }}
        />
      )}

      {/* Modal Thêm/Sửa phòng họp */}
      <Modal
        visible={isRoomModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsRoomModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>
                  {editingRoom ? 'Sửa thông tin phòng họp' : 'Thêm phòng họp mới'}
                </Text>
                <Text style={styles.modalSubtitle}>Quản lý thông số & trạng thái phòng</Text>
              </View>
              <TouchableOpacity onPress={() => setIsRoomModalVisible(false)}>
                <Ionicons name="close" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 400 }} showsVerticalScrollIndicator={false}>
              <Text style={styles.modalFieldLabel}>Tên phòng họp (*)</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="VD: Phòng họp Ban Thường vụ, Hội trường A..."
                placeholderTextColor="#94A3B8"
                value={tenPhong}
                onChangeText={setTenPhong}
              />

              <View style={{ flexDirection: 'row', gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalFieldLabel}>Sức chứa (chỗ) (*)</Text>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="VD: 30"
                    placeholderTextColor="#94A3B8"
                    keyboardType="numeric"
                    value={sucChua}
                    onChangeText={setSucChua}
                  />
                </View>

                <View style={{ flex: 1 }}>
                  <Text style={styles.modalFieldLabel}>Trạng thái</Text>
                  <View style={styles.statusOptionRow}>
                    {(['SAN_SANG', 'DANG_SU_DUNG', 'BAO_TRI'] as RoomStatus[]).map((st) => {
                      const b = getRoomStatusBadge(st);
                      const isSel = trangThai === st;
                      return (
                        <TouchableOpacity
                          key={st}
                          style={[
                            styles.statusOptChip,
                            isSel && { backgroundColor: b.bgColor, borderColor: b.borderColor },
                          ]}
                          onPress={() => setTrangThai(st)}
                        >
                          <Text
                            style={[
                              styles.statusOptText,
                              isSel && { color: b.color, fontWeight: '700' },
                            ]}
                          >
                            {b.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              </View>

              <Text style={styles.modalFieldLabel}>Vị trí phòng (*)</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="VD: Tầng 3, Tòa nhà Đảng ủy..."
                placeholderTextColor="#94A3B8"
                value={viTri}
                onChangeText={setViTri}
              />

              <Text style={styles.modalFieldLabel}>Ghi chú & Thiết bị</Text>
              <TextInput
                style={[styles.modalInput, { minHeight: 65, textAlignVertical: 'top' }]}
                placeholder="VD: Màn hình LED 120 inch, 16 micro cổ ngỗng, Camera AI..."
                placeholderTextColor="#94A3B8"
                multiline
                numberOfLines={3}
                value={ghiChu}
                onChangeText={setGhiChu}
              />
            </ScrollView>

            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.btnModalCancel}
                onPress={() => setIsRoomModalVisible(false)}
              >
                <Text style={styles.btnModalCancelText}>Hủy</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.btnModalSubmit}
                onPress={handleSaveRoom}
                disabled={isActionLoading}
              >
                {isActionLoading ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.btnModalSubmitText}>
                    {editingRoom ? 'Lưu thay đổi' : 'Tạo phòng'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  btnAddRoomHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0F172A',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    gap: 4,
  },
  btnAddRoomHeaderText: {
    fontSize: rf(12),
    fontWeight: '700',
    color: '#FFFFFF',
  },
  searchSection: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 38,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: rf(13),
    color: '#0F172A',
  },
  filterScroll: {
    marginTop: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    marginRight: 6,
  },
  filterDot: { width: 8, height: 8, borderRadius: 4 },
  filterChipActive: {
    backgroundColor: '#0F172A',
  },
  filterChipText: {
    fontSize: rf(11),
    fontWeight: '600',
    color: '#64748B',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    fontSize: rf(13),
    color: '#64748B',
    marginTop: 10,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  emptyTitle: {
    fontSize: rf(15),
    fontWeight: '700',
    color: '#334155',
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: rf(13),
    color: '#64748B',
    textAlign: 'center',
    marginTop: 4,
  },
  btnRetry: {
    marginTop: 14,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#0F172A',
    borderRadius: 6,
  },
  btnRetryText: {
    fontSize: rf(13),
    fontWeight: '600',
    color: '#FFFFFF',
  },
  listContent: {
    padding: 16,
    gap: 12,
  },
  roomCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  roomCardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  roomName: {
    fontSize: rf(15),
    fontWeight: '700',
    color: '#0F172A',
  },
  roomMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 4,
  },
  roomMetaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  roomMetaText: {
    fontSize: rf(12),
    color: '#64748B',
  },
  roomBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    gap: 4,
  },
  roomBadgeText: {
    fontSize: rf(11),
    fontWeight: '700',
  },
  roomNoteBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 6,
  },
  roomNoteText: {
    fontSize: rf(12),
    color: '#475569',
    flex: 1,
  },
  roomActionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 8,
  },
  btnEditRoom: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: '#EFF6FF',
    gap: 4,
  },
  btnEditRoomText: {
    fontSize: rf(12),
    fontWeight: '600',
    color: '#2563EB',
  },
  btnDeleteRoom: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: '#FEF2F2',
    gap: 4,
  },
  btnDeleteRoomText: {
    fontSize: rf(12),
    fontWeight: '600',
    color: '#DC2626',
  },
  // Modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'center',
    padding: 16,
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 16,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: rf(15),
    fontWeight: '700',
    color: '#0F172A',
  },
  modalSubtitle: {
    fontSize: rf(11),
    color: '#64748B',
    marginTop: 2,
  },
  modalFieldLabel: {
    fontSize: rf(12),
    fontWeight: '700',
    color: '#334155',
    marginTop: 8,
    marginBottom: 4,
  },
  modalInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: rf(13),
    color: '#0F172A',
    marginBottom: 6,
  },
  statusOptionRow: {
    flexDirection: 'column',
    gap: 4,
    marginBottom: 6,
  },
  statusOptChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
  },
  statusOptText: {
    fontSize: rf(11),
    color: '#64748B',
    fontWeight: '600',
  },
  modalBtnRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 12,
  },
  btnModalCancel: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 6,
    backgroundColor: '#F1F5F9',
  },
  btnModalCancelText: {
    fontSize: rf(13),
    fontWeight: '600',
    color: '#64748B',
  },
  btnModalSubmit: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 6,
    backgroundColor: '#0F172A',
  },
  btnModalSubmitText: {
    fontSize: rf(13),
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
