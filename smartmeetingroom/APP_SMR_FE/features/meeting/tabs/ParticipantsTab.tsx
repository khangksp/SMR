import React, { useState } from 'react';
import { getAttendanceStatusBadgeInfo, getRoleBadgeInfo } from '@/utils/role';
import { Ionicons } from '@expo/vector-icons';
import { Alert, Text, TouchableOpacity, View } from 'react-native';

import {
  removeParticipant,
  removeParticipantRole,
  transferParticipantRole,
  respondMeetingInvitation,
  setAssistRole,
  setMyAttendanceMode,
} from '@/services/participantService';
import type { AttendanceMode, MeetingParticipant, ParticipantRole } from '@/types';

import { AddParticipantModal } from '../AddParticipantModal';
import { DeclineInviteModal } from '../DeclineInviteModal';
import { ParticipantTitleModal } from '../ParticipantTitleModal';
import { useMeetingDetailContext } from '../MeetingContext';
import { styles } from '../styles';
import { rf } from '@/utils/responsive';

/** Tab PARTICIPANTS — danh sách + điểm danh hộ; Thư ký/Chủ trì thêm/xoá người, Chủ trì gán Hỗ trợ điều hành. */
export function ParticipantsTab() {
  const ctx = useMeetingDetailContext();
  const {
    participants,
    attendanceStats,
    canManageAttendance,
    handleQuickCheckInOther,
    isChair,
    isSecretary,
    currentUser,
    meetingId,
    meeting,
    triggerHaptic,
    loadMeetingData,
  } = ctx;
  const [addOpen, setAddOpen] = useState(false);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [responding, setResponding] = useState(false);
  const [titleFor, setTitleFor] = useState<MeetingParticipant | null>(null);
  const canAdd = isSecretary || isChair;
  // Chức danh trong cuộc họp: Thư ký / Chủ trì đặt được (kể cả cho chính mình), trừ cuộc họp đã huỷ
  const canEditTitle = (isSecretary || isChair) && meeting?.trang_thai !== 'DA_HUY';

  // Lời mời của CHÍNH MÌNH — trước đây app không có chỗ nào phản hồi, phải mở web mới nhận/từ chối
  // được. Từ chối thì bắt buộc nêu lý do.
  const myParticipant = participants.find((p) => p.user_id === currentUser?.id);

  const meetingOpen =
    !!meeting && meeting.trang_thai !== 'DA_KET_THUC' && meeting.trang_thai !== 'DA_HUY';

  const inviteTone =
    myParticipant?.invite_status === 'DA_CHAP_NHAN'
      ? {
          bg: '#ECFDF5',
          border: '#A7F3D0',
          fg: '#047857',
          icon: 'checkmark-circle' as const,
          title: 'Bạn đã nhận lời mời dự họp',
        }
      : myParticipant?.invite_status === 'TU_CHOI'
        ? {
            bg: '#FEF2F2',
            border: '#FECACA',
            fg: '#B91C1C',
            icon: 'calendar-outline' as const,
            title: 'Bạn đã khai báo vắng mặt',
          }
        : {
            bg: '#FFFBEB',
            border: '#FDE68A',
            fg: '#B45309',
            icon: 'mail-unread-outline' as const,
            title: 'Bạn được mời dự cuộc họp này',
          };

  const respondInvite = async (status: 'DA_CHAP_NHAN' | 'TU_CHOI', lyDo?: string, hinhThuc?: AttendanceMode) => {
    setResponding(true);
    try {
      await respondMeetingInvitation(meetingId, status, lyDo, hinhThuc);
      triggerHaptic('success');
      setDeclineOpen(false);
      loadMeetingData(false);
    } catch (e: any) {
      Alert.alert('Không gửi được phản hồi', e.message || 'Vui lòng thử lại.');
    } finally {
      setResponding(false);
    }
  };

  // Người đi công tác: chuyển qua lại giữa dự tại phòng và dự từ xa.
  const switchMode = async (hinhThuc: AttendanceMode) => {
    setResponding(true);
    try {
      await setMyAttendanceMode(meetingId, hinhThuc);
      triggerHaptic('success');
      loadMeetingData(false);
    } catch (e: any) {
      Alert.alert('Không đổi được hình thức', e.message || 'Vui lòng thử lại.');
    } finally {
      setResponding(false);
    }
  };

  const handleRemove = (p: MeetingParticipant) => {
    triggerHaptic('medium');
    Alert.alert(
      'Xoá khỏi cuộc họp?',
      `${p.user?.ho_va_ten || 'Người này'} sẽ không còn trong danh sách tham dự.`,
      [
        { text: 'Đóng', style: 'cancel' },
        {
          text: 'Xoá',
          style: 'destructive',
          onPress: async () => {
            try {
              await removeParticipant(meetingId, p.id);
              triggerHaptic('success');
              loadMeetingData(false);
            } catch (e: any) {
              Alert.alert('Không xoá được', e.message || 'Vui lòng thử lại.');
            }
          },
        },
      ],
    );
  };

  /** Chủ trì giao vai Thư ký / chuyển quyền Chủ trì — người đang giữ vai tự lùi về Thành viên. */
  const handleTransfer = (p: MeetingParticipant, role: 'CHU_TRI' | 'THU_KY') => {
    const name = p.user?.ho_va_ten || 'người này';
    const current = participants.find((x) => x.roles?.includes(role));
    triggerHaptic('medium');
    Alert.alert(
      role === 'CHU_TRI' ? `Chuyển quyền Chủ trì cho ${name}?` : `Giao vai Thư ký cho ${name}?`,
      role === 'CHU_TRI'
        ? 'Bạn sẽ lùi về Thành viên và không còn quyền điều hành cuộc họp này (bắt đầu/kết thúc họp, đổi Thư ký…).'
        : `${current?.user?.ho_va_ten || 'Thư ký hiện tại'} sẽ lùi về Thành viên. Mỗi cuộc họp chỉ có một Thư ký.`,
      [
        { text: 'Đóng', style: 'cancel' },
        {
          text: role === 'CHU_TRI' ? 'Chuyển quyền' : 'Giao vai',
          style: role === 'CHU_TRI' ? 'destructive' : 'default',
          onPress: async () => {
            try {
              await transferParticipantRole(meetingId, p.id, role);
              triggerHaptic('success');
              loadMeetingData(false);
            } catch (e: any) {
              Alert.alert('Không giao được vai', e.message || 'Vui lòng thử lại.');
            }
          },
        },
      ],
    );
  };

  /** Bỏ 1 vai trò ngay tại thẻ vai trò đó (trừ Chủ trì/Thư ký — đổi người qua "Giao vai"). */
  const handleRemoveRole = (p: MeetingParticipant, role: ParticipantRole) => {
    const label = getRoleBadgeInfo(role).label;
    triggerHaptic('medium');
    Alert.alert(
      `Bỏ vai trò ${label}?`,
      `${p.user?.ho_va_ten || 'Người này'} vẫn ở lại cuộc họp, chỉ không còn vai trò ${label} nữa.`,
      [
        { text: 'Đóng', style: 'cancel' },
        {
          text: 'Bỏ vai trò',
          style: 'destructive',
          onPress: async () => {
            try {
              await removeParticipantRole(meetingId, p.id, role);
              triggerHaptic('success');
              loadMeetingData(false);
            } catch (e: any) {
              Alert.alert('Không bỏ được vai trò', e.message || 'Vui lòng thử lại.');
            }
          },
        },
      ],
    );
  };

  const handleToggleAssist = async (p: MeetingParticipant) => {
    const granted = !p.roles?.includes('HO_TRO_DIEU_HANH');
    triggerHaptic('light');
    try {
      await setAssistRole(meetingId, p.id, granted);
      triggerHaptic('success');
      loadMeetingData(false);
    } catch (e: any) {
      Alert.alert('Lỗi', e.message || 'Không cập nhật được vai trò.');
    }
  };

  return (
    <View style={styles.tabSection}>
      {canAdd && (
        <View style={styles.tabToolbar}>
        <TouchableOpacity
          style={styles.btnTabPrimary}
          onPress={() => {
            triggerHaptic('light');
            setAddOpen(true);
          }}
          activeOpacity={0.8}
        >
          <Ionicons name="person-add-outline" size={15} color="#FFFFFF" />
          <Text style={styles.btnTabPrimaryText}>Thêm người</Text>
        </TouchableOpacity>
        </View>
      )}
      <AddParticipantModal
        visible={addOpen}
        meetingId={meetingId}
        participants={participants}
        onClose={() => setAddOpen(false)}
        onAdded={() => {
          triggerHaptic('success');
          loadMeetingData(false);
        }}
      />
      {/* Lời mời của chính mình. Đổi ý được nhiều lần cho tới khi họp xong (BE respond_invite
          không khoá theo lần bấm đầu), nên luôn để sẵn nút đổi. */}
      {myParticipant && meetingOpen && (
        <View
          style={{
            borderWidth: 1,
            borderRadius: 12,
            padding: 12,
            marginBottom: 12,
            backgroundColor: inviteTone.bg,
            borderColor: inviteTone.border,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <Ionicons name={inviteTone.icon} size={16} color={inviteTone.fg} />
            <Text style={{ flex: 1, fontSize: rf(13), fontWeight: '700', color: inviteTone.fg }}>
              {inviteTone.title}
            </Text>
          </View>

          {myParticipant.ly_do_vang_mat ? (
            <Text style={{ fontSize: rf(12), color: inviteTone.fg, marginTop: 4 }}>
              Lý do: {myParticipant.ly_do_vang_mat}
            </Text>
          ) : null}
          {myParticipant.invite_status === 'DA_CHAP_NHAN' && (
            <Text style={{ fontSize: rf(12), color: inviteTone.fg, marginTop: 4 }}>
              Hình thức: {myParticipant.hinh_thuc_tham_du === 'TRUC_TUYEN' ? 'trực tuyến (từ xa)' : 'trực tiếp tại phòng'}
            </Text>
          )}

          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            {myParticipant.invite_status !== 'DA_CHAP_NHAN' && (
              <>
                <TouchableOpacity
                  disabled={responding}
                  style={[styles.btnTabPrimary, { paddingHorizontal: 14 }]}
                  onPress={() => respondInvite('DA_CHAP_NHAN', undefined, 'TRUC_TIEP')}
                >
                  <Ionicons name="checkmark" size={15} color="#FFFFFF" />
                  <Text style={styles.btnTabPrimaryText}>Dự trực tiếp</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={responding}
                  style={[styles.btnTabGhost, { borderColor: '#BFDBFE' }]}
                  onPress={() => respondInvite('DA_CHAP_NHAN', undefined, 'TRUC_TUYEN')}
                >
                  <Ionicons name="globe-outline" size={13} color="#1D4ED8" />
                  <Text style={[styles.btnTabGhostText, { color: '#1D4ED8' }]}>Dự trực tuyến</Text>
                </TouchableOpacity>
              </>
            )}
            {/* Đã điểm danh trực tuyến thì muốn tính tại phòng phải đưa thẻ cho Thư ký quét. */}
            {myParticipant.invite_status === 'DA_CHAP_NHAN' &&
              (canManageAttendance ||
                !(myParticipant.attendance_status === 'CO_MAT' && myParticipant.hinh_thuc_tham_du === 'TRUC_TUYEN')) && (
              <TouchableOpacity
                disabled={responding}
                style={[styles.btnTabGhost, { borderColor: '#BFDBFE' }]}
                onPress={() =>
                  switchMode(myParticipant.hinh_thuc_tham_du === 'TRUC_TUYEN' ? 'TRUC_TIEP' : 'TRUC_TUYEN')
                }
              >
                <Ionicons name="swap-horizontal" size={13} color="#1D4ED8" />
                <Text style={[styles.btnTabGhostText, { color: '#1D4ED8' }]}>
                  {myParticipant.hinh_thuc_tham_du === 'TRUC_TUYEN' ? 'Chuyển sang dự trực tiếp' : 'Chuyển sang dự trực tuyến'}
                </Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              disabled={responding}
              style={[styles.btnTabGhost, { borderColor: '#FECACA' }]}
              onPress={() => {
                triggerHaptic('medium');
                setDeclineOpen(true);
              }}
            >
              <Ionicons name="calendar-outline" size={13} color="#DC2626" />
              <Text style={[styles.btnTabGhostText, { color: '#DC2626' }]}>
                {myParticipant.invite_status === 'TU_CHOI' ? 'Sửa lý do vắng' : 'Khai báo vắng mặt'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {attendanceStats && (
        <View style={styles.attStatsCard}>
          <Text style={styles.attStatsTitle}>
            Thống kê điểm danh ({attendanceStats.total || participants.length})
          </Text>
          <View style={styles.attStatsRow}>
            <View style={[styles.attStatItem, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
              <Text style={[styles.attStatNum, { color: '#059669' }]}>
                {attendanceStats.by_status?.CO_MAT || 0}
              </Text>
              <View style={styles.attStatLabelBox}>
                <Text style={[styles.attStatLabel, { color: '#059669' }]} numberOfLines={2}>
                  Có mặt
                </Text>
              </View>
            </View>

            <View style={[styles.attStatItem, { backgroundColor: '#FEF2F2', borderColor: '#FECACA' }]}>
              <Text style={[styles.attStatNum, { color: '#DC2626' }]}>
                {attendanceStats.by_status?.VANG_MAT || 0}
              </Text>
              <View style={styles.attStatLabelBox}>
                <Text style={[styles.attStatLabel, { color: '#DC2626' }]} numberOfLines={2}>
                  Vắng mặt
                </Text>
              </View>
            </View>

            <View style={[styles.attStatItem, { backgroundColor: '#F8FAFC', borderColor: '#E2E8F0' }]}>
              <Text style={[styles.attStatNum, { color: '#64748B' }]}>
                {attendanceStats.by_status?.CHUA_DIEM_DANH || 0}
              </Text>
              <View style={styles.attStatLabelBox}>
                <Text style={[styles.attStatLabel, { color: '#64748B' }]} numberOfLines={2}>
                  Chưa điểm danh
                </Text>
              </View>
            </View>
          </View>
          {/* Có mặt tại phòng / trực tuyến — Chủ trì biết cần chờ ai trên kết nối */}
          {!!attendanceStats.by_status?.CO_MAT && attendanceStats.present_by_mode && (
            <Text style={{ fontSize: rf(12), color: '#475569', marginTop: 8 }}>
              Có mặt: {attendanceStats.present_by_mode.TRUC_TIEP ?? 0} tại phòng ·{' '}
              {attendanceStats.present_by_mode.TRUC_TUYEN ?? 0} trực tuyến
            </Text>
          )}
        </View>
      )}

      {participants.length === 0 ? (
        <View style={styles.emptyTabBox}>
          <Ionicons name="people-outline" size={40} color="#CBD5E1" />
          <Text style={styles.emptyTabText}>Chưa có danh sách người tham gia.</Text>
        </View>
      ) : (
        participants.map((p) => {
          const attendanceBadge = getAttendanceStatusBadgeInfo(p.attendance_status);

          return (
            <View key={p.id} style={styles.participantCard}>
              <View style={styles.participantAvatar}>
                <Ionicons name="person" size={20} color="#475569" />
              </View>

              <View style={styles.participantInfo}>
                <View style={styles.participantHeader}>
                  <Text style={styles.participantName}>{p.user?.ho_va_ten || 'Thành viên'}</Text>
                  {p.hinh_thuc_tham_du === 'TRUC_TUYEN' &&
                    (p.invite_status === 'DA_CHAP_NHAN' || p.attendance_status === 'CO_MAT') && (
                      <View style={[styles.statusTag, { backgroundColor: '#EFF6FF', flexDirection: 'row', alignItems: 'center', gap: 3 }]}>
                        <Ionicons name="globe-outline" size={11} color="#1D4ED8" />
                        <Text style={[styles.statusTagText, { color: '#1D4ED8' }]}>Từ xa</Text>
                      </View>
                    )}
                  <View style={[styles.statusTag, { backgroundColor: attendanceBadge.bgColor }]}>
                    <Text style={[styles.statusTagText, { color: attendanceBadge.color }]}>
                      {attendanceBadge.label}
                    </Text>
                  </View>
                </View>

                {p.chuc_danh ? (
                  <Text style={[styles.participantUnit, { color: '#7C2D12', fontWeight: '500' }]}>{p.chuc_danh}</Text>
                ) : null}
                {p.user?.don_vi?.ten_don_vi ? (
                  <Text style={styles.participantUnit}>{p.user.don_vi?.ten_don_vi}</Text>
                ) : null}

                {p.arrival_status === 'TRE' ? (
                  <Text style={{ fontSize: rf(11), color: '#DC2626', marginTop: 2 }}>Trễ {p.arrival_minutes} phút</Text>
                ) : p.arrival_status === 'SOM' ? (
                  <Text style={{ fontSize: rf(11), color: '#1D4ED8', marginTop: 2 }}>Sớm {p.arrival_minutes} phút</Text>
                ) : p.arrival_status === 'DUNG_GIO' ? (
                  <Text style={{ fontSize: rf(11), color: '#15803D', marginTop: 2 }}>Đúng giờ</Text>
                ) : null}

                {/* Vắng thì phải thấy ngay vì sao, khỏi mở thêm màn khác. */}
                {p.ly_do_vang_mat ? (
                  <Text style={{ fontSize: rf(11), color: '#DC2626', marginTop: 2 }}>
                    Lý do vắng: {p.ly_do_vang_mat}
                  </Text>
                ) : null}

                <View style={styles.rolesRow}>
                  {p.roles?.map((role, idx) => {
                    const roleInfo = getRoleBadgeInfo(role);
                    // Hỗ trợ điều hành đã có nút riêng của Chủ trì nên không nhân đôi ở đây;
                    // Thành viên đứng một mình cũng không bỏ được (bỏ hết vai thì BE trả họ về
                    // đúng Thành viên).
                    const removable =
                      (isChair || isSecretary) &&
                      role !== 'HO_TRO_DIEU_HANH' &&
                      role !== 'CHU_TRI' &&
                      role !== 'THU_KY' &&
                      !(role === 'THANH_VIEN' && (p.roles?.length ?? 0) === 1);
                    return (
                      <TouchableOpacity
                        key={idx}
                        style={[
                          styles.roleTag,
                          { backgroundColor: roleInfo.bgColor, borderColor: roleInfo.borderColor },
                          removable && { flexDirection: 'row', alignItems: 'center', gap: 3 },
                        ]}
                        disabled={!removable}
                        onPress={() => handleRemoveRole(p, role)}
                        activeOpacity={0.7}
                      >
                        <Text style={[styles.roleTagText, { color: roleInfo.color }]}>{roleInfo.label}</Text>
                        {removable && <Ionicons name="close" size={11} color={roleInfo.color} />}
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {(isChair || isSecretary) && (
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                    {canEditTitle && (
                      <TouchableOpacity style={styles.btnTabGhost} onPress={() => setTitleFor(p)}>
                        <Ionicons name="id-card-outline" size={13} color="#334155" />
                        <Text style={styles.btnTabGhostText}>{p.chuc_danh ? 'Sửa chức danh' : 'Chức danh'}</Text>
                      </TouchableOpacity>
                    )}
                    {p.user_id !== currentUser?.id && (
                    <>
                    {isChair && meetingOpen && !p.user?.is_guest && !p.roles?.includes('THU_KY') && (
                      <TouchableOpacity style={styles.btnTabGhost} onPress={() => handleTransfer(p, 'THU_KY')}>
                        <Ionicons name="create-outline" size={13} color="#334155" />
                        <Text style={styles.btnTabGhostText}>Giao vai Thư ký</Text>
                      </TouchableOpacity>
                    )}
                    {isChair && meetingOpen && !p.user?.is_guest && (
                      <TouchableOpacity
                        style={[styles.btnTabGhost, { borderColor: '#FECACA' }]}
                        onPress={() => handleTransfer(p, 'CHU_TRI')}
                      >
                        <Ionicons name="star-outline" size={13} color="#AD171C" />
                        <Text style={[styles.btnTabGhostText, { color: '#AD171C' }]}>Chuyển Chủ trì</Text>
                      </TouchableOpacity>
                    )}
                    {isChair && !p.roles?.includes('CHU_TRI') && !p.user?.is_guest && (
                      <TouchableOpacity style={styles.btnTabGhost} onPress={() => handleToggleAssist(p)}>
                        <Ionicons
                          name={p.roles?.includes('HO_TRO_DIEU_HANH') ? 'shield-checkmark' : 'shield-outline'}
                          size={13}
                          color="#334155"
                        />
                        <Text style={styles.btnTabGhostText}>
                          {p.roles?.includes('HO_TRO_DIEU_HANH')
                            ? 'Bỏ hỗ trợ điều hành'
                            : 'Gán hỗ trợ điều hành'}
                        </Text>
                      </TouchableOpacity>
                    )}
                    {isSecretary && p.invite_status === 'CHO_PHAN_HOI' && (
                      <TouchableOpacity
                        style={[styles.btnTabGhost, { borderColor: '#FECACA' }]}
                        onPress={() => handleRemove(p)}
                      >
                        <Ionicons name="person-remove-outline" size={13} color="#DC2626" />
                        <Text style={[styles.btnTabGhostText, { color: '#DC2626' }]}>Xoá</Text>
                      </TouchableOpacity>
                    )}
                    </>
                    )}
                  </View>
                )}

                {canManageAttendance && p.attendance_status === 'CHUA_DIEM_DANH' && (
                  <View style={styles.quickCheckInRow}>
                    <TouchableOpacity
                      style={[styles.btnQuickCheck, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}
                      onPress={() => handleQuickCheckInOther(p, 'CO_MAT')}
                    >
                      <Ionicons name="checkmark" size={12} color="#059669" />
                      <Text style={{ fontSize: rf(11), color: '#059669', fontWeight: '600' }}>Có mặt</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.btnQuickCheck, { backgroundColor: '#FEF2F2', borderColor: '#FECACA' }]}
                      onPress={() => handleQuickCheckInOther(p, 'VANG_MAT')}
                    >
                      <Ionicons name="close" size={12} color="#DC2626" />
                      <Text style={{ fontSize: rf(11), color: '#DC2626', fontWeight: '600' }}>Vắng mặt</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            </View>
          );
        })
      )}

      <ParticipantTitleModal
        meetingId={meetingId}
        participant={titleFor}
        onClose={() => setTitleFor(null)}
        onSaved={() => {
          triggerHaptic('success');
          loadMeetingData(false);
        }}
      />
      <DeclineInviteModal
        visible={declineOpen}
        initialReason={myParticipant?.ly_do_vang_mat}
        submitting={responding}
        onClose={() => setDeclineOpen(false)}
        onSubmit={(lyDo) => respondInvite('TU_CHOI', lyDo)}
      />
    </View>
  );
}
