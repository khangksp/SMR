import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PdfAnnotator } from '@/components/document/PdfAnnotator';
import {
  IMAGE_EXTS,
  PersonalDoc,
  formatBytes,
  personalDocFileEndpoint,
  personalDocPreviewEndpoint,
} from '@/services/personalDocService';
import { getAuthToken, refreshAccessToken } from '@/utils/apiClient';
import { API_BASE_URL } from '@/utils/config';
import { downloadAndOpen } from '@/utils/files';
import { triggerHaptic } from '@/utils/haptics';
import { rf } from '@/utils/responsive';

/** Tải bản xem (PDF hoặc ảnh) kèm JWT, trả data URL. Hết hạn đăng nhập thì làm mới token một lần. */
async function fetchPreview(id: number): Promise<string> {
  const url = `${API_BASE_URL}${personalDocPreviewEndpoint(id)}`;
  let token = await getAuthToken();
  let res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (res.status === 401) {
    token = await refreshAccessToken();
    if (!token) throw new Error('Phiên đăng nhập đã hết hạn.');
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  }
  if (!res.ok) {
    let msg = `Không mở được tài liệu (mã ${res.status}).`;
    try {
      const j = await res.json();
      if (j?.message) msg = j.message;
    } catch {
      /* không phải JSON */
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  return await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onloadend = () => resolve(r.result as string);
    r.onerror = () => reject(new Error('Không đọc được dữ liệu tài liệu.'));
    r.readAsDataURL(blob);
  });
}

/**
 * Xem một tài liệu trong kho cá nhân ngay trong app: PDF và Word (máy chủ chuyển sẵn sang PDF) lật trang như
 * kẹp tài liệu, ảnh xem phóng to. Chỉ xem — ghi chú / vẽ tay là của tài liệu cuộc họp.
 */
export function PersonalDocViewer({ doc, onClose }: { doc: PersonalDoc | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const isImage = !!doc && IMAGE_EXTS.has(doc.dinh_dang);

  useEffect(() => {
    if (!doc) return;
    let alive = true;
    setData(null);
    setError(null);
    fetchPreview(doc.id)
      .then((d) => alive && setData(d))
      .catch((e) => {
        if (!alive) return;
        triggerHaptic('error');
        setError(e?.message || 'Không mở được tài liệu.');
      });
    return () => {
      alive = false;
    };
  }, [doc]);

  const openOutside = async () => {
    if (!doc || opening) return;
    setOpening(true);
    try {
      await downloadAndOpen(personalDocFileEndpoint(doc.id), doc.ten_file);
    } catch (e: any) {
      Alert.alert('Không mở được file', e?.message || 'Vui lòng thử lại.');
    } finally {
      setOpening(false);
    }
  };

  const pdfBase64 = data && !isImage ? (data.includes(',') ? data.split(',')[1] : data) : '';

  return (
    <Modal visible={!!doc} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[s.wrap, { paddingTop: insets.top }]}>
        <View style={s.header}>
          <TouchableOpacity onPress={onClose} style={s.iconBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={s.title} numberOfLines={1}>
              {doc?.tieu_de}
            </Text>
            {!!doc && (
              <Text style={s.sub} numberOfLines={1}>
                {doc.ten_file} · {formatBytes(doc.kich_thuoc)}
              </Text>
            )}
          </View>
          <TouchableOpacity onPress={openOutside} style={s.outBtn} disabled={opening}>
            {opening ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name="open-outline" size={16} color="#FFFFFF" />
            )}
            <Text style={s.outText}>Mở ngoài</Text>
          </TouchableOpacity>
        </View>

        <View style={[s.body, { paddingBottom: insets.bottom }]}>
          {error ? (
            <View style={s.center}>
              <Ionicons name="alert-circle-outline" size={44} color="#F87171" />
              <Text style={s.errText}>{error}</Text>
              <TouchableOpacity style={s.retry} onPress={openOutside}>
                <Text style={s.retryText}>Mở bằng ứng dụng khác</Text>
              </TouchableOpacity>
            </View>
          ) : !data ? (
            <View style={s.center}>
              <ActivityIndicator size="large" color="#FFFFFF" />
              <Text style={s.loadText}>Đang mở tài liệu…</Text>
            </View>
          ) : isImage ? (
            <Image source={{ uri: data }} style={s.image} resizeMode="contain" />
          ) : (
            <PdfAnnotator base64={pdfBase64} readOnly />
          )}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#0F172A' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#334155',
  },
  iconBtn: { padding: 2 },
  title: { color: '#FFFFFF', fontSize: rf(15), fontWeight: '700' },
  sub: { color: '#94A3B8', fontSize: rf(12), marginTop: 1 },
  outBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  outText: { color: '#FFFFFF', fontSize: rf(12), fontWeight: '600' },
  body: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 28 },
  loadText: { color: '#CBD5E1', fontSize: rf(13) },
  errText: { color: '#E2E8F0', fontSize: rf(14), textAlign: 'center' },
  retry: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 18, backgroundColor: '#AD171C' },
  retryText: { color: '#FFFFFF', fontWeight: '700', fontSize: rf(13) },
  image: { flex: 1, width: '100%' },
});
