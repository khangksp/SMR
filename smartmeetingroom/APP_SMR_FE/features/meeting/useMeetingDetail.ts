import { useMeetingRoom } from '@/hooks/useMeetingRoom';
import { useSocketEvent } from '@/hooks/useSocketEvent';
import { getAgendaItems } from '@/services/agendaService';
import {
  checkInAttendance,
  getAttendanceStats,
  updateParticipantAttendance,
} from '@/services/attendanceService';
import {
  chairReviewDocument,
  finalApproveDocument,
  forceFinalizeDocument,
  getDocuments,
  reviseDocument,
  submitDocument,
  submitDocumentFeedback,
  uploadDocument,
} from '@/services/documentService';
import { PickedFile, pickFile } from '@/utils/files';
import { endMeeting, getMeetingById, getMeetingSummary, sendInvitations, startMeeting } from '@/services/meetingService';
import {
  chairReviewMinutes,
  createDraftMinutes,
  getMeetingMinutes,
  submitMinutes,
  updateDraftMinutes,
} from '@/services/minutesService';
import { createPersonalNote, deletePersonalNote, getPersonalNotes } from '@/services/noteService';
import { getParticipants } from '@/services/participantService';
import {
  cancelSpeaking,
  decideSpeaking,
  getSpeakingRequests,
  markSpoken,
  registerSpeaking,
} from '@/services/speakingService';
import {
  castVote,
  closeVotingSession,
  createVotingSession,
  getVotingResults,
  getVotingSessions,
} from '@/services/votingService';
import { AgendaItem, AttendanceMode, AttendanceStats, AttendanceStatus, Document, Meeting, MeetingMinutes, MeetingParticipant, Opinion, PersonalNote, SeatingChart, SpeakingRequest, SupportRequest, User, VotingResult, VotingSession } from '@/types';
import { getProfileBackend } from '@/utils/auth';
import { getMeetingStatusBadge } from '@/utils/date';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Modal, Platform } from 'react-native';
import { getMeetingOpinions, createMeetingOpinion } from '@/services/opinionService';
import {
  getSupportRequests,
  createSupportRequest,
  cancelSupportRequest,
  resolveSupportRequest,
} from '@/services/supportService';
import { getMeetingSeatingChart, assignSeat, removeSeatAssignment } from '@/services/seatingService';
import { triggerHaptic } from '@/utils/haptics';

type TabKey =
  | 'AGENDA'
  | 'DOCUMENTS'
  | 'PARTICIPANTS'
  | 'SPEAKING'
  | 'VOTING'
  | 'SEATING'
  | 'OPINIONS'
  | 'SUPPORT'
  | 'MINUTES'
  | 'TASKS'
  | 'NOTES'
  | 'RECORDINGS';

/**
 * Toàn bộ state + tải dữ liệu + handler của màn hình chi tiết cuộc họp (tách từ app/meeting/[id].tsx).
 * Tabs/modals lấy qua MeetingDetailContext (xem MeetingContext.tsx) để không phải truyền hàng chục prop.
 */
