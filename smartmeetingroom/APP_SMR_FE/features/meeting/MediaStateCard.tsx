import React, { useCallback, useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Alert, Text, TouchableOpacity, View } from 'react-native';

import { isSpeakingNow } from '@/utils/speaking';
import { useSocketEvent } from '@/hooks/useSocketEvent';
import { getMicStates, getScreenShare, setMicState } from '@/services/mediaService';
import type { MicState, ScreenShareSession } from '@/types';

import { useMeetingDetailContext } from './MeetingContext';
import { styles } from './styles';
import { rf } from '@/utils/responsive';

/**
 * Trạng thái mic / chia sẻ màn hình trong phòng — đồng bộ realtime với web qua socket
 * (mic_state_changed, screen_share_changed). Nút mic của mình chỉ hiện khi được phép nói: Chủ trì, Thư ký,
 * hoặc đã được đồng ý phát biểu và tới lượt (máy chủ khoá theo đúng luật này).
 */
export function MediaStateCard() {
  const { meetingId, meeting, participants, currentUser, isChair, isSecretary, mySpeakingRequest, triggerHaptic } =
    useMeetingDetailContext();
  const canSpeak =
    meeting?.trang_thai === 'DANG_DIEN_RA' && (isChair || isSecretary || isSpeakingNow(mySpeakingRequest));
  const [mics, setMics] = useState<MicState[]>([]);
  const [share, setShare] = useState<ScreenShareSession | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(async () => {
    const [m, s] = await Promise.allSettled([getMicStates(meetingId), getScreenShare(meetingId)]);
    if (m.status === 'fulfilled') setMics(Array.isArray(m.value) ? m.value : []);
    if (s.status === 'fulfilled') setShare(s.value ?? null);
  }, [meetingId]);

  useEffect(() => {
    load();
  }, [load]);
  useSocketEvent('mic_state_changed', () => load());
  useSocketEvent('screen_share_changed', () => load());

  const nameOf = (userId: number) =>
    participants.find((p) => p.user_id === userId)?.user?.ho_va_ten || `User #${userId}`;
  const myMic = mics.find((m) => m.user_id === currentUser?.id);
  const myMuted = myMic ? myMic.is_muted : true;
  const openMics = mics.filter((m) => !m.is_muted);
  const activeShare = share && !share.ended_at ? share : null;

  const toggle = async (userId: number, muted: boolean) => {
    setBusy(userId);
    try {
      await setMicState(meetingId, muted, userId === currentUser?.id ? undefined : userId);
      triggerHaptic('light');
      await load();
    } catch (e: any) {
      Alert.alert('Lỗi', e.message || 'Không đổi được trạng thái mic.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.attStatsCard}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={styles.attStatsTitle}>Mic & chia sẻ màn hình</Text>
        {canSpeak ? (
          <TouchableOpacity
            style={[styles.btnTabPrimary, myMuted ? null : { backgroundColor: '#059669' }]}
            onPress={() => currentUser && toggle(currentUser.id, !myMuted)}
            disabled={busy !== null}
          >
            {busy === currentUser?.id ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name={myMuted ? 'mic-off' : 'mic'} size={15} color="#FFFFFF" />
            )}
            <Text style={styles.btnTabPrimaryText}>{myMuted ? 'Bật mic' : 'Tắt mic'}</Text>
          </TouchableOpacity>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Ionicons name="lock-closed-outline" size={14} color="#94A3B8" />
            <Text style={{ fontSize: rf(12), color: '#94A3B8' }}>Mic đang khoá</Text>
          </View>
        )}
      </View>

      <View style={{ marginTop: 10, gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Ionicons name="desktop-outline" size={15} color={activeShare ? '#AD171C' : '#94A3B8'} />
          <Text style={{ fontSize: rf(13), color: activeShare ? '#0F172A' : '#94A3B8', flex: 1 }}>
            {activeShare
              ? `${nameOf(activeShare.user_id)} đang chia sẻ màn hình (xem trên web)`
              : 'Không ai chia sẻ màn hình'}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
          <Ionicons name="mic-outline" size={15} color={openMics.length ? '#059669' : '#94A3B8'} />
          <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {openMics.length === 0 ? (
              <Text style={{ fontSize: rf(13), color: '#94A3B8' }}>Chưa ai bật mic</Text>
            ) : (
              openMics.map((m) => (
                <TouchableOpacity
                  key={m.id}
                  style={[styles.seatChip, { borderColor: '#A7F3D0', backgroundColor: '#ECFDF5' }]}
                  disabled={!(isChair || isSecretary) || m.user_id === currentUser?.id || busy !== null}
                  onPress={() => toggle(m.user_id, true)}
                >
                  <Text style={[styles.seatChipText, { color: '#059669' }]}>{nameOf(m.user_id)}</Text>
                  {(isChair || isSecretary) && m.user_id !== currentUser?.id ? (
                    <Ionicons name="close" size={14} color="#059669" style={{ marginLeft: 4 }} />
                  ) : null}
                </TouchableOpacity>
              ))
            )}
          </View>
        </View>
        {(isChair || isSecretary) && openMics.some((m) => m.user_id !== currentUser?.id) ? (
          <Text style={{ fontSize: rf(11), color: '#94A3B8' }}>
            Chủ trì/Thư ký: bấm vào tên để tắt mic người đó.
          </Text>
        ) : null}
      </View>
    </View>
  );
}
