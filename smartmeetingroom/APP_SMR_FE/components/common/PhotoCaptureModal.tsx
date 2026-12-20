import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';

import { rf } from '@/utils/responsive';

export interface CapturedPhoto {
  uri: string;
  name: string;
  type: string;
}

/** Chụp một ảnh bằng camera sau (dùng expo-camera có sẵn, không cần thêm thư viện chọn ảnh). Chụp xong
 * xem lại, bấm "Dùng ảnh này" mới trả về; "Chụp lại" để chụp tấm khác. */
export function PhotoCaptureModal({
  visible,
  title,
  onClose,
  onDone,
}: {
  visible: boolean;
  title?: string;
  onClose: () => void;
  onDone: (photo: CapturedPhoto) => void;
}) {
  const [permission, requestPermission] = useCameraPermissions();
  const cam = useRef<CameraView>(null);
  const [shot, setShot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setShot(null);
    if (permission && !permission.granted) requestPermission();
  }, [visible, permission, requestPermission]);

  const take = async () => {
    if (!cam.current || busy) return;
    setBusy(true);
    try {
      const pic = await cam.current.takePictureAsync({ quality: 0.6, skipProcessing: false });
      if (pic?.uri) setShot(pic.uri);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={s.root}>
        {shot ? (
          <Image source={{ uri: shot }} style={StyleSheet.absoluteFill} resizeMode="contain" />
        ) : permission?.granted ? (
          <CameraView ref={cam} style={StyleSheet.absoluteFill} facing="back" />
        ) : (
          <View style={s.center}>
            <Ionicons name="camera-outline" size={44} color="#CBD5E1" />
            <Text style={s.permText}>Cần quyền camera để chụp ảnh minh chứng.</Text>
            <TouchableOpacity style={s.permBtn} onPress={requestPermission}>
              <Text style={s.permBtnText}>Cấp quyền camera</Text>
            </TouchableOpacity>
          </View>
        )}

        <View style={s.top}>
          <TouchableOpacity style={s.round} onPress={onClose} accessibilityLabel="Đóng">
            <Ionicons name="close" size={22} color="#FFF" />
          </TouchableOpacity>
          {!!title && (
            <Text style={s.title} numberOfLines={2}>
              {title}
            </Text>
          )}
        </View>

        <View style={s.bottom}>
          {shot ? (
            <>
              <TouchableOpacity style={s.ghost} onPress={() => setShot(null)}>
                <Ionicons name="refresh" size={18} color="#FFF" />
                <Text style={s.ghostText}>Chụp lại</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={s.primary}
                onPress={() => onDone({ uri: shot, name: `minh-chung-${Date.now()}.jpg`, type: 'image/jpeg' })}
              >
                <Ionicons name="checkmark" size={18} color="#FFF" />
                <Text style={s.primaryText}>Dùng ảnh này</Text>
              </TouchableOpacity>
            </>
          ) : (
            permission?.granted && (
              <TouchableOpacity style={s.shutter} onPress={take} disabled={busy} accessibilityLabel="Chụp ảnh">
                {busy ? <ActivityIndicator color="#AD171C" /> : <View style={s.shutterInner} />}
              </TouchableOpacity>
            )
          )}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  permText: { color: '#E2E8F0', fontSize: rf(14), textAlign: 'center' },
  permBtn: { backgroundColor: '#AD171C', paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 },
  permBtnText: { color: '#FFF', fontWeight: '700' },
  top: { position: 'absolute', top: 40, left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  round: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: '#FFF', fontSize: rf(14), fontWeight: '600', textShadowColor: '#000', textShadowRadius: 4 },
  bottom: { position: 'absolute', bottom: 40, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 16 },
  shutter: { width: 74, height: 74, borderRadius: 37, borderWidth: 4, borderColor: '#FFF', alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#FFF' },
  ghost: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.2)' },
  ghostText: { color: '#FFF', fontWeight: '700' },
  primary: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 24, backgroundColor: '#AD171C' },
  primaryText: { color: '#FFF', fontWeight: '700' },
});
