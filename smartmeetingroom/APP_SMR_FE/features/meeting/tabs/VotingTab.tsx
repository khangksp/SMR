import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Text, TouchableOpacity, View } from 'react-native';

import { useMeetingDetailContext } from '../MeetingContext';
import { styles } from '../styles';

/** Tab VOTING — tách từ app/meeting/[id].tsx, state/handler lấy từ context. */
export function VotingTab() {
  const ctx = useMeetingDetailContext();
  const {
    votingSessions,
    votingResults,
    isActionLoading,
    myVotes,
    timeRemaining,
    setModalType,
    activeSession,
    isChair,
    handleCastVote,
    handleCloseVoteEarly,
  } = ctx;

  return (
    <View style={styles.tabSection}>
      {/* Nút tạo phiên biểu quyết dành cho Chủ trì */}
      {isChair && !activeSession && (
        <TouchableOpacity
          style={styles.btnCreateVoting}
          onPress={() => setModalType('CREATE_VOTE')}
          activeOpacity={0.8}
        >
          <Ionicons name="add-circle-outline" size={18} color="#FFFFFF" />
          <Text style={styles.btnCreateVotingText}>Mở phiên biểu quyết mới</Text>
        </TouchableOpacity>
      )}

      {/* Phiên biểu quyết đang diễn ra (Live Voting Card) */}
      {activeSession && (
        <View style={styles.activeVoteCard}>
          <View style={styles.activeVoteHeader}>
            <View style={styles.activeVoteBadge}>
              <View style={styles.liveVoteDot} />
              <Text style={styles.activeVoteBadgeText}>ĐANG BIỂU QUYẾT</Text>
            </View>

            <View style={styles.timerBadge}>
              <Ionicons name="timer-outline" size={14} color="#DC2626" />
              <Text style={styles.timerText}>{timeRemaining}s</Text>
            </View>
          </View>

          <Text style={styles.activeVoteTitle}>{activeSession.tieu_de}</Text>

          {/* Các phương án lựa chọn */}
          <View style={styles.voteOptionsList}>
            {activeSession.cac_lua_chon?.map((opt, idx) => {
              const isSelected = myVotes[activeSession.id] === opt;
              return (
                <TouchableOpacity
                  key={idx}
                  style={[styles.voteOptionBtn, isSelected && styles.voteOptionBtnSelected]}
                  onPress={() => handleCastVote(activeSession.id, opt)}
                  disabled={isActionLoading}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                    size={18}
                    color={isSelected ? '#7C3AED' : '#94A3B8'}
                  />
                  <Text style={[styles.voteOptionText, isSelected && styles.voteOptionTextSelected]}>
                    {opt}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Nút đóng sớm cho Chủ trì */}
          {isChair && (
            <TouchableOpacity
              style={styles.btnCloseVoteEarly}
              onPress={() => handleCloseVoteEarly(activeSession.id)}
              disabled={isActionLoading}
            >
              <Ionicons name="stop-circle-outline" size={16} color="#DC2626" />
              <Text style={styles.btnCloseVoteEarlyText}>Đóng phiên biểu quyết</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Danh sách các phiên biểu quyết trong cuộc họp */}
      <Text style={styles.votingHistoryTitle}>Danh sách các phiên biểu quyết ({votingSessions.length})</Text>

      {votingSessions.length === 0 ? (
        <View style={styles.emptyTabBox}>
          <Ionicons name="checkbox-outline" size={40} color="#CBD5E1" />
          <Text style={styles.emptyTabText}>Chưa có phiên biểu quyết nào được tạo.</Text>
        </View>
      ) : (
        votingSessions.map((session) => {
          const res = votingResults[session.id];
          const totalVotes = res?.total_votes || 0;
          const isSessionLive = session.trang_thai === 'DANG_DIEN_RA';

          return (
            <View key={session.id} style={styles.voteSessionItemCard}>
              <View style={styles.voteSessionHeader}>
                <Text style={styles.voteSessionTitle}>{session.tieu_de}</Text>
                <View
                  style={[
                    styles.voteSessionBadge,
                    { backgroundColor: isSessionLive ? '#FEF2F2' : '#F1F5F9' },
                  ]}
                >
                  <Text
                    style={[styles.voteSessionBadgeText, { color: isSessionLive ? '#DC2626' : '#64748B' }]}
                  >
                    {isSessionLive ? 'Đang mở' : 'Đã kết thúc'}
                  </Text>
                </View>
              </View>

              {/* Thanh tiến độ kết quả */}
              <View style={styles.voteResultsContainer}>
                <Text style={styles.voteTotalText}>Tổng số phiếu: {totalVotes}</Text>
                {session.cac_lua_chon?.map((opt, idx) => {
                  const count = res?.tally?.[opt] || 0;
                  const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;

                  return (
                    <View key={idx} style={styles.resultRow}>
                      <View style={styles.resultLabelRow}>
                        <Text style={styles.resultOptionName}>{opt}</Text>
                        <Text style={styles.resultPctText}>
                          {count} phiếu ({pct}%)
                        </Text>
                      </View>
                      <View style={styles.progressBarTrack}>
                        <View style={[styles.progressBarFill, { width: `${pct}%` }]} />
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          );
        })
      )}
    </View>
  );
}