export function useMeetingDetail(meetingId: number, initialTab?: string) {
  const router = useRouter();

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [agendaItems, setAgendaItems] = useState<AgendaItem[]>([]);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [participants, setParticipants] = useState<MeetingParticipant[]>([]);
  const [attendanceStats, setAttendanceStats] = useState<AttendanceStats | null>(null);
  const [speakingRequests, setSpeakingRequests] = useState<SpeakingRequest[]>([]);
  const [votingSessions, setVotingSessions] = useState<VotingSession[]>([]);
  const [votingResults, setVotingResults] = useState<Record<number, VotingResult>>({});
  const [minutes, setMinutes] = useState<MeetingMinutes | null>(null);
  const [meetingNotes, setMeetingNotes] = useState<PersonalNote[]>([]);
  const [opinions, setOpinions] = useState<Opinion[]>([]);
  const [supportRequests, setSupportRequests] = useState<SupportRequest[]>([]);
  const [seatingChart, setSeatingChart] = useState<SeatingChart | null>(null);

  const TAB_KEYS: TabKey[] = [
    'AGENDA',
    'DOCUMENTS',
    'PARTICIPANTS',
    'SPEAKING',
    'VOTING',
    'SEATING',
    'OPINIONS',
    'SUPPORT',
    'MINUTES',
    'TASKS',
    'NOTES',
    'RECORDINGS',
  ];
  // ?tab=SUPPORT... để mở thẳng 1 tab (từ push notification / deep link)
  const [activeTab, setActiveTab] = useState<TabKey>(
    initialTab && TAB_KEYS.includes(initialTab as TabKey) ? (initialTab as TabKey) : 'AGENDA',
  );
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modal State Phân chỗ ngồi
  const [isAssignSeatModalVisible, setIsAssignSeatModalVisible] = useState(false);
  const [selectedSeatUserId, setSelectedSeatUserId] = useState<number | null>(null);
  const [seatLocationInput, setSeatLocationInput] = useState('');

  // Voting UI State
  const [myVotes, setMyVotes] = useState<Record<number, string>>({});
  const [timeRemaining, setTimeRemaining] = useState<number>(0);
  const timerRef = useRef<any>(null);

  // Modal State cho Góp ý / Từ chối / Tạo biểu quyết
  const [modalType, setModalType] = useState<
    'FEEDBACK' | 'REJECT_REVIEW' | 'SUBMIT_DOC' | 'REVISE' | 'CREATE_VOTE' | null
  >(null);
  const [selectedDoc, setSelectedDoc] = useState<Document | null>(null);
  const [modalInputText, setModalInputText] = useState('');
  // File đính kèm cho modal FEEDBACK (file góp ý) / REVISE (bản chỉnh sửa mới) — tuỳ chọn
  const [modalFile, setModalFile] = useState<PickedFile | null>(null);
  const [previewDoc, setPreviewDoc] = useState<Document | null>(null);

  // Modal State Biên bản cuộc họp
  const [isEditMinutesModalVisible, setIsEditMinutesModalVisible] = useState(false);
  const [editNoiDungChinh, setEditNoiDungChinh] = useState('');
  const [editYKienThaoLuan, setEditYKienThaoLuan] = useState('');
  const [editKetLuanChuTri, setEditKetLuanChuTri] = useState('');

  // Modal State Ghi chú cá nhân trong cuộc họp
  const [isAddNoteModalVisible, setIsAddNoteModalVisible] = useState(false);
  const [newNoteContent, setNewNoteContent] = useState('');
  const [newNotePageNumber, setNewNotePageNumber] = useState('1');
  const [selectedNoteDocId, setSelectedNoteDocId] = useState<number | null>(null);

  // Modal State Ý kiến thảo luận
  const [isAddOpinionModalVisible, setIsAddOpinionModalVisible] = useState(false);
  const [newOpinionContent, setNewOpinionContent] = useState('');
  const [selectedOpinionDocId, setSelectedOpinionDocId] = useState<number | null>(null);

  // Modal State Hỗ trợ kỹ thuật phòng họp
  const [isAddSupportModalVisible, setIsAddSupportModalVisible] = useState(false);
  const [newSupportContent, setNewSupportContent] = useState('');
  const [newSupportLocation, setNewSupportLocation] = useState('');

  const [isResolveSupportModalVisible, setIsResolveSupportModalVisible] = useState(false);
  const [selectedSupportRequest, setSelectedSupportRequest] = useState<SupportRequest | null>(null);
  const [resolveNote, setResolveNote] = useState('');

  // Form tạo phiên biểu quyết mới
  const [newVoteTitle, setNewVoteTitle] = useState('');
  const [newVoteOptions, setNewVoteOptions] = useState<string[]>(['Đồng ý', 'Không đồng ý']);
  const [newVoteDuration, setNewVoteDuration] = useState('60');


  const loadMeetingData = useCallback(
    async (showLoading = true) => {
      if (showLoading) setIsLoading(true);
      setErrorMsg(null);

      try {
        // 1. Tải thông tin người dùng hiện tại
        try {
          const u = await getProfileBackend();
          setCurrentUser(u);
        } catch (uErr: any) {
          console.warn('[MeetingDetail] Lỗi load user:', uErr.message);
        }

        // 2. Gọi song song các API thật từ Backend
        try {
          const [summaryRes, attRes, spkRes, voteRes, minRes, noteRes, opRes, supRes, seatRes] =
            await Promise.allSettled([
              getMeetingSummary(meetingId),
              getAttendanceStats(meetingId),
              getSpeakingRequests(meetingId),
              getVotingSessions(meetingId),
              getMeetingMinutes(meetingId),
              getPersonalNotes(meetingId),
              getMeetingOpinions(meetingId),
              getSupportRequests(meetingId),
              getMeetingSeatingChart(meetingId),
            ]);

          // Xử lý kết quả summary
          if (summaryRes.status === 'fulfilled' && summaryRes.value?.meeting) {
            setMeeting(summaryRes.value.meeting);
            setAgendaItems(summaryRes.value.agenda_items || []);
            setDocuments(summaryRes.value.documents || []);
            setParticipants(summaryRes.value.participants || []);
          } else {
            // Fallback các API lẻ
            const [mRes, pRes, aRes, dRes] = await Promise.all([
              getMeetingById(meetingId),
              getParticipants(meetingId),
              getAgendaItems(meetingId),
              getDocuments(meetingId),
            ]);
            setMeeting(mRes);
            setParticipants(pRes || []);
            setAgendaItems(aRes || []);
            setDocuments(dRes || []);
          }

          // Xử lý thống kê điểm danh
          if (attRes.status === 'fulfilled') {
            setAttendanceStats(attRes.value);
          }

          // Xử lý danh sách phát biểu
          if (spkRes.status === 'fulfilled') {
            setSpeakingRequests(Array.isArray(spkRes.value) ? spkRes.value : []);
          }

          // Xử lý danh sách biểu quyết
          if (voteRes.status === 'fulfilled') {
            const sessions = Array.isArray(voteRes.value) ? voteRes.value : [];
            setVotingSessions(sessions);

            // Tải kết quả chi tiết cho các phiên
            sessions.forEach((s) => {
              getVotingResults(meetingId, s.id)
                .then((res) => {
                  setVotingResults((prev) => ({ ...prev, [s.id]: res }));
                })
                .catch(() => {});
            });
          }

          // Xử lý Biên bản cuộc họp
          if (minRes.status === 'fulfilled') {
            setMinutes(minRes.value);
          }

          // Xử lý Ghi chú cá nhân
          if (noteRes.status === 'fulfilled') {
            setMeetingNotes(Array.isArray(noteRes.value) ? noteRes.value : []);
          }

          // Xử lý Ý kiến thảo luận
          if (opRes.status === 'fulfilled') {
            setOpinions(Array.isArray(opRes.value) ? opRes.value : []);
          }

          // Xử lý Yêu cầu hỗ trợ phòng họp
          if (supRes.status === 'fulfilled') {
            setSupportRequests(Array.isArray(supRes.value) ? supRes.value : []);
          }

          // Xử lý Sơ đồ chỗ ngồi
          if (seatRes.status === 'fulfilled') {
            setSeatingChart(seatRes.value);
          }
        } catch (innerErr: any) {
          throw innerErr;
        }
      } catch (error: any) {
        console.error('[MeetingDetail] Lỗi tải dữ liệu thật từ Backend:', error.message);
        setErrorMsg(error.message || 'Không thể tải thông tin cuộc họp từ máy chủ.');
        setMeeting(null);
        setAgendaItems([]);
        setDocuments([]);
        setParticipants([]);
        setSpeakingRequests([]);
        setVotingSessions([]);
        setMinutes(null);
        setMeetingNotes([]);
        setOpinions([]);
        setSupportRequests([]);
        setSeatingChart(null);
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [meetingId],
  );

  useEffect(() => {
    loadMeetingData();
  }, [loadMeetingData]);

  // ---- Realtime: join room cuộc họp, ai thao tác gì (web/app khác) thì tải lại phần liên quan.
  // Gom các event dồn dập trong 400ms thành 1 lần tải để không gọi 10 API liên tục.
  useMeetingRoom(meetingId);
  const reloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleReload = useCallback(() => {
    if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
    reloadTimerRef.current = setTimeout(() => loadMeetingData(false), 400);
  }, [loadMeetingData]);
  const onMeetingEvent = (data: { meeting_id?: number }) => {
    if (!data || data.meeting_id === undefined || data.meeting_id === meetingId) scheduleReload();
  };
  useSocketEvent('connect', () => scheduleReload()); // vừa nối lại sau khi rớt mạng: lấy những gì đã lỡ
  useSocketEvent('attendance_updated', () => scheduleReload());
  useSocketEvent('speaking_queue_updated', () => scheduleReload());
  useSocketEvent('voting_started', () => scheduleReload());
  useSocketEvent('voting_results_updated', () => scheduleReload());
  useSocketEvent('voting_closed', () => scheduleReload());
  useSocketEvent('mic_state_changed', () => scheduleReload());
  useSocketEvent('screen_share_changed', () => scheduleReload());
  useSocketEvent<{ meeting_id: number }>('support_request_updated', onMeetingEvent);
  useSocketEvent<{ meeting_id: number }>('seating_chart_updated', onMeetingEvent);
  useSocketEvent<{ meeting_id: number }>('document_updated', onMeetingEvent);
  useSocketEvent<{ meeting_id: number }>('minutes_updated', onMeetingEvent);
  useSocketEvent<{ meeting_id: number }>('meeting_status_changed', onMeetingEvent);

  // Đồng hồ đếm ngược cho phiên biểu quyết đang diễn ra
  const activeSession = votingSessions.find((s) => s.trang_thai === 'DANG_DIEN_RA');

  useEffect(() => {
    if (timerRef.current) clearInterval(timerRef.current);

    if (activeSession && activeSession.started_at) {
      const startTime = new Date(activeSession.started_at).getTime();
      const endTime = startTime + (activeSession.thoi_luong_giay || 60) * 1000;

      const updateTimer = () => {
        const remaining = Math.max(0, Math.floor((endTime - Date.now()) / 1000));
        setTimeRemaining(remaining);
        if (remaining <= 0) {
          clearInterval(timerRef.current);
          // Load lại dữ liệu khi hết giờ
          getVotingResults(meetingId, activeSession.id).then((res) => {
            setVotingResults((prev) => ({ ...prev, [activeSession.id]: res }));
          });
        }
      };

      updateTimer();
      timerRef.current = setInterval(updateTimer, 1000);
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [activeSession, meetingId]);

  const onRefresh = () => {
    setIsRefreshing(true);
    triggerHaptic('light');
    loadMeetingData(false);
  };

  // Xác định vai trò của user hiện tại trong cuộc họp
  const myParticipant = participants.find((p) => p.user_id === currentUser?.id);
  // Theo đúng vai trong cuộc họp như BE: người tạo họp mà chỉ là Thành viên thì không có quyền quản lý.
  const isChair = Boolean(myParticipant?.roles?.includes('CHU_TRI'));
  const isSecretary = Boolean(myParticipant?.roles?.includes('THU_KY') || isChair);
  const isConsultant = Boolean(myParticipant?.roles?.includes('DON_VI_THAM_VAN'));
  const isAssistant = Boolean(myParticipant?.roles?.includes('HO_TRO_DIEU_HANH'));
  const canManageAttendance = isChair || isSecretary || isAssistant;

  // Yêu cầu phát biểu của user hiện tại
  const mySpeakingRequest = speakingRequests.find(
    (r) => r.user_id === currentUser?.id && ['DANG_CHO', 'DA_CHAP_NHAN'].includes(r.trang_thai),
  );

  // ==========================================
  // Xử lý Biểu quyết (Voting Actions)
  // ==========================================

  const handleCastVote = async (sessionId: number, option: string) => {
    triggerHaptic('medium');
    setIsActionLoading(true);
    try {
      await castVote(meetingId, sessionId, option);
      triggerHaptic('success');
      setMyVotes((prev) => ({ ...prev, [sessionId]: option }));
      Alert.alert('Thành công', `Bạn đã bỏ phiếu: "${option}"`);
      // Cập nhật lại kết quả
      const res = await getVotingResults(meetingId, sessionId);
      setVotingResults((prev) => ({ ...prev, [sessionId]: res }));
    } catch (err: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi bỏ phiếu', err.message || 'Không thể gửi phiếu bầu.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleCloseVoteEarly = async (sessionId: number) => {
    triggerHaptic('medium');
    Alert.alert('Đóng phiên biểu quyết', 'Bạn có chắc chắn muốn đóng phiên biểu quyết sớm?', [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Đóng phiên',
        style: 'destructive',
        onPress: async () => {
          setIsActionLoading(true);
          try {
            await closeVotingSession(meetingId, sessionId);
            triggerHaptic('success');
            Alert.alert('Thành công', 'Đã đóng phiên biểu quyết.');
            loadMeetingData(false);
          } catch (e: any) {
            triggerHaptic('error');
            Alert.alert('Lỗi', e.message || 'Không thể đóng phiên.');
          } finally {
            setIsActionLoading(false);
          }
        },
      },
    ]);
  };

  const handleCreateVoteSubmit = async () => {
    if (!newVoteTitle.trim()) {
      Alert.alert('Thông báo', 'Vui lòng nhập tiêu đề biểu quyết.');
      return;
    }

    const validOptions = newVoteOptions.map((o) => o.trim()).filter((o) => o.length > 0);
    if (validOptions.length < 2) {
      Alert.alert('Thông báo', 'Cần ít nhất 2 phương án lựa chọn.');
      return;
    }

    const durationNum = parseInt(newVoteDuration, 10) || 60;

    setIsActionLoading(true);
    try {
      await createVotingSession(meetingId, {
        tieu_de: newVoteTitle.trim(),
        cac_lua_chon: validOptions,
        thoi_luong_giay: durationNum,
      });
      triggerHaptic('success');
      Alert.alert('Thành công', 'Đã mở phiên biểu quyết mới cho cuộc họp!');
      setModalType(null);
      setNewVoteTitle('');
      setNewVoteOptions(['Đồng ý', 'Không đồng ý']);
      setNewVoteDuration('60');
      loadMeetingData(false);
    } catch (err: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi tạo biểu quyết', err.message || 'Không thể tạo phiên.');
    } finally {
      setIsActionLoading(false);
    }
  };

  // ==========================================
  // Xử lý Điểm danh (Attendance Actions)
  // ==========================================

  const handleSelfCheckIn = async (status: AttendanceStatus, hinhThuc?: AttendanceMode) => {
    triggerHaptic('medium');
    setIsActionLoading(true);
    try {
      await checkInAttendance(meetingId, status, hinhThuc);
      triggerHaptic('success');
      Alert.alert(
        'Thành công',
        status !== 'CO_MAT'
          ? 'Đã cập nhật trạng thái vắng mặt.'
          : hinhThuc === 'TRUC_TUYEN'
            ? 'Bạn đã điểm danh trực tuyến.'
            : 'Bạn đã điểm danh có mặt tại phòng.',
      );
      loadMeetingData(false);
    } catch (err: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi điểm danh', err.message || 'Không thể thực hiện điểm danh.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleQuickCheckInOther = (participant: MeetingParticipant, newStatus: AttendanceStatus) => {
    triggerHaptic('medium');
    const label = newStatus === 'CO_MAT' ? 'Có mặt' : 'Vắng mặt';
    Alert.alert('Điểm danh thành viên', `Đánh dấu "${participant.user?.ho_va_ten}" là [${label}]?`, [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Xác nhận',
        onPress: async () => {
          setIsActionLoading(true);
          try {
            await updateParticipantAttendance(meetingId, participant.id, newStatus);
            triggerHaptic('success');
            loadMeetingData(false);
          } catch (e: any) {
            triggerHaptic('error');
            Alert.alert('Lỗi', e.message || 'Không thể cập nhật điểm danh.');
          } finally {
            setIsActionLoading(false);
          }
        },
      },
    ]);
  };

  // ==========================================
  // Xử lý Phát biểu (Speaking Actions)
  // ==========================================

  const handleRegisterSpeaking = async () => {
    triggerHaptic('medium');
    setIsActionLoading(true);
    try {
      await registerSpeaking(meetingId);
      triggerHaptic('success');
      Alert.alert('Thành công', 'Đã đăng ký vào hàng chờ phát biểu. Vui lòng đợi Chủ trì duyệt.');
      loadMeetingData(false);
    } catch (err: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi', err.message || 'Không thể đăng ký phát biểu.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleCancelSpeaking = async (requestId: number) => {
    triggerHaptic('medium');
    setIsActionLoading(true);
    try {
      await cancelSpeaking(meetingId, requestId);
      triggerHaptic('success');
      Alert.alert('Thành công', 'Đã hủy yêu cầu phát biểu.');
      loadMeetingData(false);
    } catch (err: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi', err.message || 'Không thể hủy yêu cầu.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleDecideSpeaking = async (requestId: number, approved: boolean) => {
    triggerHaptic('medium');
    setIsActionLoading(true);
    try {
      await decideSpeaking(meetingId, requestId, approved);
      triggerHaptic('success');
      Alert.alert(
        'Thành công',
        approved ? 'Đã cho phép thành viên phát biểu.' : 'Đã từ chối yêu cầu phát biểu.',
      );
      loadMeetingData(false);
    } catch (err: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi', err.message || 'Xử lý thất bại.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleMarkSpoken = async (requestId: number) => {
    triggerHaptic('medium');
    setIsActionLoading(true);
    try {
      await markSpoken(meetingId, requestId);
      triggerHaptic('success');
      Alert.alert('Thành công', 'Đã đánh dấu hoàn thành lượt phát biểu.');
      loadMeetingData(false);
    } catch (err: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi', err.message || 'Xử lý thất bại.');
    } finally {
      setIsActionLoading(false);
    }
  };

  // ==========================================
  // Xử lý Bắt đầu / Kết thúc cuộc họp
  // ==========================================

  const handleStartMeeting = async () => {
    triggerHaptic('medium');
    Alert.alert('Bắt đầu cuộc họp', 'Bạn có chắc chắn muốn bắt đầu cuộc họp ngay bây giờ?', [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Bắt đầu',
        onPress: async () => {
          setIsActionLoading(true);
          try {
            await startMeeting(meetingId);
            triggerHaptic('success');
            Alert.alert('Thành công', 'Cuộc họp đã chính thức bắt đầu.');
            loadMeetingData(false);
          } catch (err: any) {
            triggerHaptic('error');
            Alert.alert('Không thể bắt đầu', err.message || 'Có lỗi xảy ra.');
          } finally {
            setIsActionLoading(false);
          }
        },
      },
    ]);
  };

  const handleSendInvitesNoDocs = () => {
    triggerHaptic('medium');
    Alert.alert(
      'Gửi thư mời?',
      'Cuộc họp này chưa có tài liệu nào. Gửi thư mời ngay thì mọi người được báo lịch họp và có thể bắt đầu họp. ' +
        'Nếu cần tài liệu, hãy tải tài liệu lên trước — thư mời sẽ tự gửi khi tài liệu được chốt.',
      [
        { text: 'Đóng', style: 'cancel' },
        {
          text: 'Gửi thư mời',
          onPress: async () => {
            setIsActionLoading(true);
            try {
              await sendInvitations(meetingId);
              triggerHaptic('success');
              Alert.alert('Đã gửi thư mời', 'Cuộc họp chuyển sang Đã lên lịch.');
              loadMeetingData(false);
            } catch (err: any) {
              triggerHaptic('error');
              Alert.alert('Không gửi được', err.message || 'Có lỗi xảy ra.');
            } finally {
              setIsActionLoading(false);
            }
          },
        },
      ],
    );
  };

  const handleEndMeeting = async () => {
    triggerHaptic('medium');
    Alert.alert('Kết thúc cuộc họp', 'Bạn có chắc chắn muốn kết thúc cuộc họp này?', [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Kết thúc',
        style: 'destructive',
        onPress: async () => {
          setIsActionLoading(true);
          try {
            await endMeeting(meetingId);
            triggerHaptic('success');
            Alert.alert('Thành công', 'Cuộc họp đã kết thúc.');
            loadMeetingData(false);
          } catch (err: any) {
            triggerHaptic('error');
            Alert.alert('Không thể kết thúc', err.message || 'Có lỗi xảy ra.');
          } finally {
            setIsActionLoading(false);
          }
        },
      },
    ]);
  };

  // ==========================================
  // Xử lý Vòng đời Tài liệu
  // ==========================================

  // Gửi duyệt kèm lời nhắn (tuỳ chọn) — bị trả về rồi thì ghi đã sửa gì để Chủ trì khỏi đoán.
  const handleSubmitDoc = async (doc: Document) => {
    triggerHaptic('medium');
    setSelectedDoc(doc);
    setModalInputText('');
    setModalType('SUBMIT_DOC');
  };

  const handleChairReview = async (doc: Document, approved: boolean, skipConsultation: boolean) => {
    triggerHaptic('medium');
    if (!approved) {
      setSelectedDoc(doc);
      setModalInputText('');
      setModalType('REJECT_REVIEW');
      return;
    }

    const title = skipConsultation ? 'Chốt tài liệu luôn' : 'Duyệt & Chuyển sang tham vấn';
    const message = skipConsultation
      ? `Chốt trực tiếp "${doc.tieu_de}" mà không cần qua bước lấy ý kiến tham vấn?`
      : `Duyệt sơ bộ và mở quyền góp ý cho Đơn vị tham vấn?`;

    Alert.alert(title, message, [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Đồng ý',
        onPress: async () => {
          setIsActionLoading(true);
          try {
            await chairReviewDocument(meetingId, doc.id, {
              approved: true,
              skip_consultation: skipConsultation,
            });
            triggerHaptic('success');
            Alert.alert(
              'Thành công',
              skipConsultation
                ? 'Đã chốt tài liệu thành công!'
                : 'Đã chuyển tài liệu sang trạng thái tham vấn.',
            );
            loadMeetingData(false);
          } catch (e: any) {
            triggerHaptic('error');
            Alert.alert('Lỗi', e.message || 'Xử lý duyệt thất bại.');
          } finally {
            setIsActionLoading(false);
          }
        },
      },
    ]);
  };

  const handleFinalApprove = async (doc: Document) => {
    triggerHaptic('medium');
    Alert.alert('Phê duyệt chốt', `Phê duyệt chính thức tài liệu "${doc.tieu_de}"?`, [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Phê duyệt',
        onPress: async () => {
          setIsActionLoading(true);
          try {
            await finalApproveDocument(meetingId, doc.id);
            triggerHaptic('success');
            Alert.alert('Thành công', 'Tài liệu đã được phê duyệt chốt.');
            loadMeetingData(false);
          } catch (e: any) {
            triggerHaptic('error');
            Alert.alert('Lỗi', e.message || 'Phê duyệt thất bại.');
          } finally {
            setIsActionLoading(false);
          }
        },
      },
    ]);
  };

  const handleForceFinalize = async (doc: Document) => {
    triggerHaptic('medium');
    Alert.alert(
      'Chốt nhanh tài liệu',
      `Chốt ngay tài liệu "${doc.tieu_de}" ở trạng thái hiện tại và bỏ qua các bước còn lại?`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Chốt ngay',
          style: 'destructive',
          onPress: async () => {
            setIsActionLoading(true);
            try {
              await forceFinalizeDocument(meetingId, doc.id);
              triggerHaptic('success');
              Alert.alert('Thành công', 'Đã chốt tài liệu.');
              loadMeetingData(false);
            } catch (e: any) {
              triggerHaptic('error');
              Alert.alert('Lỗi', e.message || 'Không thể chốt tài liệu.');
            } finally {
              setIsActionLoading(false);
            }
          },
        },
      ],
    );
  };

  const handleModalSubmit = async () => {
    if (!selectedDoc) return;
    if (modalType !== 'SUBMIT_DOC' && !modalInputText.trim()) {
      Alert.alert('Thông báo', 'Vui lòng nhập nội dung.');
      return;
    }

    setIsActionLoading(true);
    try {
      if (modalType === 'SUBMIT_DOC') {
        await submitDocument(meetingId, selectedDoc.id, modalInputText.trim());
        Alert.alert('Thành công', 'Tài liệu đã được gửi cho Chủ trì duyệt.');
      } else if (modalType === 'REJECT_REVIEW') {
        await chairReviewDocument(meetingId, selectedDoc.id, {
          approved: false,
          comment: modalInputText.trim(),
        });
        Alert.alert('Thành công', 'Đã gửi yêu cầu chỉnh sửa cho Thư ký.');
      } else if (modalType === 'FEEDBACK') {
        await submitDocumentFeedback(meetingId, selectedDoc.id, modalInputText.trim(), modalFile);
        Alert.alert('Thành công', 'Ý kiến đóng góp của bạn đã được gửi.');
      } else if (modalType === 'REVISE') {
        await reviseDocument(meetingId, selectedDoc.id, modalInputText.trim(), modalFile);
        Alert.alert('Thành công', 'Đã nộp bản chỉnh sửa mới cho Chủ trì duyệt cuối.');
      }
      triggerHaptic('success');
      setModalType(null);
      setSelectedDoc(null);
      setModalFile(null);
      loadMeetingData(false);
    } catch (e: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi', e.message || 'Xử lý thất bại.');
    } finally {
      setIsActionLoading(false);
    }
  };

  /** Chọn file đính kèm cho modal góp ý / hoàn thiện (hộp thoại chọn file hệ thống). */
  const handlePickModalFile = async () => {
    try {
      const files = await pickFile({
        type: [
          'application/pdf',
          'application/msword',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'application/vnd.ms-excel',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-powerpoint',
          'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          'text/plain',
          'image/*',
        ],
      });
      if (files && files[0]) setModalFile(files[0]);
    } catch (e: any) {
      Alert.alert('Không chọn được file', e?.message || 'Vui lòng thử lại.');
    }
  };

  /**
   * Thư ký tải tài liệu mới: chọn nhiều file, mỗi file = 1 tài liệu, tiêu đề = tên file bỏ đuôi.
   * Gửi tuần tự (BE nhận 1 file/request); lỗi ở file nào thì báo và dừng, các file trước vẫn đã lên.
   */
  const handleUploadDocuments = async () => {
    let files: PickedFile[] | null = null;
    try {
      files = await pickFile({ multiple: true });
    } catch (e: any) {
      Alert.alert('Không chọn được file', e?.message || 'Vui lòng thử lại.');
      return;
    }
    if (!files || files.length === 0) return;
    setIsActionLoading(true);
    let done = 0;
    try {
      for (const f of files) {
        const title = f.name.replace(/\.[^.]+$/, '');
        await uploadDocument(meetingId, title, f);
        done += 1;
      }
      triggerHaptic('success');
      Alert.alert('Thành công', done === 1 ? 'Đã tải tài liệu lên.' : `Đã tải lên ${done} tài liệu.`);
    } catch (e: any) {
      triggerHaptic('error');
      Alert.alert(
        'Tải lên thất bại',
        done > 0
          ? `Đã tải ${done}/${files.length} file. Lỗi: ${e.message}`
          : e.message || 'Vui lòng thử lại.',
      );
    } finally {
      setIsActionLoading(false);
      loadMeetingData(false);
    }
  };

  // ==========================================
  // Xử lý Biên bản cuộc họp (Meeting Minutes Actions)
  // ==========================================

  const handleCreateMinutes = async () => {
    triggerHaptic('medium');
    setIsActionLoading(true);
    try {
      const newMinutes = await createDraftMinutes(meetingId);
      triggerHaptic('success');
      setMinutes(newMinutes);
      Alert.alert('Thành công', 'Đã khởi tạo bản dự thảo biên bản cuộc họp.');
      loadMeetingData(false);
    } catch (e: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi', e.message || 'Không thể tạo dự thảo biên bản.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleOpenEditMinutesModal = () => {
    if (!minutes) return;
    setEditNoiDungChinh(minutes.noi_dung_chinh || '');
    setEditYKienThaoLuan(minutes.y_kien_thao_luan || '');
    setEditKetLuanChuTri(minutes.ket_luan_chu_tri || '');
    setIsEditMinutesModalVisible(true);
  };

  const handleSaveMinutesContent = async () => {
    setIsActionLoading(true);
    try {
      const updated = await updateDraftMinutes(meetingId, {
        noi_dung_chinh: editNoiDungChinh,
        y_kien_thao_luan: editYKienThaoLuan,
        ket_luan_chu_tri: editKetLuanChuTri,
      });
      triggerHaptic('success');
      setMinutes(updated);
      setIsEditMinutesModalVisible(false);
      Alert.alert('Thành công', 'Đã lưu nội dung biên bản.');
      loadMeetingData(false);
    } catch (e: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi', e.message || 'Không thể cập nhật biên bản.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleSubmitMinutesToChair = async () => {
    triggerHaptic('medium');
    Alert.alert('Nộp duyệt biên bản', 'Bạn có chắc muốn nộp biên bản cuộc họp này cho Chủ trì phê duyệt?', [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Nộp duyệt',
        onPress: async () => {
          setIsActionLoading(true);
          try {
            const res = await submitMinutes(meetingId);
            triggerHaptic('success');
            setMinutes(res);
            Alert.alert('Thành công', 'Đã nộp biên bản cho Chủ trì phê duyệt.');
            loadMeetingData(false);
          } catch (e: any) {
            triggerHaptic('error');
            Alert.alert('Lỗi', e.message || 'Không thể nộp duyệt biên bản.');
          } finally {
            setIsActionLoading(false);
          }
        },
      },
    ]);
  };

  const handleChairReviewMinutes = async (approved: boolean) => {
    triggerHaptic('medium');
    const title = approved ? 'Phê duyệt biên bản' : 'Yêu cầu chỉnh sửa lại';
    const msg = approved
      ? 'Phê duyệt chính thức và ban hành biên bản cuộc họp này?'
      : 'Chuyển biên bản về trạng thái Dự thảo để Thư ký chỉnh sửa lại?';

    Alert.alert(title, msg, [
      { text: 'Hủy', style: 'cancel' },
      {
        text: approved ? 'Phê duyệt' : 'Yêu cầu sửa',
        style: approved ? 'default' : 'destructive',
        onPress: async () => {
          setIsActionLoading(true);
          try {
            const res = await chairReviewMinutes(meetingId, approved);
            triggerHaptic('success');
            setMinutes(res);
            Alert.alert(
              'Thành công',
              approved ? 'Đã phê duyệt biên bản cuộc họp!' : 'Đã yêu cầu Thư ký chỉnh sửa lại.',
            );
            loadMeetingData(false);
          } catch (e: any) {
            triggerHaptic('error');
            Alert.alert('Lỗi', e.message || 'Xử lý duyệt thất bại.');
          } finally {
            setIsActionLoading(false);
          }
        },
      },
    ]);
  };

  // ==========================================
  // Xử lý Ghi chú cá nhân trong cuộc họp
  // ==========================================

  const handleAddGeneralNote = async () => {
    if (!newNoteContent.trim()) {
      Alert.alert('Thông báo', 'Vui lòng nhập nội dung ghi chú.');
      return;
    }

    setIsActionLoading(true);
    try {
      // BE: page_number chỉ có nghĩa khi gắn với document_id; bỏ trống số trang = ghi chú chung.
      const pageNum = parseInt(newNotePageNumber, 10);
      const hasPage = selectedNoteDocId != null && !isNaN(pageNum) && pageNum >= 1;
      await createPersonalNote(meetingId, {
        noi_dung: newNoteContent.trim(),
        document_id: selectedNoteDocId,
        ...(hasPage ? { page_number: pageNum } : {}),
      });
      triggerHaptic('success');
      setNewNoteContent('');
      setSelectedNoteDocId(null);
      setIsAddNoteModalVisible(false);
      Alert.alert('Thành công', 'Đã lưu ghi chú cá nhân của bạn.');
      loadMeetingData(false);
    } catch (e: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi', e.message || 'Không thể lưu ghi chú.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleDeleteGeneralNote = (noteId: number) => {
    triggerHaptic('medium');
    Alert.alert('Xác nhận xóa', 'Bạn có chắc chắn muốn xóa ghi chú này không?', [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Xóa',
        style: 'destructive',
        onPress: async () => {
          setIsActionLoading(true);
          try {
            await deletePersonalNote(meetingId, noteId);
            triggerHaptic('success');
            loadMeetingData(false);
          } catch (e: any) {
            triggerHaptic('error');
            Alert.alert('Lỗi', e.message || 'Không thể xóa ghi chú.');
          } finally {
            setIsActionLoading(false);
          }
        },
      },
    ]);
  };

  // ==========================================
  // Xử lý Ý kiến thảo luận (Opinions Actions)
  // ==========================================

  const handleAddOpinion = async () => {
    if (!newOpinionContent.trim()) {
      Alert.alert('Thông báo', 'Vui lòng nhập nội dung ý kiến.');
      return;
    }

    setIsActionLoading(true);
    try {
      await createMeetingOpinion(meetingId, {
        noi_dung: newOpinionContent.trim(),
        document_id: selectedOpinionDocId,
      });
      triggerHaptic('success');
      setNewOpinionContent('');
      setSelectedOpinionDocId(null);
      setIsAddOpinionModalVisible(false);
      Alert.alert('Thành công', 'Ý kiến đóng góp của bạn đã được gửi công khai.');
      loadMeetingData(false);
    } catch (e: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi', e.message || 'Không thể gửi ý kiến đóng góp.');
    } finally {
      setIsActionLoading(false);
    }
  };

  // ==========================================
  // Xử lý Hỗ trợ kỹ thuật phòng họp (Support Request Actions)
  // ==========================================

  /** Mở form yêu cầu hỗ trợ — vị trí tự điền bằng ghế người dùng đã đặt (nếu có), vẫn sửa được. */
  const openSupportModal = () => {
    triggerHaptic('medium');
    const mySeat = seatingChart?.assignments?.find((a) => a.user_id === currentUser?.id);
    setNewSupportContent('');
    setNewSupportLocation(mySeat ? `Ghế ${mySeat.vi_tri}` : '');
    setIsAddSupportModalVisible(true);
  };

  const handleAddSupportRequest = async () => {
    if (!newSupportContent.trim()) {
      Alert.alert('Thông báo', 'Vui lòng nhập nội dung cần hỗ trợ.');
      return;
    }

    setIsActionLoading(true);
    try {
      await createSupportRequest(meetingId, {
        noi_dung: newSupportContent.trim(),
        dia_diem: newSupportLocation.trim() || undefined,
      });
      triggerHaptic('success');
      setNewSupportContent('');
      setNewSupportLocation('');
      setIsAddSupportModalVisible(false);
      Alert.alert('Thành công', 'Yêu cầu hỗ trợ đã được gửi tới Ban điều hành.');
      loadMeetingData(false);
    } catch (e: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi', e.message || 'Không thể gửi yêu cầu hỗ trợ.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleCancelSupportRequest = async (requestId: number) => {
    triggerHaptic('medium');
    Alert.alert('Xác nhận hủy', 'Bạn có chắc chắn muốn hủy yêu cầu hỗ trợ này không?', [
      { text: 'Không', style: 'cancel' },
      {
        text: 'Hủy yêu cầu',
        style: 'destructive',
        onPress: async () => {
          setIsActionLoading(true);
          try {
            await cancelSupportRequest(meetingId, requestId);
            triggerHaptic('success');
            Alert.alert('Thành công', 'Đã hủy yêu cầu hỗ trợ.');
            loadMeetingData(false);
          } catch (e: any) {
            triggerHaptic('error');
            Alert.alert('Lỗi', e.message || 'Không thể hủy yêu cầu.');
          } finally {
            setIsActionLoading(false);
          }
        },
      },
    ]);
  };

  const handleOpenResolveModal = (req: SupportRequest) => {
    triggerHaptic('light');
    setSelectedSupportRequest(req);
    setResolveNote('');
    setIsResolveSupportModalVisible(true);
  };

  const handleConfirmResolveSupport = async () => {
    if (!selectedSupportRequest) return;

    setIsActionLoading(true);
    try {
      await resolveSupportRequest(meetingId, selectedSupportRequest.id, resolveNote.trim() || undefined);
      triggerHaptic('success');
      setIsResolveSupportModalVisible(false);
      setSelectedSupportRequest(null);
      Alert.alert('Thành công', 'Đã đánh dấu hỗ trợ kỹ thuật hoàn tất.');
      loadMeetingData(false);
    } catch (e: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi', e.message || 'Không thể cập nhật trạng thái hỗ trợ.');
    } finally {
      setIsActionLoading(false);
    }
  };

  // ==========================================
  // Xử lý Sơ đồ chỗ ngồi (Seating Chart Actions)
  // ==========================================

  const handleAssignSeat = async () => {
    if (!selectedSeatUserId) {
      Alert.alert('Thông báo', 'Vui lòng chọn đại biểu cần phân chỗ.');
      return;
    }
    if (!seatLocationInput.trim()) {
      Alert.alert('Thông báo', 'Vui lòng chọn ghế cho đại biểu.');
      return;
    }

    setIsActionLoading(true);
    try {
      await assignSeat(meetingId, {
        user_id: selectedSeatUserId,
        vi_tri: seatLocationInput.trim(),
      });
      triggerHaptic('success');
      setIsAssignSeatModalVisible(false);
      setSelectedSeatUserId(null);
      setSeatLocationInput('');
      Alert.alert('Thành công', 'Đã phân bổ chỗ ngồi cho đại biểu.');
      loadMeetingData(false);
    } catch (e: any) {
      triggerHaptic('error');
      Alert.alert('Lỗi', e.message || 'Không thể phân chỗ ngồi.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const seatLayout =
    seatingChart?.layout &&
    Array.isArray((seatingChart.layout as any).seats) &&
    (seatingChart.layout as any).seats.length > 0
      ? (seatingChart.layout as import('@/types').SeatingLayout)
      : null;
  const myAssignment = seatingChart?.assignments?.find((a) => a.user_id === currentUser?.id);

  /** Người tham dự bấm 1 ghế trống trên sơ đồ → tự đăng ký (kiểu chọn ghế đặt vé). */
  const handleSelfRegisterSeat = (seatLabel: string) => {
    triggerHaptic('light');
    Alert.alert(
      myAssignment ? `Đổi sang ghế ${seatLabel}?` : `Đăng ký ghế ${seatLabel}?`,
      myAssignment
        ? `Bạn đang ở ghế ${myAssignment.vi_tri}. Ghế cũ sẽ được trả lại cho người khác.`
        : 'Ghế sẽ được giữ cho bạn. Bấm lại vào ghế của mình nếu muốn bỏ.',
      [
        { text: 'Đóng', style: 'cancel' },
        {
          text: myAssignment ? 'Đổi ghế' : 'Đăng ký',
          onPress: async () => {
            setIsActionLoading(true);
            try {
              await assignSeat(meetingId, { vi_tri: seatLabel });
              triggerHaptic('success');
              await loadMeetingData(false);
            } catch (e: any) {
              triggerHaptic('error');
              Alert.alert('Không đặt được ghế', e.message || 'Ghế có thể vừa được người khác chọn.');
              loadMeetingData(false); // tải lại để khoá đúng ghế vừa bị chiếm
            } finally {
              setIsActionLoading(false);
            }
          },
        },
      ],
    );
  };

  /** Bấm vào ghế của chính mình → bỏ ghế. */
  const handleUnregisterMySeat = (assignmentId: number, seatLabel: string) => {
    triggerHaptic('medium');
    Alert.alert('Bỏ ghế của bạn?', `Bạn sẽ không còn ngồi ở ghế ${seatLabel} nữa.`, [
      { text: 'Đóng', style: 'cancel' },
      {
        text: 'Bỏ ghế',
        style: 'destructive',
        onPress: async () => {
          setIsActionLoading(true);
          try {
            await removeSeatAssignment(meetingId, assignmentId);
            triggerHaptic('success');
            await loadMeetingData(false);
          } catch (e: any) {
            triggerHaptic('error');
            Alert.alert('Lỗi', e.message || 'Không thể bỏ ghế.');
          } finally {
            setIsActionLoading(false);
          }
        },
      },
    ]);
  };

  const handleRemoveSeatAssignment = async (assignmentId: number, delegateName: string) => {
    triggerHaptic('medium');
    Alert.alert('Xóa phân chỗ', `Xóa vị trí ngồi của đại biểu "${delegateName}"?`, [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Xóa',
        style: 'destructive',
        onPress: async () => {
          setIsActionLoading(true);
          try {
            await removeSeatAssignment(meetingId, assignmentId);
            triggerHaptic('success');
            Alert.alert('Thành công', 'Đã xóa vị trí chỗ ngồi.');
            loadMeetingData(false);
          } catch (e: any) {
            triggerHaptic('error');
            Alert.alert('Lỗi', e.message || 'Không thể xóa vị trí.');
          } finally {
            setIsActionLoading(false);
          }
        },
      },
    ]);
  };

  const badgeInfo = getMeetingStatusBadge(meeting?.trang_thai ?? 'DANG_CHUAN_BI_TAI_LIEU');
  const chairPerson = participants.find((p) => p.roles?.includes('CHU_TRI'))?.user;
  const isCheckedIn = myParticipant?.attendance_status === 'CO_MAT';
  const hasVoting = meeting?.loai_cuoc_hop === 'CO_BIEU_QUYET';

  return {
    meetingId,
    modalFile,
    setModalFile,
    handlePickModalFile,
    handleUploadDocuments,
    router,
    currentUser,
    setCurrentUser,
    meeting,
    setMeeting,
    agendaItems,
    setAgendaItems,
    documents,
    setDocuments,
    participants,
    setParticipants,
    attendanceStats,
    setAttendanceStats,
    speakingRequests,
    setSpeakingRequests,
    votingSessions,
    setVotingSessions,
    votingResults,
    setVotingResults,
    minutes,
    setMinutes,
    meetingNotes,
    setMeetingNotes,
    opinions,
    setOpinions,
    supportRequests,
    setSupportRequests,
    seatingChart,
    setSeatingChart,
    TAB_KEYS,
    activeTab,
    setActiveTab,
    isLoading,
    setIsLoading,
    isRefreshing,
    setIsRefreshing,
    isActionLoading,
    setIsActionLoading,
    errorMsg,
    setErrorMsg,
    isAssignSeatModalVisible,
    setIsAssignSeatModalVisible,
    selectedSeatUserId,
    setSelectedSeatUserId,
    seatLocationInput,
    setSeatLocationInput,
    myVotes,
    setMyVotes,
    timeRemaining,
    setTimeRemaining,
    timerRef,
    modalType,
    setModalType,
    selectedDoc,
    setSelectedDoc,
    modalInputText,
    setModalInputText,
    previewDoc,
    setPreviewDoc,
    isEditMinutesModalVisible,
    setIsEditMinutesModalVisible,
    editNoiDungChinh,
    setEditNoiDungChinh,
    editYKienThaoLuan,
    setEditYKienThaoLuan,
    editKetLuanChuTri,
    setEditKetLuanChuTri,
    isAddNoteModalVisible,
    setIsAddNoteModalVisible,
    newNoteContent,
    setNewNoteContent,
    newNotePageNumber,
    setNewNotePageNumber,
    selectedNoteDocId,
    setSelectedNoteDocId,
    isAddOpinionModalVisible,
    setIsAddOpinionModalVisible,
    newOpinionContent,
    setNewOpinionContent,
    selectedOpinionDocId,
    setSelectedOpinionDocId,
    isAddSupportModalVisible,
    setIsAddSupportModalVisible,
    openSupportModal,
    newSupportContent,
    setNewSupportContent,
    newSupportLocation,
    setNewSupportLocation,
    isResolveSupportModalVisible,
    setIsResolveSupportModalVisible,
    selectedSupportRequest,
    setSelectedSupportRequest,
    resolveNote,
    setResolveNote,
    newVoteTitle,
    setNewVoteTitle,
    newVoteOptions,
    setNewVoteOptions,
    newVoteDuration,
    setNewVoteDuration,
    triggerHaptic,
    loadMeetingData,
    reloadTimerRef,
    scheduleReload,
    onMeetingEvent,
    activeSession,
    onRefresh,
    myParticipant,
    isChair,
    isSecretary,
    isConsultant,
    isAssistant,
    canManageAttendance,
    mySpeakingRequest,
    handleCastVote,
    handleCloseVoteEarly,
    handleCreateVoteSubmit,
    handleSelfCheckIn,
    handleQuickCheckInOther,
    handleRegisterSpeaking,
    handleCancelSpeaking,
    handleDecideSpeaking,
    handleMarkSpoken,
    handleStartMeeting,
    handleSendInvitesNoDocs,
    handleEndMeeting,
    handleSubmitDoc,
    handleChairReview,
    handleFinalApprove,
    handleForceFinalize,
    handleModalSubmit,
    handleCreateMinutes,
    handleOpenEditMinutesModal,
    handleSaveMinutesContent,
    handleSubmitMinutesToChair,
    handleChairReviewMinutes,
    handleAddGeneralNote,
    handleDeleteGeneralNote,
    handleAddOpinion,
    handleAddSupportRequest,
    handleCancelSupportRequest,
    handleOpenResolveModal,
    handleConfirmResolveSupport,
    handleAssignSeat,
    seatLayout,
    myAssignment,
    handleSelfRegisterSeat,
    handleUnregisterMySeat,
    handleRemoveSeatAssignment,
    badgeInfo,
    chairPerson,
    isCheckedIn,
    hasVoting,
  };
}

export type MeetingDetailState = ReturnType<typeof useMeetingDetail>;
export type { TabKey };
