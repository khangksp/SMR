import React from 'react';
import { formatMeetingDateTime } from '@/utils/date';
import { getSupportStatusBadge } from '@/utils/support';
import { Ionicons } from '@expo/vector-icons';
import { Text, TouchableOpacity, View } from 'react-native';

import { useMeetingDetailContext } from '../MeetingContext';
import { styles } from '../styles';

/** Tab SUPPORT — tách từ app/meeting/[id].tsx, state/handler lấy từ context. */
export function SupportTab() {
  const ctx = useMeetingDetailContext();
  const {
    currentUser,
    supportRequests,
    isActionLoading,
    canManageAttendance,
    handleCancelSupportRequest,
    handleOpenResolveModal,
  } = ctx;

  return (
    <View style={styles.tabSection}>
      <View style={styles.notesHeaderBar}>
        <View style={styles.notesHeaderLeft}>
          <Ionicons name="headset" size={17} color="#EA580C" />
          <Text style={styles.notesHeaderTitle}>Yêu cầu hỗ trợ phòng họp ({supportRequests.length})</Text>
        </View>
      </View>

      {/* Thông báo phân quyền */}
      {canManageAttendance ? (
        <View style={[styles.privacyNoticeStrip, { backgroundColor: '#FFF7ED', borderColor: '#FFEDD5' }]}>
          <Ionicons name="construct-outline" size={15} color="#EA580C" />
          <Text style={[styles.privacyNoticeText, { color: '#C2410C' }]}>
            Ban điều phối & Hỗ trợ kỹ thuật — Bạn có quyền tiếp nhận và xử lý các yêu cầu.
          </Text>
        </View>
      ) : (
        <View style={[styles.privacyNoticeStrip, { backgroundColor: '#F8FAFC', borderColor: '#E2E8F0' }]}>
          <Ionicons name="information-circle-outline" size={15} color="#64748B" />
          <Text style={[styles.privacyNoticeText, { color: '#475569' }]}>
            Gửi yêu cầu hỗ trợ về Micro, màn hình, máy chiếu hoặc phục vụ tới Ban điều hành.
          </Text>
        </View>
      )}

      {supportRequests.length === 0 ? (
        <View style={styles.emptyTabBox}>
          <Ionicons name="help-buoy-outline" size={44} color="#CBD5E1" />
          <Text style={styles.emptyTabText}>Hiện không có yêu cầu hỗ trợ nào.</Text>
          <Text style={styles.emptyTabSubtext}>
            Nếu cần trợ giúp về thiết bị hoặc phòng họp, hãy bấm &quot;Yêu cầu hỗ trợ&quot;.
          </Text>
        </View>
      ) : (
        supportRequests.map((req) => {
          const badge = getSupportStatusBadge(req.trang_thai);
          const isMyReq = req.user_id === currentUser?.id;
          const canResolve = canManageAttendance && req.trang_thai === 'CHO_XU_LY';
          const canCancel = isMyReq && req.trang_thai === 'CHO_XU_LY';

          return (
            <View key={req.id} style={styles.supportCard}>
              <View style={styles.supportHeaderRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.supportUserName}>
                    {req.user?.ho_va_ten || 'Đại biểu'} {isMyReq ? '(Bạn)' : ''}
                  </Text>
                  <Text style={styles.supportTimeText}>
                    {req.created_at ? formatMeetingDateTime(req.created_at) : ''}
                    {req.dia_diem ? ` • Vị trí: ${req.dia_diem}` : ''}
                  </Text>
                </View>

                <View
                  style={[
                    styles.supportBadge,
                    { backgroundColor: badge.bgColor, borderColor: badge.borderColor },
                  ]}
                >
                  <Ionicons name={badge.iconName as any} size={13} color={badge.color} />
                  <Text style={[styles.supportBadgeText, { color: badge.color }]}>{badge.label}</Text>
                </View>
              </View>

              <Text style={styles.supportContentText}>{req.noi_dung}</Text>

              {/* Phản hồi xử lý (nếu có) */}
              {req.trang_thai === 'DA_XU_LY' && req.resolved_note && (
                <View style={styles.supportResolvedBox}>
                  <Ionicons name="checkmark-circle" size={14} color="#059669" />
                  <Text style={styles.supportResolvedText}>Phản hồi: {req.resolved_note}</Text>
                </View>
              )}

              {/* Các nút hành động */}
              {(canResolve || canCancel) && (
                <View style={styles.supportActionRow}>
                  {canCancel && (
                    <TouchableOpacity
                      style={styles.btnCancelSupport}
                      onPress={() => handleCancelSupportRequest(req.id)}
                      disabled={isActionLoading}
                    >
                      <Ionicons name="close-circle-outline" size={15} color="#DC2626" />
                      <Text style={styles.btnCancelSupportText}>Hủy yêu cầu</Text>
                    </TouchableOpacity>
                  )}

                  {canResolve && (
                    <TouchableOpacity
                      style={styles.btnResolveSupport}
                      onPress={() => handleOpenResolveModal(req)}
                      disabled={isActionLoading}
                    >
                      <Ionicons name="checkmark-done-circle-outline" size={15} color="#FFFFFF" />
                      <Text style={styles.btnResolveSupportText}>Xác nhận đã xử lý</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </View>
          );
        })
      )}
    </View>
  );
}
