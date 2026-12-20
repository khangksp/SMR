import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  BackHandler,
  LayoutChangeEvent,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AudioModule, setAudioModeAsync } from 'expo-audio';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSocketEvent } from '@/hooks/useSocketEvent';
import { apiGet, getAuthToken } from '@/utils/apiClient';
import { SOCKET_URL } from '@/utils/config';
import { triggerHaptic } from '@/utils/haptics';

import { joinCall, setCallState, useCallOwner, useCallState } from './callStore';

/** Gia hạn token cho trang nhúng trước khi hết (access token sống 30 phút). */
const TOKEN_REFRESH_MS = 10 * 60 * 1000;
/** Gốc web (cùng máy chủ với API): http://host:port */
const WEB_BASE = SOCKET_URL.replace(/\/$/, '');

/** Máy chủ báo riêng cho người sắp tới lượt ("next") hoặc vừa tới lượt ("now"). */
type SpeakingTurnEvent = { meeting_id: number; kind: 'now' | 'next'; cho_nguoi: string | null };

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * Phòng họp trực tuyến trên app, mở bằng nút "Vào họp" ở màn chi tiết cuộc họp (callStore.joinCall).
 *
 * Chạy trong MỘT WebView mở trang `/meetings/:id/call` của web (cùng code WebRTC + phòng 3D với màn Trong cuộc
 * họp trên web) — app không cần thư viện WebRTC/3D gốc, người trên app và người trên web nối với nhau như nhau.
 *  - Mở phòng: phủ toàn màn hình, XOAY NGANG (quay khung 90° — app khoá dọc, chưa có module xoay màn hình gốc),
 *    trang dựng phòng 3D + kẹp tài liệu tràn màn. Nút kiểu Google Meet: một thanh nhỏ nổi giữa mép dưới (mic,
 *    phát biểu, thu nhỏ, rời họp), tự ẩn sau 5 giây, chạm nhẹ vào màn để hiện lại.
 *  - Thu nhỏ: về màn dọc, WebView co lại 2 px trong thanh dưới đáy (trang bỏ phần 3D cho nhẹ) — vẫn nghe tiếp khi
 *    xem tab Tài liệu / Phát biểu…
 * WebView luôn nằm cùng một chỗ trong cây nên đổi qua lại không phải tải lại, không ngắt tiếng.
 *
 * Chỉ đưa ACCESS token vào trang (refresh token của app bị máy chủ xoay vòng — trang dùng là app bị đăng xuất);
 * app tự gia hạn rồi đưa token mới mỗi 10 phút hoặc khi trang báo `need_token`.
 */
