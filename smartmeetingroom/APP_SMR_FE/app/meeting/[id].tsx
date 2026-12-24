import { AppHeader } from '@/components/common/AppHeader';
import { guideTarget, useGuideScroll, useScreenGuide } from '@/components/guide';
import { formatMeetingDateTime } from '@/utils/date';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import React, { useRef } from 'react';
import {
  ActivityIndicator,
  LayoutChangeEvent,
  RefreshControl,
  ScrollView,
  StatusBar,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import { AttendanceModals, AttendanceQrButton, useAttendanceActions } from '@/features/meeting/AttendanceCard';
import { joinCall, useInCall } from '@/features/meeting/callStore';
import { MeetingDetailProvider } from '@/features/meeting/MeetingContext';
import { MeetingModals } from '@/features/meeting/MeetingModals';
import { styles } from '@/features/meeting/styles';
import { useMeetingDetail } from '@/features/meeting/useMeetingDetail';
import { MeetingCallBar } from '@/features/meeting/MeetingCallBar';
import { SpeakingTurnRecorderBar } from '@/features/meeting/SpeakingTurnRecorderBar';
import { AgendaTab } from '@/features/meeting/tabs/AgendaTab';
import { DocumentsTab } from '@/features/meeting/tabs/DocumentsTab';
import { ParticipantsTab } from '@/features/meeting/tabs/ParticipantsTab';
import { SpeakingTab } from '@/features/meeting/tabs/SpeakingTab';
import { VotingTab } from '@/features/meeting/tabs/VotingTab';
import { SeatingTab } from '@/features/meeting/tabs/SeatingTab';
import { OpinionsTab } from '@/features/meeting/tabs/OpinionsTab';
import { SupportTab } from '@/features/meeting/tabs/SupportTab';
import { MinutesTab } from '@/features/meeting/tabs/MinutesTab';
import { TasksTab } from '@/features/meeting/tabs/TasksTab';
import { NotesTab } from '@/features/meeting/tabs/NotesTab';
import { RecordingsTab } from '@/features/meeting/tabs/RecordingsTab';

/**
 * Màn hình chi tiết cuộc họp. Logic nằm ở features/meeting/useMeetingDetail.ts; từng tab ở
 * features/meeting/tabs/, modal ở features/meeting/MeetingModals.tsx — file này chỉ còn khung: header,
 * thanh tab và chọn tab để render.
 */
export default function MeetingDetailScreen() {
  const { id, tab: initialTab } = useLocalSearchParams<{ id: string; tab?: string }>();
  const meetingId = Number(id);
  const state = useMeetingDetail(meetingId, initialTab);
  const attendance = useAttendanceActions(state);
  const inCall = useInCall(meetingId);
  const {
    router,
    documents,
    participants,
    votingSessions,
    meetingNotes,
    opinions,
    seatingChart,
    activeTab,
    setActiveTab,
    isLoading,
    isRefreshing,
    isActionLoading,
    errorMsg,
    openSupportModal,
    triggerHaptic,
    loadMeetingData,
    onRefresh,
    isChair,
    isSecretary,
    handleStartMeeting,
    handleSendInvitesNoDocs,
    handleEndMeeting,
    badgeInfo,
    chairPerson,
    hasVoting,
  } = state;
  const meeting = state.meeting;
  // Mở từ thông báo vào thẳng một tab nằm khuất bên phải (vd Biên bản): cuộn thanh tab tới tab đó một lần
  const tabScroll = useRef<ScrollView>(null);
  const tabScrolled = useRef(false);
  // Hướng dẫn từng bước: lần đầu mở một cuộc họp thì tự hiện (nút "?" trên header để xem lại)
  useScreenGuide('meeting', !isLoading && !!meeting);
  const guideScroll = useGuideScroll('meeting');
  const onTabLayout = (key: string) => (e: LayoutChangeEvent) => {
    if (key !== initialTab || tabScrolled.current) return;
    tabScrolled.current = true;
    tabScroll.current?.scrollTo({ x: Math.max(0, e.nativeEvent.layout.x - 16), animated: false });
  };

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
        <ActivityIndicator size="large" color="#1E293B" />
        <Text style={styles.loadingText}>Đang tải chi tiết cuộc họp...</Text>
      </View>
    );
  }

  if (!meeting) {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
        <AppHeader title="Chi tiết cuộc họp" />
        <View style={styles.emptyContainer}>
          <Ionicons name="alert-circle-outline" size={48} color="#EF4444" />
          <Text style={styles.emptyTitle}>
            {errorMsg ? 'Không thể tải cuộc họp' : 'Không tìm thấy cuộc họp'}
          </Text>
          {errorMsg ? <Text style={styles.emptySubtitle}>{errorMsg}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
            <TouchableOpacity style={styles.btnRetry} onPress={() => loadMeetingData(true)}>
              <Text style={styles.btnRetryText}>Thử lại</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.btnBackHome} onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}>
              <Text style={styles.btnBackHomeText}>Quay lại</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  }
  return (
    <MeetingDetailProvider value={state}>
      <View style={styles.container}>
        <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

        {/* Header điều hướng chuẩn Safe Area */}
        <AppHeader
          title="Chi tiết cuộc họp"
          guide="meeting"
          rightAction={
            <View style={styles.headerRightActions}>
              <TouchableOpacity
                ref={guideTarget('meeting.support')}
                style={styles.btnHeaderSupport}
                onPress={openSupportModal}
                activeOpacity={0.7}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="headset" size={18} color="#EA580C" />
              </TouchableOpacity>

              <View ref={guideTarget('meeting.qr')} collapsable={false}>
                <AttendanceQrButton actions={attendance} />
              </View>
            </View>
          }
        />

        <ScrollView
          {...guideScroll}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={onRefresh}
              tintColor="#1E293B"
              colors={['#1E293B']}
            />
          }
        >
          {/* Card Tổng quan thông tin cuộc họp */}
          <View style={styles.overviewCard} ref={guideTarget('meeting.overview')} collapsable={false}>
            <View style={styles.badgeRow}>
              <View
                style={[
                  styles.badge,
                  { backgroundColor: badgeInfo.bgColor, borderColor: badgeInfo.borderColor },
                ]}
              >
                <Ionicons
                  name={badgeInfo.iconName as any}
                  size={13}
                  color={badgeInfo.color}
                  style={styles.badgeIcon}
                />
                <Text style={[styles.badgeText, { color: badgeInfo.color }]}>{badgeInfo.label}</Text>
              </View>

              {hasVoting && (
                <View style={styles.votingTag}>
                  <Ionicons name="checkbox-outline" size={13} color="#7C3AED" />
                  <Text style={styles.votingTagText}>Có biểu quyết</Text>
                </View>
              )}
            </View>

            <Text style={styles.meetingTitle}>{meeting.tieu_de}</Text>

            <View style={styles.metaList}>
              <View style={styles.metaRow}>
                <View style={styles.metaIconWrapper}>
                  <Ionicons name="time-outline" size={16} color="#AD171C" />
                </View>
                <View style={styles.metaTextContainer}>
                  <Text style={styles.metaLabel}>Thời gian</Text>
                  <Text style={styles.metaValue}>
                    {formatMeetingDateTime(meeting.thoi_gian_bat_dau, meeting.thoi_gian_ket_thuc)}
                  </Text>
                </View>
              </View>

              <View style={styles.metaRow}>
                <View style={styles.metaIconWrapper}>
                  <Ionicons name="location-outline" size={16} color="#059669" />
                </View>
                <View style={styles.metaTextContainer}>
                  <Text style={styles.metaLabel}>Địa điểm / Phòng họp</Text>
                  <Text style={styles.metaValue}>
                    {meeting.room?.ten_phong || meeting.dia_diem || 'Chưa xếp phòng'}
                  </Text>
                </View>
              </View>

              {chairPerson && (
                <View style={styles.metaRow}>
                  <View style={styles.metaIconWrapper}>
                    <Ionicons name="person-outline" size={16} color="#7C3AED" />
                  </View>
                  <View style={styles.metaTextContainer}>
                    <Text style={styles.metaLabel}>Chủ trì cuộc họp</Text>
                    <Text style={styles.metaValue}>
                      {chairPerson.ho_va_ten} {chairPerson.don_vi?.ten_don_vi ? `(${chairPerson.don_vi?.ten_don_vi})` : ''}
                    </Text>
                  </View>
                </View>
              )}
            </View>
          </View>

          {/* Họp không có tài liệu nhưng tạo theo kiểu có tài liệu: không bao giờ "chốt xong" để thư mời
              tự đi → Thư ký/Chủ trì gửi tay (giống nút trên web). */}
          {(isChair || isSecretary) &&
            meeting.trang_thai === 'DANG_CHUAN_BI_TAI_LIEU' &&
            documents.length === 0 && (
              <TouchableOpacity
                style={[styles.btnStartMeeting, { backgroundColor: '#1D4ED8' }]}
                onPress={handleSendInvitesNoDocs}
                disabled={isActionLoading}
                activeOpacity={0.8}
              >
                {isActionLoading ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <>
                    <Ionicons name="mail-outline" size={20} color="#FFFFFF" />
                    <Text style={styles.btnStartMeetingText}>Gửi thư mời (họp không có tài liệu)</Text>
                  </>
                )}
              </TouchableOpacity>
            )}

          {/* Nút hành động nhanh cho Chủ trì */}
          {(isChair || isSecretary) && meeting.trang_thai === 'DA_LEN_LICH' && (
            <TouchableOpacity
              ref={guideTarget('meeting.start')}
              style={styles.btnStartMeeting}
              onPress={handleStartMeeting}
              disabled={isActionLoading}
              activeOpacity={0.8}
            >
              {isActionLoading ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <>
                  <Ionicons name="play-circle-outline" size={20} color="#FFFFFF" />
                  <Text style={styles.btnStartMeetingText}>Bắt đầu cuộc họp</Text>
                </>
              )}
            </TouchableOpacity>
          )}

          {/* Đang họp: Vào họp (phòng 3D xoay ngang + nghe/nói trực tuyến) · Kết thúc cho Chủ trì/Thư ký */}
          {meeting.trang_thai === 'DANG_DIEN_RA' && (
            <View style={styles.liveActions} ref={guideTarget('meeting.join')} collapsable={false}>
              <TouchableOpacity
                style={styles.btnJoin}
                onPress={() => {
                  triggerHaptic('light');
                  joinCall(meetingId);
                }}
                activeOpacity={0.85}
              >
                <Ionicons name={inCall ? 'expand' : 'videocam'} size={20} color="#FFFFFF" />
                <Text style={styles.btnJoinText}>{inCall ? 'Mở phòng họp' : 'Vào họp'}</Text>
              </TouchableOpacity>
              {(isChair || isSecretary) && (
                <TouchableOpacity
                  style={styles.btnEndCompact}
                  onPress={handleEndMeeting}
                  disabled={isActionLoading}
                  activeOpacity={0.8}
                >
                  {isActionLoading ? (
                    <ActivityIndicator color="#DC2626" size="small" />
                  ) : (
                    <>
                      <Ionicons name="stop-circle-outline" size={18} color="#DC2626" />
                      <Text style={styles.btnEndCompactText}>Kết thúc</Text>
                    </>
                  )}
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Tab Navigation bên trong cuộc họp (Cuộn ngang linh hoạt) */}
          <View ref={guideTarget('meeting.tabs')} collapsable={false} style={styles.tabNavScroll}>
          <ScrollView
            ref={tabScroll}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabNavContainer}
          >
            <TouchableOpacity
              style={[styles.tabNavBtn, activeTab === 'AGENDA' && styles.tabNavBtnActive]}
              onPress={() => {
                triggerHaptic('light');
                setActiveTab('AGENDA');
              }}
            >
              <Ionicons
                name="list-outline"
                size={14}
                color={activeTab === 'AGENDA' ? '#0F172A' : '#64748B'}
              />
              <Text textBreakStrategy="simple" numberOfLines={1} style={[styles.tabNavText, activeTab === 'AGENDA' && styles.tabNavTextActive]}>
                Nghị sự
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tabNavBtn, activeTab === 'DOCUMENTS' && styles.tabNavBtnActive]}
              onPress={() => {
                triggerHaptic('light');
                setActiveTab('DOCUMENTS');
              }}
            >
              <Ionicons
                name="document-text-outline"
                size={14}
                color={activeTab === 'DOCUMENTS' ? '#0F172A' : '#64748B'}
              />
              <Text textBreakStrategy="simple" numberOfLines={1} style={[styles.tabNavText, activeTab === 'DOCUMENTS' && styles.tabNavTextActive]}>
                Tài liệu ({documents.length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tabNavBtn, activeTab === 'PARTICIPANTS' && styles.tabNavBtnActive]}
              onPress={() => {
                triggerHaptic('light');
                setActiveTab('PARTICIPANTS');
              }}
            >
              <Ionicons
                name="people-outline"
                size={14}
                color={activeTab === 'PARTICIPANTS' ? '#0F172A' : '#64748B'}
              />
              <Text textBreakStrategy="simple" numberOfLines={1} style={[styles.tabNavText, activeTab === 'PARTICIPANTS' && styles.tabNavTextActive]}>
                Thành viên ({participants.length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tabNavBtn, activeTab === 'SPEAKING' && styles.tabNavBtnActive]}
              onPress={() => {
                triggerHaptic('light');
                setActiveTab('SPEAKING');
              }}
            >
              <Ionicons
                name="mic-outline"
                size={14}
                color={activeTab === 'SPEAKING' ? '#0F172A' : '#64748B'}
              />
              <Text textBreakStrategy="simple" numberOfLines={1} style={[styles.tabNavText, activeTab === 'SPEAKING' && styles.tabNavTextActive]}>
                Phát biểu
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tabNavBtn, activeTab === 'VOTING' && styles.tabNavBtnActive]}
              onPress={() => {
                triggerHaptic('light');
                setActiveTab('VOTING');
              }}
            >
              <Ionicons
                name="checkbox-outline"
                size={14}
                color={activeTab === 'VOTING' ? '#7C3AED' : '#64748B'}
              />
              <Text textBreakStrategy="simple" numberOfLines={1}
                style={[styles.tabNavText, activeTab === 'VOTING' && { color: '#7C3AED' }]}
              >
                Biểu quyết {votingSessions.length > 0 ? `(${votingSessions.length})` : ''}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tabNavBtn, activeTab === 'SEATING' && styles.tabNavBtnActive]}
              onPress={() => {
                triggerHaptic('light');
                setActiveTab('SEATING');
              }}
            >
              <Ionicons
                name="grid-outline"
                size={14}
                color={activeTab === 'SEATING' ? '#AD171C' : '#64748B'}
              />
              <Text
                textBreakStrategy="simple"
                numberOfLines={1}
                style={[
                  styles.tabNavText,
                  activeTab === 'SEATING' && { color: '#AD171C' },
                ]}
              >
                Chỗ ngồi {seatingChart?.assignments?.length ? `(${seatingChart.assignments.length})` : ''}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tabNavBtn, activeTab === 'OPINIONS' && styles.tabNavBtnActive]}
              onPress={() => {
                triggerHaptic('light');
                setActiveTab('OPINIONS');
              }}
            >
              <Ionicons
                name="chatbubble-ellipses-outline"
                size={14}
                color={activeTab === 'OPINIONS' ? '#AD171C' : '#64748B'}
              />
              <Text
                textBreakStrategy="simple"
                numberOfLines={1}
                style={[
                  styles.tabNavText,
                  activeTab === 'OPINIONS' && { color: '#AD171C' },
                ]}
              >
                Ý kiến {opinions.length > 0 ? `(${opinions.length})` : ''}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onLayout={onTabLayout('MINUTES')}
              style={[styles.tabNavBtn, activeTab === 'MINUTES' && styles.tabNavBtnActive]}
              onPress={() => {
                triggerHaptic('light');
                setActiveTab('MINUTES');
              }}
            >
              <Ionicons
                name="newspaper-outline"
                size={14}
                color={activeTab === 'MINUTES' ? '#059669' : '#64748B'}
              />
              <Text
                textBreakStrategy="simple"
                numberOfLines={1}
                style={[
                  styles.tabNavText,
                  activeTab === 'MINUTES' && { color: '#059669' },
                ]}
              >
                Biên bản
              </Text>
            </TouchableOpacity>

            {/* Công việc giao từ biên bản — chỉ có sau khi họp xong, Chủ trì duyệt biên bản */}
            {meeting.trang_thai === 'DA_KET_THUC' && (
              <TouchableOpacity
                onLayout={onTabLayout('TASKS')}
                style={[styles.tabNavBtn, activeTab === 'TASKS' && styles.tabNavBtnActive]}
                onPress={() => {
                  triggerHaptic('light');
                  setActiveTab('TASKS');
                }}
              >
                <Ionicons name="checkbox-outline" size={14} color={activeTab === 'TASKS' ? '#2563EB' : '#64748B'} />
                <Text textBreakStrategy="simple" numberOfLines={1} style={[styles.tabNavText, activeTab === 'TASKS' && { color: '#2563EB' }]}>
                  Công việc
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.tabNavBtn, activeTab === 'NOTES' && styles.tabNavBtnActive]}
              onPress={() => {
                triggerHaptic('light');
                setActiveTab('NOTES');
              }}
            >
              <Ionicons
                name="bookmark-outline"
                size={14}
                color={activeTab === 'NOTES' ? '#D97706' : '#64748B'}
              />
              <Text textBreakStrategy="simple" numberOfLines={1}
                style={[styles.tabNavText, activeTab === 'NOTES' && { color: '#D97706' }]}
              >
                Ghi chú {meetingNotes.length > 0 ? `(${meetingNotes.length})` : ''}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tabNavBtn, activeTab === 'RECORDINGS' && styles.tabNavBtnActive]}
              onPress={() => {
                triggerHaptic('light');
                setActiveTab('RECORDINGS');
              }}
            >
              <Ionicons name="mic-circle-outline" size={14} color={activeTab === 'RECORDINGS' ? '#AD171C' : '#64748B'} />
              <Text textBreakStrategy="simple" numberOfLines={1} style={[styles.tabNavText, activeTab === 'RECORDINGS' && { color: '#AD171C' }]}>
                Ghi âm
              </Text>
            </TouchableOpacity>
          </ScrollView>
          </View>

          <SpeakingTurnRecorderBar />
          {activeTab === 'AGENDA' && <AgendaTab />}
          {activeTab === 'DOCUMENTS' && <DocumentsTab />}
          {activeTab === 'PARTICIPANTS' && <ParticipantsTab />}
          {activeTab === 'SPEAKING' && <SpeakingTab />}
          {activeTab === 'VOTING' && <VotingTab />}
          {activeTab === 'SEATING' && <SeatingTab />}
          {activeTab === 'OPINIONS' && <OpinionsTab />}
          {activeTab === 'SUPPORT' && <SupportTab />}
          {activeTab === 'MINUTES' && <MinutesTab />}
          {activeTab === 'TASKS' && <TasksTab />}
          {activeTab === 'NOTES' && <NotesTab />}
          {activeTab === 'RECORDINGS' && <RecordingsTab />}
          {/* chừa chỗ cho thanh phòng họp thu nhỏ ở đáy màn hình */}
          {inCall && <View style={{ height: 72 }} />}
        </ScrollView>

        <MeetingCallBar meetingId={meetingId} />
        <MeetingModals />
        <AttendanceModals actions={attendance} />
      </View>
    </MeetingDetailProvider>
  );
}
