import React from 'react';
import { SeatMap } from '@/components/meeting/SeatMap';
import { getRoleBadgeInfo } from '@/utils/role';
import { Ionicons } from '@expo/vector-icons';
import { Text, TouchableOpacity, View } from 'react-native';

import { useMeetingDetailContext } from '../MeetingContext';
import { styles } from '../styles';
import { rf } from '@/utils/responsive';

/** Tab SEATING — tách từ app/meeting/[id].tsx, state/handler lấy từ context. */
export function SeatingTab() {
  const ctx = useMeetingDetailContext();
  const {
    currentUser,
    participants,
    seatingChart,
    isActionLoading,
    setIsAssignSeatModalVisible,
    setSelectedSeatUserId,
    setSeatLocationInput,
    triggerHaptic,
    isSecretary,
    seatLayout,
    myAssignment,
    handleSelfRegisterSeat,
    handleUnregisterMySeat,
    handleRemoveSeatAssignment,
  } = ctx;
  const meeting = ctx.meeting!; // màn hình chỉ render tab/modal sau khi meeting đã tải

  return (
    <View style={styles.tabSection}>
      <View style={styles.notesHeaderBar}>
        <View style={styles.notesHeaderLeft}>
          <Ionicons name="grid-outline" size={17} color="#AD171C" />
          <Text style={styles.notesHeaderTitle}>
            Sơ đồ chỗ ngồi ({seatingChart?.assignments?.length || 0})
          </Text>
        </View>

        {isSecretary && (
          <TouchableOpacity
            style={[styles.btnAddMeetingNoteBtn, { backgroundColor: '#AD171C' }]}
            onPress={() => {
              triggerHaptic('light');
              setSelectedSeatUserId(null);
              setSeatLocationInput('');
              setIsAssignSeatModalVisible(true);
            }}
            activeOpacity={0.8}
          >
            <Ionicons name="add" size={16} color="#FFFFFF" />
            <Text style={styles.btnAddMeetingNoteBtnText}>Phân chỗ ngồi</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Banner nổi bật vị trí chỗ ngồi của bạn */}
      {myAssignment ? (
        <View style={styles.mySeatBanner}>
          <View style={styles.mySeatIconBox}>
            <Ionicons name="location" size={22} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.mySeatLabel}>VỊ TRÍ CHỖ NGỒI CỦA BẠN</Text>
            <Text style={styles.mySeatValue}>{myAssignment.vi_tri}</Text>
            <Text style={styles.mySeatRoom}>
              Phòng: {meeting.room?.ten_phong || meeting.dia_diem || 'Phòng họp chính'}
            </Text>
          </View>
        </View>
      ) : (
        <View style={[styles.privacyNoticeStrip, { backgroundColor: '#FDECEC', borderColor: '#F5C6C8' }]}>
          <Ionicons name="information-circle-outline" size={15} color="#AD171C" />
          <Text style={[styles.privacyNoticeText, { color: '#8E1216' }]}>
            {seatLayout
              ? 'Bấm vào 1 ghế trống trên sơ đồ để đăng ký chỗ ngồi của bạn. Ghế đã có người sẽ bị khoá.'
              : 'Cuộc họp chưa có sơ đồ ghế. Thư ký thiết kế sơ đồ trên web hoặc gán vị trí thủ công.'}
          </Text>
        </View>
      )}

      {/* Sơ đồ ghế trực quan — chọn ghế như đặt vé xem phim */}
      {seatLayout && (
        <View style={styles.seatMapCard}>
          <SeatMap
            layout={seatLayout}
            assignments={seatingChart?.assignments ?? []}
            currentUserId={currentUser?.id}
            canManage={isSecretary}
            disabled={isActionLoading}
            onPressEmptySeat={(seat) => {
              if (isSecretary) {
                // Thư ký: mở form chọn người, ghế đã được chọn sẵn
                triggerHaptic('light');
                setSelectedSeatUserId(null);
                setSeatLocationInput(seat.label);
                setIsAssignSeatModalVisible(true);
              } else {
                handleSelfRegisterSeat(seat.label);
              }
            }}
            onPressMySeat={(a) => handleUnregisterMySeat(a.id, a.vi_tri)}
            onPressTakenSeat={(a) => handleRemoveSeatAssignment(a.id, a.user?.ho_va_ten || 'Đại biểu')}
          />
        </View>
      )}

      {/* Danh sách phân bổ chỗ ngồi */}
      {!seatingChart?.assignments || seatingChart.assignments.length === 0 ? (
        <View style={styles.emptyTabBox}>
          <Ionicons name="grid-outline" size={44} color="#CBD5E1" />
          <Text style={styles.emptyTabText}>Chưa có sơ đồ phân bổ chỗ ngồi.</Text>
          <Text style={styles.emptyTabSubtext}>
            Thư ký cuộc họp có thể bấm &quot;Phân chỗ ngồi&quot; để chỉ định vị trí cho các đại biểu.
          </Text>
        </View>
      ) : (
        seatingChart.assignments.map((assignment) => {
          const isMe = assignment.user_id === currentUser?.id;
          const participantInfo = participants.find((p) => p.user_id === assignment.user_id);

          return (
            <View key={assignment.id} style={[styles.seatCard, isMe && styles.mySeatCard]}>
              <View style={styles.seatHeaderRow}>
                <View style={styles.seatBadge}>
                  <Ionicons name="location-outline" size={13} color="#AD171C" />
                  <Text style={styles.seatBadgeText}>{assignment.vi_tri}</Text>
                </View>

                {isSecretary && (
                  <TouchableOpacity
                    style={styles.btnRemoveSeat}
                    onPress={() =>
                      handleRemoveSeatAssignment(assignment.id, assignment.user?.ho_va_ten || 'Đại biểu')
                    }
                    disabled={isActionLoading}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="close-circle-outline" size={16} color="#DC2626" />
                  </TouchableOpacity>
                )}
              </View>

              <View style={styles.seatUserInfoRow}>
                <View style={styles.seatAvatar}>
                  <Text style={styles.seatAvatarText}>
                    {assignment.user?.ho_va_ten ? assignment.user.ho_va_ten.charAt(0).toUpperCase() : 'U'}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                    <Text style={styles.seatUserName}>
                      {assignment.user?.ho_va_ten || 'Đại biểu'} {isMe ? '(Bạn)' : ''}
                    </Text>
                    {participantInfo?.roles?.map((r, rIdx) => {
                      const rBadge = getRoleBadgeInfo(r);
                      return (
                        <View
                          key={rIdx}
                          style={[
                            styles.roleTag,
                            {
                              backgroundColor: rBadge.bgColor,
                              borderColor: rBadge.borderColor,
                              paddingVertical: 1,
                              paddingHorizontal: 5,
                            },
                          ]}
                        >
                          <Text style={[styles.roleTagText, { color: rBadge.color, fontSize: rf(9) }]}>
                            {rBadge.label}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                  <Text style={styles.seatUserUnit}>
                    {assignment.user?.don_vi?.ten_don_vi || 'Thành viên tham dự'}
                  </Text>
                </View>
              </View>
            </View>
          );
        })
      )}
    </View>
  );
}