export function MeetingCallBar({ meetingId }: { meetingId: number }) {
  const insets = useSafeAreaInsets();
  const call = useCallState();
  // cùng cuộc họp mở 2 màn chồng nhau → chỉ màn trên cùng chạy phòng họp
  const owner = useCallOwner(meetingId);
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const inCall = owner && call.inCall && call.meetingId === meetingId;
  const room = inCall && call.room;
  const [src, setSrc] = useState<{ uri: string; token: string } | null>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const web = useRef<WebView>(null);
  const roomRef = useRef(room);
  roomRef.current = room;

  // Thanh nút nổi khi mở phòng: hiện rồi tự ẩn sau 5 s; chạm nhẹ vào màn (trang báo "tap") để hiện/ẩn
  const chromeOpacity = useRef(new Animated.Value(1)).current;
  const [chrome, setChrome] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showChrome = useCallback(
    (show: boolean) => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      hideTimer.current = show ? setTimeout(() => showChrome(false), 5000) : null;
      setChrome(show);
      Animated.timing(chromeOpacity, { toValue: show ? 1 : 0, duration: 180, useNativeDriver: true }).start();
    },
    [chromeOpacity],
  );
  useEffect(() => {
    if (room) showChrome(true);
    else if (hideTimer.current) clearTimeout(hideTimer.current);
  }, [room, showChrome]);
  useEffect(
    () => () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    },
    [],
  );

  const run = (js: string) => web.current?.injectJavaScript(`try { ${js} } catch (e) {} true;`);

  /** Token còn hạn: gọi một API nhẹ (apiFetch tự gia hạn khi cần) rồi đọc token đang lưu. */
  const freshToken = useCallback(async () => {
    try {
      await apiGet('/auth/me');
    } catch {
      /* lỗi mạng: vẫn thử với token đang có */
    }
    return getAuthToken();
  }, []);

  const pushToken = useCallback(async () => {
    const t = await freshToken();
    if (t) web.current?.injectJavaScript(`window.__smrCall && window.__smrCall.setToken(${JSON.stringify(t)}); true;`);
  }, [freshToken]);

  // Bấm "Vào họp" → lấy token rồi mở WebView (một lần cho mỗi lần vào)
  useEffect(() => {
    if (!inCall) {
      setSrc(null);
      return;
    }
    if (src) return;
    let cancelled = false;
    (async () => {
      const t = await freshToken();
      if (cancelled) return;
      if (!t) {
        Alert.alert('Chưa vào được', 'Phiên đăng nhập đã hết hạn, hãy đăng nhập lại.');
        setCallState(null);
        return;
      }
      // phát tiếng qua loa ngoài, vẫn phát khi màn hình khoá / app chạy nền (Android vẫn cần app còn mở)
      setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, allowsRecording: true }).catch(() => undefined);
      const view = roomRef.current ? 'room' : 'audio';
      // cut = phần đỉnh máy (camera đục lỗ) — khi xoay ngang thành mép trái của trang
      const cut = Math.round(insets.top);
      setSrc({ uri: `${WEB_BASE}/meetings/${meetingId}/call?view=${view}&cut=${cut}`, token: t });
    })();
    return () => {
      cancelled = true;
    };
    // insets.top chỉ cần lúc vào phòng
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inCall, src, meetingId, freshToken]);

  // Đổi chế độ xem của trang theo app (mở phòng 3D / thu nhỏ)
  useEffect(() => {
    if (call.ready) run(`window.__smrCall && window.__smrCall.setView(${JSON.stringify(room ? 'room' : 'audio')})`);
  }, [room, call.ready]);

  // Đang mở phòng: phím Back = thu nhỏ, không rời màn cuộc họp
  useEffect(() => {
    if (!room) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setCallState({ room: false });
      return true;
    });
    return () => sub.remove();
  }, [room]);

  const leave = useCallback(() => {
    triggerHaptic('light');
    web.current?.injectJavaScript('window.__smrCall && window.__smrCall.leave(); true;');
    setCallState(null);
  }, []);

  // rời màn cuộc họp (màn đang giữ phòng) → rời phòng
  useEffect(
    () => () => {
      if (ownerRef.current) setCallState(null);
    },
    [],
  );

  // gia hạn token định kỳ cho trang nhúng
  useEffect(() => {
    if (!inCall) return;
    const timer = setInterval(pushToken, TOKEN_REFRESH_MS);
    return () => clearInterval(timer);
  }, [inCall, pushToken]);

  // Sắp tới lượt / tới lượt. Đang mở phòng thì trang nhúng tự hiện popup; đang xem tab khác hoặc chưa vào phòng thì
  // app báo bằng hộp thoại.
  useSocketEvent<SpeakingTurnEvent>('speaking_turn', (turn) => {
    if (turn.meeting_id !== meetingId || !owner) return;
    triggerHaptic(turn.kind === 'now' ? 'success' : 'heavy');
    if (roomRef.current) {
      showChrome(true);
      return;
    }
    if (turn.kind === 'next') {
      Alert.alert(
        'Sắp tới lượt bạn phát biểu',
        `${turn.cho_nguoi ?? 'Người trước'} nói xong là tới bạn. Chuẩn bị nội dung và micro nhé.`,
        [{ text: 'Đã rõ' }],
      );
      return;
    }
    Alert.alert('Tới lượt bạn phát biểu', 'Mic đã mở khoá cho bạn. Nói xong thì bấm "Nói xong" để nhường lượt.', [
      { text: 'Đóng', style: 'cancel' },
      { text: 'Vào phòng họp', onPress: () => joinCall(meetingId) },
    ]);
  });

  const toggleMic = async () => {
    triggerHaptic('light');
    if (room) showChrome(true);
    if (call.muted) {
      // WebView chỉ được dùng micro khi chính app đã có quyền micro
      const p = await AudioModule.requestRecordingPermissionsAsync();
      if (!p.granted) {
        Alert.alert('Cần quyền micro', 'Vào Cài đặt → Ứng dụng → Smart Meeting → Quyền để bật micro.');
        return;
      }
    }
    run(`window.__smrCall && window.__smrCall.setMuted(${call.muted ? 'false' : 'true'})`);
  };

  const toggleHand = () => {
    triggerHaptic('light');
    showChrome(true);
    run('window.__smrCall && window.__smrCall.toggleHand()');
  };

  const onMessage = (e: WebViewMessageEvent) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (msg.type === 'ready') {
      setCallState({ ready: true });
      // trang (tải lại) luôn theo chế độ xem app đang mở
      run(`window.__smrCall && window.__smrCall.setView(${JSON.stringify(roomRef.current ? 'room' : 'audio')})`);
    }
    else if (msg.type === 'need_token') pushToken();
    else if (msg.type === 'tap') showChrome(!chrome);
    else if (msg.type === 'state') {
      // chế độ xem do app quyết, không lấy theo trang
      const { type: _t, view: _v, ...rest } = msg;
      setCallState(rest as never);
    }
  };

  const onRootLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (!box || box.w !== width || box.h !== height) setBox({ w: width, h: height });
  };

  if (!inCall) return null;

  const status = !call.ready
    ? 'Đang vào phòng…'
    : call.speaker
      ? `${call.speaker} đang phát biểu`
      : `Đang họp · ${call.online + 1} người`;

  // Khung xoay ngang: rộng = chiều cao màn, cao = chiều rộng màn, quay 90° quanh tâm → phủ kín màn dọc.
  // Trang tràn hết khung; mép trái (sau khi quay) là đỉnh máy — trang tự chừa chỗ camera đục lỗ (tham số cut).
  const rotator =
    room && box
      ? {
          position: 'absolute' as const,
          width: box.h,
          height: box.w,
          left: (box.w - box.h) / 2,
          top: (box.h - box.w) / 2,
          transform: [{ rotate: '90deg' }],
        }
      : room
        ? { flex: 1, opacity: 0 }
        : null;

  return (
    <View
      style={room ? styles.roomRoot : [styles.bar, { paddingBottom: 8 + insets.bottom }]}
      onLayout={room ? onRootLayout : undefined}
    >
      {room ? <StatusBar hidden /> : null}
      <View style={rotator}>
        {/* WebView: chiếm cả khung khi mở phòng; khi thu nhỏ co 2 px (vẫn chạy, vẫn phát tiếng). Giữ nguyên chiều
            rộng để trang không bị phóng to sai khi mở lại. */}
        <View style={room ? styles.webRoom : styles.webHidden}>
          {src && (
            <WebView
              ref={web}
              source={{ uri: src.uri }}
              injectedJavaScriptBeforeContentLoaded={
                `try { localStorage.setItem('smr_access_token', ${JSON.stringify(src.token)}); ` +
                `localStorage.removeItem('smr_refresh_token'); } catch (e) {} true;`
              }
              onMessage={onMessage}
              javaScriptEnabled
              domStorageEnabled
              // Android: KHÔNG dùng "wide viewport" — tạo ở cỡ nhỏ rồi phóng to thì trang bị zoom sai (×4)
              scalesPageToFit={false}
              setBuiltInZoomControls={false}
              mediaPlaybackRequiresUserAction={false}
              allowsInlineMediaPlayback
              mediaCapturePermissionGrantType="grant"
              originWhitelist={['*']}
              // bản dev: cho chrome://inspect soi trang nhúng (thống kê WebRTC, thẻ <audio>)
              webviewDebuggingEnabled={__DEV__}
              onError={() => setCallState({ error: 'Không mở được phòng họp. Kiểm tra kết nối mạng.' })}
              style={styles.web}
            />
          )}
          {room && !call.ready ? (
            <View style={styles.roomLoading} pointerEvents="none">
              <ActivityIndicator color="#fff" />
              <Text style={styles.roomLoadingText}>Đang vào phòng họp…</Text>
            </View>
          ) : null}
        </View>

        {room ? (
          <Animated.View
            style={[styles.roomCtrlsWrap, { opacity: chromeOpacity }]}
            pointerEvents={chrome ? 'box-none' : 'none'}
          >
            <View style={styles.roomCtrls}>
              {/* Chưa được phép nói thì không có nút mic (máy chủ cũng khoá riêng) */}
              {call.canSpeak ? (
                <CtrlButton
                  icon={call.muted ? 'mic-off' : 'mic'}
                  label={call.muted ? 'Bật micro' : 'Tắt micro'}
                  tone={call.muted ? 'danger' : 'idle'}
                  disabled={!call.ready || !call.live}
                  onPress={toggleMic}
                />
              ) : null}
              <CtrlButton
                icon={call.turn === 'now' ? 'checkmark' : 'hand-left'}
                label={
                  call.turn === 'now'
                    ? 'Nói xong'
                    : call.hand === 'none'
                      ? 'Đăng ký phát biểu'
                      : call.hand === 'accepted'
                        ? 'Rút lượt phát biểu'
                        : 'Huỷ đăng ký phát biểu'
                }
                tone={call.hand === 'accepted' ? 'ok' : call.hand === 'waiting' ? 'active' : 'idle'}
                disabled={!call.ready || !call.live}
                onPress={toggleHand}
              />
              <CtrlButton icon="contract" label="Thu nhỏ" tone="idle" onPress={() => setCallState({ room: false })} />
              <CtrlButton icon="call" label="Rời họp" tone="leave" onPress={leave} />
            </View>
          </Animated.View>
        ) : null}
      </View>

      {!room ? (
        <View style={styles.row}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={styles.statusRow}>
              {!call.ready ? <ActivityIndicator size="small" color="#fff" /> : <View style={[styles.dot, call.speaker && styles.dotLive]} />}
              <Text style={styles.status} numberOfLines={1}>
                {status}
              </Text>
            </View>
            {call.turn !== 'none' && !call.error ? (
              <Text style={[styles.sub, styles.turn]} numberOfLines={2}>
                {call.turn === 'now'
                  ? 'Tới lượt bạn phát biểu'
                  : `Sắp tới lượt bạn, sau ${call.waitingFor ?? 'người đang phát biểu'}`}
              </Text>
            ) : null}
            {(call.recording || call.error) && (
              <Text style={[styles.sub, call.error && { color: '#FCD34D' }]} numberOfLines={2}>
                {call.error ?? '● Đang ghi âm lượt phát biểu của bạn'}
              </Text>
            )}
          </View>
          {call.canSpeak ? (
            <TouchableOpacity
              style={[styles.roundBtn, !call.muted && styles.roundBtnOn]}
              onPress={toggleMic}
              disabled={!call.ready || !call.live}
              accessibilityLabel={call.muted ? 'Bật micro' : 'Tắt micro'}
            >
              <Ionicons name={call.muted ? 'mic-off' : 'mic'} size={20} color="#fff" />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={styles.roundBtn}
            onPress={() => {
              triggerHaptic('light');
              setCallState({ room: true });
            }}
            accessibilityLabel="Mở phòng họp"
          >
            <Ionicons name={call.sharing ? 'desktop' : 'expand'} size={19} color="#fff" />
            {call.sharing && <View style={styles.badge} />}
          </TouchableOpacity>
          <TouchableOpacity style={[styles.roundBtn, styles.leaveBtn]} onPress={leave} accessibilityLabel="Rời họp">
            <Ionicons name="call" size={19} color="#fff" style={{ transform: [{ rotate: '135deg' }] }} />
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}

/** Nút tròn nhỏ trên thanh nổi (chỉ biểu tượng, như Google Meet). Rời họp: viên thuốc đỏ dài hơn cho khỏi nhầm. */
function CtrlButton({
  icon,
  label,
  tone,
  disabled,
  onPress,
}: {
  icon: IconName;
  label: string;
  tone: 'idle' | 'danger' | 'active' | 'ok' | 'leave';
  disabled?: boolean;
  onPress: () => void;
}) {
  const bg = { idle: 'rgba(255,255,255,0.16)', danger: '#EA4335', active: '#2563EB', ok: '#16A34A', leave: '#DC2626' }[tone];
  return (
    <TouchableOpacity
      style={[styles.ctrl, tone === 'leave' && styles.ctrlLeave, { backgroundColor: bg }, disabled && { opacity: 0.4 }]}
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}
      activeOpacity={0.75}
      hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
    >
      <Ionicons name={icon} size={19} color="#fff" style={tone === 'leave' ? { transform: [{ rotate: '135deg' }] } : undefined} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 14,
    paddingTop: 8,
    backgroundColor: '#111827',
  },
  roomRoot: { ...StyleSheet.absoluteFillObject, backgroundColor: '#000', zIndex: 100, elevation: 100 },
  webHidden: { height: 2, width: '100%', opacity: 0.01, overflow: 'hidden' },
  webRoom: { flex: 1, backgroundColor: '#0b0b0d', overflow: 'hidden' },
  web: { flex: 1, backgroundColor: '#0b0b0d' },
  roomLoading: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', gap: 8 },
  roomLoadingText: { color: 'rgba(255,255,255,0.7)', fontSize: 13 },
  roomCtrlsWrap: { position: 'absolute', left: 0, right: 0, bottom: 10, alignItems: 'center' },
  roomCtrls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 5,
    borderRadius: 26,
    backgroundColor: 'rgba(17,17,20,0.72)',
  },
  ctrl: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  ctrlLeave: { width: 56 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 2 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#22C55E' },
  dotLive: { backgroundColor: '#EF4444' },
  status: { color: '#fff', fontSize: 14, fontWeight: '600', flexShrink: 1 },
  sub: { color: '#FCA5A5', fontSize: 12, marginTop: 2 },
  turn: { color: '#FDE68A', fontWeight: '700' },
  roundBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundBtnOn: { backgroundColor: '#AD171C' },
  leaveBtn: { backgroundColor: '#DC2626' },
  badge: { position: 'absolute', top: 6, right: 6, width: 8, height: 8, borderRadius: 4, backgroundColor: '#22C55E' },
});
