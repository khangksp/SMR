import { DueTasksCard } from '@/components/common/DueTasksCard';
import { PendingPollsCard } from '@/components/poll/PendingPollsCard';
import { HomeHeader } from '@/components/common/HomeHeader';
import { AgendaMode, isUpcoming, MeetingAgenda } from '@/components/meeting/MeetingAgenda';
import { useSocketEvent } from '@/hooks/useSocketEvent';
import { createMeeting, getMeetings } from '@/services/meetingService';
import { getMyTasks } from '@/services/taskService';
import { getPolls, needsMyAnswer } from '@/services/pollService';
import { getRoomAvailability, getRooms, RoomBusy } from '@/services/roomService';
import {
  DEFAULT_MEETING_TIME,
  MeetingTime,
  MeetingTimeFields,
  resolveMeetingTime,
} from '@/components/meeting/MeetingTimeFields';
import { searchUsers } from '@/services/userService';
import { Meeting, MeetingTask, MeetingType, OpinionPoll, Room, User } from '@/types';
import { getProfileBackend, UserInfo } from '@/utils/auth';
import { Ionicons } from '@expo/vector-icons';
import { Href, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  PanResponder,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { rf } from '@/utils/responsive';
import { triggerHaptic } from '@/utils/haptics';
import { isDueSoon } from '@/utils/taskDeadline';
import { GuideButton, guideTarget, useScreenGuide } from '@/components/guide';

/** "“Họp giao ban” 13:00–15:00 (03/11)" — giờ máy người dùng. */
function busyLabel(b: RoomBusy) {
  const st = new Date(b.thoi_gian_bat_dau);
  const en = new Date(b.thoi_gian_ket_thuc);
  const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const day = `${String(st.getDate()).padStart(2, '0')}/${String(st.getMonth() + 1).padStart(2, '0')}`;
  return `“${b.tieu_de}” ${hm(st)}–${hm(en)} (${day})`;
}

export default function HomeScreen() {
  const router = useRouter();
  const [user, setUser] = useState<UserInfo | null>(null);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  // Việc quá hạn / sắp đến hạn của mình: thẻ đầu danh sách (số việc, thông báo nằm ở thanh tab dưới)
  const [dueTasks, setDueTasks] = useState<MeetingTask[]>([]);
  const loadDueTasks = useCallback(() => {
    getMyTasks(['CHUA_LAM', 'DANG_LAM'])
      .then((list) => setDueTasks(list.filter(isDueSoon)))
      .catch(() => {});
  }, []);
  // Nội dung lấy ý kiến đang chờ mình trả lời: thẻ đầu danh sách, cạnh thẻ việc gấp
  const [pendingPolls, setPendingPolls] = useState<OpinionPoll[]>([]);
  const loadPolls = useCallback(() => {
    getPolls(true)
      .then((list) => setPendingPolls(list.filter(needsMyAnswer)))
      .catch(() => {});
  }, []);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  // Mặc định chỉ xem cuộc họp sắp tới (gom theo ngày); cuộc họp đã xong nằm ở "Đã qua"
  const [mode, setMode] = useState<AgendaMode>('UPCOMING');

  // State Modal tạo cuộc họp
  const [isCreateModalVisible, setIsCreateModalVisible] = useState(false);
  const [createStep, setCreateStep] = useState<1 | 2>(1);
  const [newTitle, setNewTitle] = useState('');
  const [locationMode, setLocationMode] = useState<'ROOM' | 'CUSTOM'>('ROOM');
  const [newRoomId, setNewRoomId] = useState<number | null>(null);
  const [newLocation, setNewLocation] = useState('');
  const [isRoomDropdownOpen, setIsRoomDropdownOpen] = useState(false);
  const [newMeetingType, setNewMeetingType] = useState<MeetingType>('KHONG_BIEU_QUYET');
  // Họp không có tài liệu: BE bỏ qua hạn nộp/duyệt, tạo xong gửi thư mời ngay (giống form web).
  const [noDocs, setNoDocs] = useState(false);
  // Ngày/giờ/thời lượng — trước đây app chỉ tạo được họp "ngay bây giờ".
  const [meetingTime, setMeetingTime] = useState<MeetingTime>(DEFAULT_MEETING_TIME);
  // Phòng nào bận trong khung giờ đang chọn (GET /rooms/availability) — hiện ngay trong danh sách phòng.
  const [roomBusy, setRoomBusy] = useState<Record<string, RoomBusy>>({});

  useEffect(() => {
    if (!isCreateModalVisible) return;
    let alive = true;
    const { start, end } = resolveMeetingTime(meetingTime);
    getRoomAvailability(start.toISOString(), end.toISOString())
      .then((b) => alive && setRoomBusy(b))
      .catch(() => alive && setRoomBusy({}));
    return () => {
      alive = false;
    };
  }, [isCreateModalVisible, meetingTime]);
  const [isCreating, setIsCreating] = useState(false);

  // State chọn Chủ trì, Thành viên tham dự, Đơn vị tham vấn
  const [chairperson, setChairperson] = useState<User | null>(null);
  // Thư ký: mặc định là người tạo, có thể bổ nhiệm người khác ngay lúc lập cuộc họp.
  const [secretary, setSecretary] = useState<User | null>(null);
  const [selectedMembers, setSelectedMembers] = useState<User[]>([]);
  const [selectedConsultants, setSelectedConsultants] = useState<User[]>([]);

  // State User Picker Modal
  const [isUserPickerVisible, setIsUserPickerVisible] = useState(false);
  const [pickerMode, setPickerMode] = useState<'CHAIR' | 'SECRETARY' | 'MEMBER' | 'CONSULTANT'>(
    'CHAIR',
  );
  // Chủ trì & Thư ký chỉ chọn đúng 1 người (radio); thành viên/tham vấn chọn nhiều (checkbox).
  const isSinglePick = pickerMode === 'CHAIR' || pickerMode === 'SECRETARY';
  const [userSearchText, setUserSearchText] = useState('');
  const [availableUsers, setAvailableUsers] = useState<User[]>([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState(false);
  const [tempSelectedUsers, setTempSelectedUsers] = useState<User[]>([]);

  // Tải dữ liệu từ Backend
  const loadData = useCallback(async (showLoadingIndicator = true) => {
    if (showLoadingIndicator) setIsLoading(true);
    setErrorMsg(null);

    try {
      // 1. Tải Profile thật của người dùng
      const profile = await getProfileBackend();
      setUser(profile);

      // 2. Tải danh sách cuộc họp thật từ API GET /meetings
      const meetingsData = await getMeetings();
      setMeetings(Array.isArray(meetingsData) ? meetingsData : []);

      // 3. Tải danh mục phòng họp
      try {
        const roomsData = await getRooms();
        setRooms(Array.isArray(roomsData) ? roomsData : []);
      } catch (rErr) { }
    } catch (error: any) {
      console.error('[Home] Lỗi tải dữ liệu thật từ Backend:', error.message);
      setErrorMsg(error.message || 'Không thể kết nối đến máy chủ Backend.');
      setMeetings([]);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  // Tự động làm mới dữ liệu và số thông báo mỗi khi màn hình Home được focus (quay lại từ Notifications/Meeting)
  // Realtime từ room cá nhân: chuông đổi số ngay khi có thông báo mới; danh sách cuộc họp đổi trạng
  // thái (lên lịch / bắt đầu / kết thúc) không cần kéo refresh.
  useSocketEvent('meeting_status_changed', () => loadData(false));
  useSocketEvent('tasks_updated', loadDueTasks);
  useFocusEffect(loadDueTasks);
  useSocketEvent('opinion_poll_updated', loadPolls);
  useSocketEvent('notification_created', loadPolls);
  useFocusEffect(loadPolls);
  // Hướng dẫn từng bước: tự hiện lần đầu vào app, sau đó mở lại bằng nút "?" trên đầu màn
  useScreenGuide('home', !isLoading);

  useFocusEffect(
    useCallback(() => {
      loadData(false);
    }, [loadData])
  );

  const onRefresh = () => {
    setIsRefreshing(true);
    triggerHaptic('light');
    loadData(false);
  };

  const handleOpenCreateModal = () => {
    triggerHaptic('light');
    setCreateStep(1);
    setChairperson(user);
    setSecretary(user);
    setSelectedMembers([]);
    setSelectedConsultants([]);
    setIsRoomDropdownOpen(false);
    if (rooms.length > 0) {
      setLocationMode('ROOM');
      setNewRoomId(rooms[0].id);
      setNewLocation(rooms[0].ten_phong);
    } else {
      setLocationMode('CUSTOM');
      setNewRoomId(null);
      setNewLocation('');
    }
    setIsCreateModalVisible(true);
  };

  const openUserPicker = async (mode: 'CHAIR' | 'SECRETARY' | 'MEMBER' | 'CONSULTANT') => {
    triggerHaptic('light');
    setPickerMode(mode);
    setUserSearchText('');

    if (mode === 'CHAIR') {
      setTempSelectedUsers(chairperson ? [chairperson] : (user ? [user] : []));
    } else if (mode === 'SECRETARY') {
      setTempSelectedUsers(secretary ? [secretary] : (user ? [user] : []));
    } else if (mode === 'MEMBER') {
      setTempSelectedUsers([...selectedMembers]);
    } else {
      setTempSelectedUsers([...selectedConsultants]);
    }

    setIsUserPickerVisible(true);
    setIsLoadingUsers(true);
    try {
      const usersData = await searchUsers('', 50);
      setAvailableUsers(Array.isArray(usersData) ? usersData : []);
    } catch (e: any) {
      console.warn('[Home] Lỗi tải danh sách người dùng:', e.message);
    } finally {
      setIsLoadingUsers(false);
    }
  };

  const handleSearchUsers = async (text: string) => {
    setUserSearchText(text);
    try {
      const usersData = await searchUsers(text.trim(), 50);
      setAvailableUsers(Array.isArray(usersData) ? usersData : []);
    } catch (e) {}
  };

  const handleToggleSelectUser = (u: User) => {
    triggerHaptic('light');
    if (isSinglePick) {
      setTempSelectedUsers([u]);
    } else {
      const exists = tempSelectedUsers.some(item => item.id === u.id);
      if (exists) {
        setTempSelectedUsers(tempSelectedUsers.filter(item => item.id !== u.id));
      } else {
        setTempSelectedUsers([...tempSelectedUsers, u]);
      }
    }
  };

  // Cử chỉ Vuốt/Kéo chọn nhanh hoặc bỏ chọn chỉ ở phạm vi Cột Checkbox bên phải (Checkbox Rail)
  const scrollOffsetRef = React.useRef<number>(0);
  const startIdxRef = React.useRef<number | null>(null);
  const lastProcessedIdxRef = React.useRef<number | null>(null);
  const swipeModeRef = React.useRef<'SELECT' | 'DESELECT'>('SELECT');
  const ROW_HEIGHT = 48;

  const checkboxRailPanResponder = React.useMemo(() => {
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !isSinglePick,
      onMoveShouldSetPanResponder: () => !isSinglePick,
      onPanResponderGrant: (evt) => {
        if (availableUsers.length === 0) return;
        const y = Math.max(0, evt.nativeEvent.locationY);
        const idx = Math.max(0, Math.min(availableUsers.length - 1, Math.floor((y + scrollOffsetRef.current) / ROW_HEIGHT)));
        const target = availableUsers[idx];
        if (!target) return;

        startIdxRef.current = idx;
        lastProcessedIdxRef.current = idx;

        // Xác định chế độ: nếu ô chạm đầu tiên ĐÃ CHỌN -> BỎ CHỌN (DESELECT), nếu CHƯA CHỌN -> CHỌN (SELECT)
        setTempSelectedUsers((prev) => {
          const isCurrentlySelected = prev.some((u) => u.id === target.id);
          const mode = isCurrentlySelected ? 'DESELECT' : 'SELECT';
          swipeModeRef.current = mode;

          if (mode === 'SELECT') {
            return prev.some((u) => u.id === target.id) ? prev : [...prev, target];
          } else {
            return prev.filter((u) => u.id !== target.id);
          }
        });
      },
      onPanResponderMove: (evt) => {
        if (startIdxRef.current === null || availableUsers.length === 0) return;
        const y = Math.max(0, evt.nativeEvent.locationY);
        const currentIdx = Math.max(0, Math.min(availableUsers.length - 1, Math.floor((y + scrollOffsetRef.current) / ROW_HEIGHT)));

        if (currentIdx !== lastProcessedIdxRef.current) {
          lastProcessedIdxRef.current = currentIdx;
          const fromIdx = Math.min(startIdxRef.current, currentIdx);
          const toIdx = Math.max(startIdxRef.current, currentIdx);
          const affectedUsers = availableUsers.slice(fromIdx, toIdx + 1);
          const affectedIds = new Set(affectedUsers.map((u) => u.id));

          setTempSelectedUsers((prev) => {
            if (swipeModeRef.current === 'SELECT') {
              const existingIds = new Set(prev.map((u) => u.id));
              const newItems = affectedUsers.filter((u) => !existingIds.has(u.id));
              return [...prev, ...newItems];
            } else {
              return prev.filter((u) => !affectedIds.has(u.id));
            }
          });
        }
      },
      onPanResponderRelease: () => {
        startIdxRef.current = null;
        lastProcessedIdxRef.current = null;
      },
      onPanResponderTerminate: () => {
        startIdxRef.current = null;
        lastProcessedIdxRef.current = null;
      },
    });
  }, [pickerMode, isSinglePick, availableUsers]);

  const handleConfirmPicker = () => {
    triggerHaptic('light');
    if (pickerMode === 'CHAIR') {
      if (tempSelectedUsers.length > 0) {
        setChairperson(tempSelectedUsers[0]);
      }
    } else if (pickerMode === 'SECRETARY') {
      if (tempSelectedUsers.length > 0) {
        setSecretary(tempSelectedUsers[0]);
      }
    } else if (pickerMode === 'MEMBER') {
      setSelectedMembers(tempSelectedUsers);
    } else {
      setSelectedConsultants(tempSelectedUsers);
    }
    setIsUserPickerVisible(false);
  };

  const handleRemoveMember = (userId: number) => {
    triggerHaptic('light');
    setSelectedMembers(selectedMembers.filter(m => m.id !== userId));
  };

  const handleRemoveConsultant = (userId: number) => {
    triggerHaptic('light');
    setSelectedConsultants(selectedConsultants.filter(c => c.id !== userId));
  };

  const handleNextStep = () => {
    if (!newTitle.trim()) {
      triggerHaptic('error');
      Alert.alert('Thiếu thông tin', 'Vui lòng nhập tiêu đề cuộc họp trước khi tiếp tục.');
      return;
    }
    triggerHaptic('light');
    setCreateStep(2);
  };

  const handleCreateMeeting = async () => {
    if (!newTitle.trim()) {
      triggerHaptic('error');
      Alert.alert('Thiếu thông tin', 'Vui lòng nhập tiêu đề cuộc họp.');
      return;
    }

    const chairId = chairperson?.id || user?.id;
    if (!chairId) {
      triggerHaptic('error');
      Alert.alert('Thiếu thông tin', 'Vui lòng chọn người chủ trì cuộc họp.');
      return;
    }

    triggerHaptic('medium');
    setIsCreating(true);
    try {
      const { start, end } = resolveMeetingTime(meetingTime);
      const created = await createMeeting({
        tieu_de: newTitle.trim(),
        thoi_gian_bat_dau: start.toISOString(),
        thoi_gian_ket_thuc: end.toISOString(),
        room_id: newRoomId || undefined,
        dia_diem: newLocation.trim() || undefined,
        loai_cuoc_hop: newMeetingType,
        chu_tri_user_id: chairId,
        // Bỏ trống → BE để người tạo làm Thư ký như cũ.
        thu_ky_user_ids:
          secretary && secretary.id !== user?.id ? [secretary.id] : undefined,
        thanh_vien_user_ids: selectedMembers.length > 0 
          ? selectedMembers.map(m => m.id) 
          : (user?.id ? [user.id] : undefined),
        // Không có tài liệu thì không có gì để tham vấn
        don_vi_tham_van_user_ids: !noDocs && selectedConsultants.length > 0
          ? selectedConsultants.map(c => c.id)
          : undefined,
        khong_co_tai_lieu: noDocs || undefined,
      });

      triggerHaptic('success');
      setIsCreateModalVisible(false);
      setCreateStep(1);
      setNewTitle('');
      setNewRoomId(null);
      setNewLocation('');
      setSelectedMembers([]);
      setSelectedConsultants([]);
      setChairperson(user);
      setSecretary(user);
      setNoDocs(false);
      setMeetingTime(DEFAULT_MEETING_TIME);

      await loadData(false);

      Alert.alert(
        'Tạo cuộc họp thành công',
        noDocs
          ? `Cuộc họp "${created.tieu_de}" đã được tạo và thư mời đã gửi tới mọi người.`
          : `Cuộc họp "${created.tieu_de}" đã được khởi tạo trên hệ thống.`,
        [
          { text: 'Ở lại', style: 'cancel' },
          {
            text: 'Vào họp ngay',
            onPress: () => {
              router.push({
                pathname: '/meeting/[id]',
                params: { id: String(created.id) },
              });
            },
          },
        ]
      );
    } catch (err: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi tạo cuộc họp', err.message || 'Không thể khởi tạo cuộc họp.');
    } finally {
      setIsCreating(false);
    }
  };

  const handleMeetingPress = (meeting: Meeting) => {
    triggerHaptic('light');
    router.push({
      pathname: '/meeting/[id]',
      params: { id: String(meeting.id) },
    });
  };

  const upcomingCount = meetings.filter(isUpcoming).length;
  const pastCount = meetings.length - upcomingCount;
  const liveCount = meetings.filter((m) => m.trang_thai === 'DANG_DIEN_RA').length;

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
        <ActivityIndicator size="large" color="#1E293B" />
        <Text style={styles.loadingText}>Đang tải dữ liệu cuộc họp...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* Header: lời chào + người dùng (bấm mở tab Cá nhân). Công việc, phòng họp, thông báo, đăng xuất
          đã chuyển xuống thanh tab dưới. */}
      <HomeHeader
        user={user}
        onPressProfile={() => {
          triggerHaptic('light');
          router.navigate('/profile');
        }}
        rightAction={<GuideButton guide="home" />}
      />

      {/* Thanh tìm kiếm */}
      <View style={styles.searchContainer} ref={guideTarget('home.search')} collapsable={false}>
        <Ionicons name="search-outline" size={18} color="#94A3B8" style={styles.searchIcon} />
        <TextInput
          style={styles.searchInput}
          placeholder="Tìm theo tên cuộc họp, phòng họp..."
          placeholderTextColor="#94A3B8"
          value={searchQuery}
          onChangeText={setSearchQuery}
          clearButtonMode="while-editing"
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')} style={styles.btnClearSearch}>
            <Ionicons name="close-circle" size={16} color="#94A3B8" />
          </TouchableOpacity>
        )}
      </View>

      {/* Sắp tới / Đã qua: trang chủ là lịch họp gom theo ngày, không đổ hết mọi cuộc họp ra */}
      <View style={styles.tabContainer} ref={guideTarget('home.modes')} collapsable={false}>
        {(
          [
            ['UPCOMING', `Sắp tới (${upcomingCount})`],
            ['PAST', `Đã qua (${pastCount})`],
          ] as const
        ).map(([key, label]) => (
          <TouchableOpacity
            key={key}
            style={[styles.tabItem, mode === key && styles.tabItemActive]}
            onPress={() => {
              triggerHaptic('light');
              setMode(key);
            }}
            activeOpacity={0.7}
          >
            <View style={styles.tabLiveWrapper}>
              {key === 'UPCOMING' && liveCount > 0 && <View style={styles.liveDot} />}
              <Text style={[styles.tabText, mode === key && styles.tabTextActive]} numberOfLines={1}>
                {label}
              </Text>
            </View>
          </TouchableOpacity>
        ))}
      </View>

      {errorMsg ? (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle" size={44} color="#EF4444" />
          <Text style={styles.errorTitle}>Không thể tải danh sách</Text>
          <Text style={styles.errorText}>{errorMsg}</Text>
          <TouchableOpacity style={styles.btnRetry} onPress={() => loadData(true)}>
            <Text style={styles.btnRetryText}>Thử lại</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <MeetingAgenda
          meetings={meetings}
          mode={mode}
          query={searchQuery}
          onPress={handleMeetingPress}
          header={
            mode === 'UPCOMING' && !searchQuery.trim() ? (
              <>
                <PendingPollsCard
                  polls={pendingPolls}
                  onOpen={(p) => router.push({ pathname: '/polls/[id]', params: { id: String(p.id) } })}
                  onSeeAll={() => router.push('/polls' as Href)}
                />
                <DueTasksCard
                  tasks={dueTasks}
                  onOpen={(t) => router.navigate({ pathname: '/tasks', params: { task: String(t.id) } })}
                  onSeeAll={() => router.navigate('/tasks')}
                />
              </>
            ) : null
          }
          refreshControl={
            <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor="#1E293B" colors={['#1E293B']} />
          }
          empty={
            <View style={styles.emptyContainer}>
              <Ionicons name="calendar-clear-outline" size={56} color="#CBD5E1" />
              <Text style={styles.emptyTitle}>
                {searchQuery.trim() ? 'Không tìm thấy cuộc họp' : mode === 'UPCOMING' ? 'Chưa có cuộc họp sắp tới' : 'Chưa có cuộc họp nào đã qua'}
              </Text>
              <Text style={styles.emptySubtitle}>
                {searchQuery.trim()
                  ? 'Thử từ khoá khác (tên cuộc họp, phòng họp).'
                  : mode === 'UPCOMING'
                    ? 'Khi được mời họp, cuộc họp sẽ hiện ở đây theo ngày.'
                    : 'Cuộc họp đã kết thúc hoặc đã huỷ sẽ nằm ở đây.'}
              </Text>
            </View>
          }
        />
      )}

      {/* Nút Tạo cuộc họp nhanh (FAB) — tài khoản khách (email ngoài trường) không lập được cuộc họp nên không hiện */}
      {user && !user.is_guest && (
        <TouchableOpacity
          ref={guideTarget('home.create')}
          style={styles.fabCreate}
          onPress={handleOpenCreateModal}
          activeOpacity={0.85}
        >
          <Ionicons name="add" size={20} color="#FFFFFF" />
          <Text style={styles.fabCreateText}>Tạo cuộc họp</Text>
        </TouchableOpacity>
      )}

      {/* Modal Tạo cuộc họp mới */}
      <Modal
        visible={isCreateModalVisible}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setIsCreateModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="calendar-outline" size={20} color="#AD171C" />
                <Text style={styles.modalTitle}>Khởi tạo Cuộc họp Mới</Text>
              </View>
              <TouchableOpacity onPress={() => setIsCreateModalVisible(false)}>
                <Ionicons name="close" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            {/* Nội dung Màn 1: Thông tin cơ bản */}
            {createStep === 1 && (
              <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 390 }}>
                <Text style={styles.modalFieldLabel}>Tiêu đề cuộc họp (*)</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="VD: Họp giao ban Tuần 35, Họp Hội đồng..."
                  placeholderTextColor="#94A3B8"
                  value={newTitle}
                  onChangeText={setNewTitle}
                />

                <Text style={[styles.modalFieldLabel, { marginTop: 12 }]}>Thời gian</Text>
                <MeetingTimeFields value={meetingTime} onChange={setMeetingTime} />

                {/* Mục Địa điểm */}
                <Text style={[styles.modalFieldLabel, { marginTop: 12 }]}>Địa điểm (*)</Text>
                <View style={styles.locationModeRow}>
                  <TouchableOpacity
                    style={[
                      styles.locationModeBtn,
                      locationMode === 'ROOM' && styles.locationModeBtnActive,
                    ]}
                    onPress={() => {
                      triggerHaptic('light');
                      setLocationMode('ROOM');
                      if (rooms.length > 0) {
                        setNewRoomId(rooms[0].id);
                        setNewLocation(rooms[0].ten_phong);
                      }
                    }}
                  >
                    <Ionicons
                      name="business-outline"
                      size={14}
                      color={locationMode === 'ROOM' ? '#AD171C' : '#64748B'}
                    />
                    <Text
                      style={[
                        styles.locationModeBtnText,
                        locationMode === 'ROOM' && styles.locationModeBtnTextActive,
                      ]}
                    >
                      Chọn phòng họp
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.locationModeBtn,
                      locationMode === 'CUSTOM' && styles.locationModeBtnActive,
                    ]}
                    onPress={() => {
                      triggerHaptic('light');
                      setLocationMode('CUSTOM');
                      setNewRoomId(null);
                      setIsRoomDropdownOpen(false);
                      setNewLocation('');
                    }}
                  >
                    <Ionicons
                      name="create-outline"
                      size={14}
                      color={locationMode === 'CUSTOM' ? '#AD171C' : '#64748B'}
                    />
                    <Text
                      style={[
                        styles.locationModeBtnText,
                        locationMode === 'CUSTOM' && styles.locationModeBtnTextActive,
                      ]}
                    >
                      Khác / Tự nhập
                    </Text>
                  </TouchableOpacity>
                </View>

                {locationMode === 'ROOM' ? (
                  <View style={styles.dropdownContainer}>
                    <TouchableOpacity
                      style={styles.dropdownSelector}
                      onPress={() => {
                        triggerHaptic('light');
                        setIsRoomDropdownOpen(!isRoomDropdownOpen);
                      }}
                      activeOpacity={0.75}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, gap: 8 }}>
                        <Ionicons name="business" size={17} color="#AD171C" />
                        <Text style={styles.dropdownSelectorText} numberOfLines={1}>
                          {rooms.find((r) => r.id === newRoomId)?.ten_phong
                            ? `${rooms.find((r) => r.id === newRoomId)?.ten_phong} (${rooms.find((r) => r.id === newRoomId)?.suc_chua} chỗ)`
                            : rooms[0]
                            ? `${rooms[0].ten_phong} (${rooms[0].suc_chua} chỗ)`
                            : 'Chọn phòng họp...'}
                        </Text>
                      </View>
                      {newRoomId != null && (
                        <Text style={roomBusy[String(newRoomId)] ? styles.roomTagBusy : styles.roomTagFree}>
                          {roomBusy[String(newRoomId)] ? 'Bận' : 'Trống'}
                        </Text>
                      )}
                      <Ionicons
                        name={isRoomDropdownOpen ? 'chevron-up' : 'chevron-down'}
                        size={16}
                        color="#64748B"
                      />
                    </TouchableOpacity>
                    {newRoomId != null && roomBusy[String(newRoomId)] && !isRoomDropdownOpen && (
                      <Text style={styles.roomBusyWarn}>
                        Phòng này đã có cuộc họp {busyLabel(roomBusy[String(newRoomId)])}. Chọn phòng hoặc giờ khác.
                      </Text>
                    )}

                    {isRoomDropdownOpen && (
                      <View style={styles.dropdownMenuList}>
                        {rooms.length === 0 ? (
                          <View style={styles.dropdownEmptyItem}>
                            <Text style={styles.dropdownEmptyItemText}>Chưa có danh mục phòng họp</Text>
                          </View>
                        ) : (
                          rooms.map((r) => {
                            const isSelected = newRoomId === r.id;
                            return (
                              <TouchableOpacity
                                key={r.id}
                                style={[styles.dropdownOption, isSelected && styles.dropdownOptionSelected]}
                                onPress={() => {
                                  triggerHaptic('light');
                                  setNewRoomId(r.id);
                                  setNewLocation(r.ten_phong);
                                  setIsRoomDropdownOpen(false);
                                }}
                              >
                                <View style={{ flex: 1 }}>
                                  <Text
                                    style={[
                                      styles.dropdownOptionTitle,
                                      isSelected && styles.dropdownOptionTitleSelected,
                                    ]}
                                  >
                                    {r.ten_phong}
                                  </Text>
                                  <Text style={styles.dropdownOptionSub}>
                                    Sức chứa: {r.suc_chua} chỗ {r.vi_tri ? `• ${r.vi_tri}` : ''}
                                  </Text>
                                  {roomBusy[String(r.id)] && (
                                    <Text style={styles.roomBusyLine}>
                                      Đang có cuộc họp {busyLabel(roomBusy[String(r.id)])}
                                    </Text>
                                  )}
                                </View>
                                <Text style={roomBusy[String(r.id)] ? styles.roomTagBusy : styles.roomTagFree}>
                                  {roomBusy[String(r.id)] ? 'Bận' : 'Trống'}
                                </Text>
                                {isSelected && (
                                  <Ionicons name="checkmark-circle" size={18} color="#AD171C" />
                                )}
                              </TouchableOpacity>
                            );
                          })
                        )}
                      </View>
                    )}
                  </View>
                ) : (
                  <TextInput
                    style={styles.modalInput}
                    placeholder="VD: Hội trường A, Trực tuyến..."
                    placeholderTextColor="#94A3B8"
                    value={newLocation}
                    onChangeText={setNewLocation}
                  />
                )}

                <Text style={[styles.modalFieldLabel, { marginTop: 12 }]}>Hình thức biểu quyết</Text>
                <View style={styles.typeRow}>
                  <TouchableOpacity
                    style={[
                      styles.typeBtn,
                      newMeetingType === 'KHONG_BIEU_QUYET' && styles.typeBtnActive,
                    ]}
                    onPress={() => setNewMeetingType('KHONG_BIEU_QUYET')}
                  >
                    <Ionicons
                      name="chatbubbles-outline"
                      size={16}
                      color={newMeetingType === 'KHONG_BIEU_QUYET' ? '#AD171C' : '#64748B'}
                    />
                    <Text
                      style={[
                        styles.typeBtnText,
                        newMeetingType === 'KHONG_BIEU_QUYET' && styles.typeBtnTextActive,
                      ]}
                    >
                      Thảo luận thường
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.typeBtn,
                      newMeetingType === 'CO_BIEU_QUYET' && styles.typeBtnActive,
                    ]}
                    onPress={() => setNewMeetingType('CO_BIEU_QUYET')}
                  >
                    <Ionicons
                      name="checkbox-outline"
                      size={16}
                      color={newMeetingType === 'CO_BIEU_QUYET' ? '#AD171C' : '#64748B'}
                    />
                    <Text
                      style={[
                        styles.typeBtnText,
                        newMeetingType === 'CO_BIEU_QUYET' && styles.typeBtnTextActive,
                      ]}
                    >
                      Có biểu quyết
                    </Text>
                  </TouchableOpacity>
                </View>

                <Text style={[styles.modalFieldLabel, { marginTop: 12 }]}>Tài liệu họp</Text>
                <View style={styles.typeRow}>
                  <TouchableOpacity
                    style={[styles.typeBtn, !noDocs && styles.typeBtnActive]}
                    onPress={() => setNoDocs(false)}
                  >
                    <Ionicons name="document-text-outline" size={16} color={!noDocs ? '#AD171C' : '#64748B'} />
                    <Text style={[styles.typeBtnText, !noDocs && styles.typeBtnTextActive]}>Có tài liệu</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.typeBtn, noDocs && styles.typeBtnActive]}
                    onPress={() => setNoDocs(true)}
                  >
                    <Ionicons name="document-outline" size={16} color={noDocs ? '#AD171C' : '#64748B'} />
                    <Text style={[styles.typeBtnText, noDocs && styles.typeBtnTextActive]}>Không có tài liệu</Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.noDocsHint}>
                  {noDocs
                    ? 'Tạo xong gửi thư mời ngay, không cần nộp và duyệt tài liệu.'
                    : 'Thư mời tự gửi khi tài liệu được chốt.'}
                </Text>
              </ScrollView>
            )}

            {/* Nội dung Màn 2: Thành phần tham gia */}
            {createStep === 2 && (
              <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 390 }}>
                {/* 1. Chủ trì cuộc họp */}
                <Text style={styles.modalFieldLabel}>1. Chủ trì cuộc họp (*)</Text>
                <View style={styles.chairCard}>
                  <View style={styles.chairAvatar}>
                    <Ionicons name="person" size={16} color="#AD171C" />
                  </View>
                  <View style={styles.chairInfo}>
                    <Text style={styles.chairName}>
                      {chairperson?.ho_va_ten || user?.ho_va_ten || 'Chưa chọn'}
                    </Text>
                    <Text style={styles.chairSub}>
                      {chairperson?.don_vi?.ten_don_vi || chairperson?.email || user?.email}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.btnChangeChair}
                    onPress={() => openUserPicker('CHAIR')}
                  >
                    <Text style={styles.btnChangeChairText}>Thay đổi</Text>
                  </TouchableOpacity>
                </View>

                {/* 2. Thư ký cuộc họp — mặc định là người tạo, bổ nhiệm người khác thì người tạo
                    vẫn ở trong danh sách tham dự (BE tự thêm với vai Thành viên). */}
                <Text style={[styles.modalFieldLabel, { marginTop: 12 }]}>2. Thư ký cuộc họp</Text>
                {secretary && secretary.id !== user?.id && (
                  <Text style={styles.secretaryHint}>
                    Bạn giao vai Thư ký cho người khác → bạn tham dự với vai Thành viên và không còn
                    quyền quản lý cuộc họp này.
                  </Text>
                )}
                <View style={styles.chairCard}>
                  <View style={styles.chairAvatar}>
                    <Ionicons name="create-outline" size={16} color="#AD171C" />
                  </View>
                  <View style={styles.chairInfo}>
                    <Text style={styles.chairName}>
                      {secretary?.ho_va_ten || user?.ho_va_ten || 'Chưa chọn'}
                      {secretary?.id === user?.id ? ' (bạn)' : ''}
                    </Text>
                    <Text style={styles.chairSub}>
                      {secretary?.don_vi?.ten_don_vi || secretary?.email || user?.email}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.btnChangeChair}
                    onPress={() => openUserPicker('SECRETARY')}
                  >
                    <Text style={styles.btnChangeChairText}>Thay đổi</Text>
                  </TouchableOpacity>
                </View>

                {/* 3. Thành viên tham dự */}
                <View style={[styles.sectionHeaderRow, { marginTop: 12 }]}>
                  <Text style={styles.modalFieldLabel}>
                    3. Thành phần tham dự ({selectedMembers.length})
                  </Text>
                  <TouchableOpacity
                    style={styles.btnAddIconBtn}
                    onPress={() => openUserPicker('MEMBER')}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="add" size={16} color="#AD171C" />
                  </TouchableOpacity>
                </View>

                {selectedMembers.length === 0 ? (
                  <View style={styles.emptyParticipantBox}>
                    <Text style={styles.emptyParticipantText}>
                      Chưa có thành viên bổ sung (bấm dấu + để chọn người tham dự).
                    </Text>
                  </View>
                ) : (
                  <View style={styles.participantChipGrid}>
                    {selectedMembers.map((m) => (
                      <View key={m.id} style={styles.participantChip}>
                        <Ionicons name="person-circle-outline" size={14} color="#AD171C" />
                        <Text style={styles.participantChipName} numberOfLines={1}>
                          {m.ho_va_ten || (m as any).ten || (m as any).name || m.email || 'Thành viên'}
                        </Text>
                        <TouchableOpacity
                          onPress={() => handleRemoveMember(m.id)}
                          style={styles.btnRemoveChip}
                          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        >
                          <Ionicons name="close" size={11} color="#64748B" />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                )}

                {/* 4. Đơn vị tham vấn — chỉ khi có tài liệu (tham vấn = góp ý tài liệu) */}
                {!noDocs && (<>
                <View style={[styles.sectionHeaderRow, { marginTop: 12 }]}>
                  <Text style={styles.modalFieldLabel}>
                    4. Đơn vị tham vấn (tuỳ chọn) ({selectedConsultants.length})
                  </Text>
                  <TouchableOpacity
                    style={[styles.btnAddIconBtn, styles.btnAddIconBtnConsultant]}
                    onPress={() => openUserPicker('CONSULTANT')}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="add" size={16} color="#7C3AED" />
                  </TouchableOpacity>
                </View>

                {selectedConsultants.length === 0 ? (
                  <View style={styles.emptyParticipantBox}>
                    <Text style={styles.emptyParticipantText}>
                      Chưa chọn đơn vị / nhân sự tham vấn cho cuộc họp này.
                    </Text>
                  </View>
                ) : (
                  <View style={styles.participantChipGrid}>
                    {selectedConsultants.map((c) => (
                      <View key={c.id} style={[styles.participantChip, styles.consultantChip]}>
                        <Ionicons name="people" size={13} color="#7C3AED" />
                        <Text style={[styles.participantChipName, styles.consultantChipName]} numberOfLines={1}>
                          {c.ho_va_ten || (c as any).ten || (c as any).name || c.email || 'Tham vấn'}
                        </Text>
                        <TouchableOpacity
                          onPress={() => handleRemoveConsultant(c.id)}
                          style={[styles.btnRemoveChip, styles.btnRemoveConsultantChip]}
                          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        >
                          <Ionicons name="close" size={11} color="#7C3AED" />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                )}
                </>)}
              </ScrollView>
            )}

            {/* Footer Buttons */}
            <View style={styles.modalBtnRow}>
              {createStep === 1 ? (
                <>
                  <TouchableOpacity
                    style={styles.btnModalCancel}
                    onPress={() => setIsCreateModalVisible(false)}
                  >
                    <Text style={styles.btnModalCancelText}>Hủy</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.btnModalSubmit}
                    onPress={handleNextStep}
                  >
                    <Text style={styles.btnModalSubmitText}>Tiếp tục</Text>
                    <Ionicons name="arrow-forward" size={14} color="#FFFFFF" style={{ marginLeft: 4 }} />
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  <TouchableOpacity
                    style={styles.btnModalCancel}
                    onPress={() => setCreateStep(1)}
                  >
                    <Text style={styles.btnModalCancelText}>Quay lại</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.btnModalSubmit}
                    onPress={handleCreateMeeting}
                    disabled={isCreating}
                  >
                    {isCreating ? (
                      <ActivityIndicator color="#FFFFFF" size="small" />
                    ) : (
                      <Text style={styles.btnModalSubmitText}>Khởi tạo</Text>
                    )}
                  </TouchableOpacity>
                </>
              )}
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Popup Tìm & Chọn Người dùng (User Picker) */}
      <Modal
        visible={isUserPickerVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsUserPickerVisible(false)}
      >
        <View style={styles.pickerOverlay}>
          <View style={styles.pickerContent}>
            <View style={styles.pickerHeader}>
              <Text style={styles.pickerTitle}>
                {pickerMode === 'CHAIR'
                  ? 'Chọn người chủ trì cuộc họp'
                  : pickerMode === 'SECRETARY'
                  ? 'Chọn thư ký cuộc họp'
                  : pickerMode === 'MEMBER'
                  ? 'Chọn thành viên tham dự'
                  : 'Chọn đơn vị / nhân sự tham vấn'}
              </Text>
              <TouchableOpacity onPress={() => setIsUserPickerVisible(false)}>
                <Ionicons name="close" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            {/* Ô tìm kiếm User */}
            <View style={styles.pickerSearchBox}>
              <Ionicons name="search-outline" size={16} color="#94A3B8" />
              <TextInput
                style={styles.pickerSearchInput}
                placeholder="Tìm theo tên, email, đơn vị..."
                placeholderTextColor="#94A3B8"
                value={userSearchText}
                onChangeText={handleSearchUsers}
                clearButtonMode="while-editing"
              />
              {userSearchText.length > 0 && (
                <TouchableOpacity onPress={() => handleSearchUsers('')}>
                  <Ionicons name="close-circle" size={14} color="#94A3B8" />
                </TouchableOpacity>
              )}
            </View>

            {/* Thanh công cụ thao tác nhanh khi chọn nhiều người */}
            {!isSinglePick && availableUsers.length > 0 && (
              <View style={styles.pickerQuickRow}>
                <Text style={styles.pickerQuickText}>
                  Vuốt để chọn nhiều ({tempSelectedUsers.length}/{availableUsers.length})
                </Text>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <TouchableOpacity
                    onPress={() => setTempSelectedUsers([...availableUsers])}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  >
                    <Text style={styles.pickerQuickBtnText}>Chọn tất cả</Text>
                  </TouchableOpacity>
                  {tempSelectedUsers.length > 0 && (
                    <TouchableOpacity
                      onPress={() => setTempSelectedUsers([])}
                      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    >
                      <Text style={[styles.pickerQuickBtnText, { color: '#EF4444' }]}>Bỏ chọn</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            )}

            {/* Danh sách User */}
            {isLoadingUsers ? (
              <View style={styles.pickerLoading}>
                <ActivityIndicator size="small" color="#AD171C" />
                <Text style={styles.pickerLoadingText}>Đang tải danh sách người dùng...</Text>
              </View>
            ) : availableUsers.length === 0 ? (
              <View style={styles.pickerEmpty}>
                <Ionicons name="people-outline" size={36} color="#CBD5E1" />
                <Text style={styles.pickerEmptyText}>Không tìm thấy người dùng phù hợp</Text>
              </View>
            ) : (
              <View style={{ maxHeight: 280, position: 'relative' }}>
                <FlatList
                  data={availableUsers}
                  keyExtractor={(item) => String(item.id)}
                  showsVerticalScrollIndicator={false}
                  scrollEventThrottle={16}
                  onScroll={(e) => {
                    scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
                  }}
                  getItemLayout={(data, index) => ({
                    length: 48,
                    offset: 48 * index,
                    index,
                  })}
                  renderItem={({ item }) => {
                    const isSelected = tempSelectedUsers.some((u) => u.id === item.id);
                    return (
                      <TouchableOpacity
                        style={[styles.userRow, isSelected && styles.userRowSelected]}
                        onPress={() => handleToggleSelectUser(item)}
                        activeOpacity={0.7}
                      >
                        <View style={styles.userRowAvatar}>
                          <Text style={styles.userRowAvatarText}>
                            {item.ho_va_ten ? item.ho_va_ten.charAt(0).toUpperCase() : 'U'}
                          </Text>
                        </View>
                        <View style={styles.userRowInfo}>
                          <Text style={[styles.userRowName, isSelected && styles.userRowNameSelected]}>
                            {item.ho_va_ten}
                          </Text>
                          <Text style={styles.userRowSub} numberOfLines={1}>
                            {item.don_vi?.ten_don_vi || item.email}
                          </Text>
                        </View>
                        <View style={styles.checkboxTouchBox}>
                          <Ionicons
                            name={
                              isSinglePick
                                ? isSelected
                                  ? 'radio-button-on'
                                  : 'radio-button-off'
                                : isSelected
                                ? 'checkbox'
                                : 'square-outline'
                            }
                            size={20}
                            color={isSelected ? '#AD171C' : '#94A3B8'}
                          />
                        </View>
                      </TouchableOpacity>
                    );
                  }}
                />

                {/* Thanh vuốt chọn nhiều dọc theo cột checkbox bên phải */}
                {!isSinglePick && availableUsers.length > 0 && (
                  <View
                    {...checkboxRailPanResponder.panHandlers}
                    style={styles.checkboxSwipeRail}
                  />
                )}
              </View>
            )}

            {/* Footer Picker */}
            <View style={styles.pickerBtnRow}>
              <TouchableOpacity
                style={styles.btnModalCancel}
                onPress={() => setIsUserPickerVisible(false)}
              >
                <Text style={styles.btnModalCancelText}>Hủy</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.btnModalSubmit}
                onPress={handleConfirmPicker}
              >
                <Text style={styles.btnModalSubmitText}>
                  {isSinglePick
                    ? 'Chọn'
                    : `Xác nhận (${tempSelectedUsers.length})`}
                </Text>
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
  loadingContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    fontSize: rf(14),
    color: '#64748B',
    marginTop: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  userInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 12,
  },
  avatarWrapper: {
    position: 'relative',
    marginRight: 10,
  },
  activeDot: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#10B981',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  userTextContainer: {
    flex: 1,
  },
  welcomeText: {
    fontSize: rf(11),
    color: '#64748B',
    fontWeight: '500',
  },
  userName: {
    fontSize: rf(15),
    fontWeight: '700',
    color: '#0F172A',
  },
  userUnit: {
    fontSize: rf(11),
    color: '#94A3B8',
    marginTop: 1,
  },
  btnLogout: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F1F5F9',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 8,
    paddingHorizontal: 12,
    height: 42,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: rf(13),
    color: '#0F172A',
    paddingVertical: 0,
  },
  btnClearSearch: {
    padding: 4,
  },
  tabContainer: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 5,
  },
  tabItem: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 2,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabItemActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  tabText: {
    fontSize: rf(10.5),
    fontWeight: '600',
    color: '#64748B',
    textAlign: 'center',
    letterSpacing: -0.2,
  },
  tabTextActive: {
    color: '#FFFFFF',
  },
  tabLiveWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  liveDot: {
    width: 4.5,
    height: 4.5,
    borderRadius: 2.25,
    backgroundColor: '#EF4444',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 30,
  },
  emptyTitle: {
    fontSize: rf(16),
    fontWeight: '700',
    color: '#334155',
    marginTop: 14,
  },
  emptySubtitle: {
    fontSize: rf(13),
    color: '#94A3B8',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  errorBox: {
    alignItems: 'center',
    paddingVertical: 40,
    paddingHorizontal: 24,
  },
  errorTitle: {
    fontSize: rf(16),
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 12,
  },
  errorText: {
    fontSize: rf(13),
    color: '#64748B',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  btnRetry: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 20,
    paddingVertical: 9,
    borderRadius: 6,
    marginTop: 16,
  },
  btnRetryText: {
    color: '#FFFFFF',
    fontSize: rf(13),
    fontWeight: '600',
  },
  // Floating Action Button
  fabCreate: {
    position: 'absolute',
    bottom: 16,
    right: 20,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#AD171C',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 28,
    shadowColor: '#AD171C',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
    gap: 6,
  },
  fabCreateText: {
    color: '#FFFFFF',
    fontSize: rf(14),
    fontWeight: '700',
  },
  // Styles Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
    width: '100%',
    maxWidth: 440,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 8,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: rf(16),
    fontWeight: '700',
    color: '#0F172A',
  },
  modalFieldLabel: {
    fontSize: rf(12),
    fontWeight: '700',
    color: '#475569',
    marginBottom: 6,
  },
  modalInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: rf(13),
    color: '#0F172A',
  },
  locationModeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  locationModeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 6,
  },
  locationModeBtnActive: {
    backgroundColor: '#FDECEC',
    borderColor: '#AD171C',
  },
  locationModeBtnText: {
    fontSize: rf(12),
    color: '#64748B',
    fontWeight: '600',
  },
  locationModeBtnTextActive: {
    color: '#AD171C',
    fontWeight: '700',
  },
  dropdownContainer: {
    marginBottom: 4,
  },
  dropdownSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#F5C6C8',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  dropdownSelectorText: {
    fontSize: rf(13),
    color: '#0F172A',
    fontWeight: '600',
  },
  dropdownMenuList: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    marginTop: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
    overflow: 'hidden',
  },
  dropdownEmptyItem: {
    padding: 12,
    alignItems: 'center',
  },
  dropdownEmptyItemText: {
    fontSize: rf(12),
    color: '#94A3B8',
  },
  dropdownOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  dropdownOptionSelected: {
    backgroundColor: '#FEF5F5',
  },
  dropdownOptionTitle: {
    fontSize: rf(13),
    fontWeight: '600',
    color: '#1E293B',
  },
  dropdownOptionTitleSelected: {
    color: '#AD171C',
    fontWeight: '700',
  },
  dropdownOptionSub: {
    fontSize: rf(11),
    color: '#64748B',
    marginTop: 2,
  },
  roomBusyLine: {
    fontSize: rf(11),
    color: '#B91C1C',
    marginTop: 2,
  },
  roomBusyWarn: {
    fontSize: rf(11.5),
    color: '#B91C1C',
    marginTop: 6,
  },
  roomTagBusy: {
    fontSize: rf(11),
    fontWeight: '700',
    color: '#B91C1C',
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
    marginHorizontal: 6,
  },
  roomTagFree: {
    fontSize: rf(11),
    fontWeight: '700',
    color: '#047857',
    backgroundColor: '#D1FAE5',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
    marginHorizontal: 6,
  },
  roomChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginRight: 8,
  },
  roomChipActive: {
    backgroundColor: '#FDECEC',
    borderColor: '#E8A0A2',
  },
  roomChipText: {
    fontSize: rf(12),
    color: '#475569',
    fontWeight: '600',
  },
  roomChipTextActive: {
    color: '#AD171C',
    fontWeight: '700',
  },
  typeRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  typeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingVertical: 10,
    gap: 6,
  },
  typeBtnActive: {
    backgroundColor: '#FDECEC',
    borderColor: '#AD171C',
  },
  typeBtnText: {
    fontSize: rf(12),
    color: '#64748B',
    fontWeight: '600',
  },
  typeBtnTextActive: {
    color: '#AD171C',
    fontWeight: '700',
  },
  noDocsHint: {
    marginTop: 6,
    fontSize: rf(11.5),
    color: '#64748B',
  },
  modalBtnRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 18,
  },
  btnModalCancel: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  btnModalCancelText: {
    fontSize: rf(13),
    fontWeight: '600',
    color: '#64748B',
  },
  btnModalSubmit: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#AD171C',
  },
  btnModalSubmitText: {
    fontSize: rf(13),
    fontWeight: '700',
    color: '#FFFFFF',
  },
  // Step 2 Participants styles
  chairCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF5F5',
    borderWidth: 1,
    borderColor: '#F5C6C8',
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
  },
  chairAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#FDECEC',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  chairInfo: {
    flex: 1,
  },
  chairName: {
    fontSize: rf(13),
    fontWeight: '700',
    color: '#0F172A',
  },
  chairSub: {
    fontSize: rf(11),
    color: '#64748B',
    marginTop: 1,
  },
  secretaryHint: {
    fontSize: rf(11),
    color: '#B45309',
    lineHeight: rf(15),
    marginBottom: 6,
  },
  btnChangeChair: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#F5C6C8',
  },
  btnChangeChairText: {
    fontSize: rf(11),
    color: '#AD171C',
    fontWeight: '700',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    marginBottom: 4,
  },
  btnAddIconBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#FEF5F5',
    borderWidth: 1,
    borderColor: '#F5C6C8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnAddIconBtnConsultant: {
    backgroundColor: '#F5F3FF',
    borderColor: '#DDD6FE',
  },
  btnSectionAdd: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF5F5',
    borderWidth: 1,
    borderColor: '#F5C6C8',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    gap: 4,
  },
  btnSectionAddText: {
    fontSize: rf(11),
    color: '#AD171C',
    fontWeight: '700',
  },
  emptyParticipantBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderStyle: 'dashed',
    borderRadius: 8,
    padding: 10,
    alignItems: 'center',
  },
  emptyParticipantText: {
    fontSize: rf(11),
    color: '#94A3B8',
    textAlign: 'center',
  },
  participantChipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  participantChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 16,
    paddingLeft: 8,
    paddingRight: 6,
    paddingVertical: 4,
    gap: 5,
  },
  consultantChip: {
    backgroundColor: '#FAF5FF',
    borderColor: '#DDD6FE',
  },
  participantChipName: {
    fontSize: rf(12),
    color: '#0F172A',
    fontWeight: '600',
    maxWidth: 200,
  },
  consultantChipName: {
    color: '#6D28D9',
  },
  btnRemoveChip: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnRemoveConsultantChip: {
    backgroundColor: '#EDE9FE',
  },
  // Picker Modal styles
  pickerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  pickerContent: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 18,
    width: '100%',
    maxWidth: 400,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 10,
  },
  pickerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  pickerTitle: {
    fontSize: rf(15),
    fontWeight: '700',
    color: '#0F172A',
    flex: 1,
  },
  pickerSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 38,
    marginBottom: 12,
  },
  pickerSearchInput: {
    flex: 1,
    fontSize: rf(12),
    color: '#0F172A',
    marginLeft: 6,
    paddingVertical: 0,
  },
  pickerLoading: {
    paddingVertical: 30,
    alignItems: 'center',
  },
  pickerLoadingText: {
    fontSize: rf(12),
    color: '#64748B',
    marginTop: 8,
  },
  pickerEmpty: {
    paddingVertical: 30,
    alignItems: 'center',
  },
  pickerEmptyText: {
    fontSize: rf(12),
    color: '#94A3B8',
    marginTop: 8,
  },
  userRow: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    borderRadius: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F8FAFC',
  },
  userRowSelected: {
    backgroundColor: '#FEF5F5',
  },
  checkboxTouchBox: {
    width: 36,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxSwipeRail: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 44,
    backgroundColor: 'transparent',
    zIndex: 10,
  },
  pickerQuickRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  pickerQuickText: {
    fontSize: rf(11),
    color: '#64748B',
  },
  pickerQuickBtnText: {
    fontSize: rf(11),
    color: '#AD171C',
    fontWeight: '700',
  },
  userRowAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#FDECEC',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  userRowAvatarText: {
    fontSize: rf(12),
    fontWeight: '700',
    color: '#AD171C',
  },
  userRowInfo: {
    flex: 1,
    marginRight: 8,
  },
  userRowName: {
    fontSize: rf(13),
    fontWeight: '600',
    color: '#1E293B',
  },
  userRowNameSelected: {
    color: '#AD171C',
    fontWeight: '700',
  },
  userRowSub: {
    fontSize: rf(11),
    color: '#64748B',
    marginTop: 1,
  },
  pickerBtnRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
});

