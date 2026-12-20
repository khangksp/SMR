import { Platform } from 'react-native';

import { getAuthToken, refreshAccessToken } from '@/utils/apiClient';
import { API_BASE_URL } from '@/utils/config';

/**
 * Tiện ích file cho các endpoint `.../file` (được bảo vệ bằng JWT — không mở URL trần được) và
 * multipart upload. Các module native (expo-file-system, expo-sharing, expo-document-picker) được
 * require muộn để build cũ chưa có native module không sập ngay lúc import.
 */

export interface PickedFile {
  uri: string;
  name: string;
  mimeType?: string | null;
  size?: number | null;
}

/** Mở hộp thoại chọn file của hệ thống. Trả null nếu người dùng huỷ. */
export async function pickFile(options?: {
  type?: string | string[];
  multiple?: boolean;
}): Promise<PickedFile[] | null> {
  const DocumentPicker = require('expo-document-picker');
  const res = await DocumentPicker.getDocumentAsync({
    type: options?.type ?? '*/*',
    multiple: options?.multiple ?? false,
    copyToCacheDirectory: true,
  });
  if (res.canceled) return null;
  return res.assets.map((a: any) => ({ uri: a.uri, name: a.name, mimeType: a.mimeType, size: a.size }));
}

/** Phần tử file cho FormData của React Native (không phải File/Blob như web). */
export function toFormFile(file: PickedFile) {
  return {
    uri: Platform.OS === 'android' ? file.uri : file.uri.replace('file://', ''),
    name: file.name,
    type: file.mimeType || 'application/octet-stream',
  } as unknown as Blob;
}

async function authHeader(): Promise<Record<string, string>> {
  let token = await getAuthToken();
  if (!token) token = await refreshAccessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * Tải 1 file được bảo vệ về cache của app (kèm JWT), trả về đường dẫn local. Thử refresh token 1
 * lần nếu 401. `endpoint` là path sau API_BASE_URL, vd `/meetings/1/documents/3/file`.
 */
export async function downloadProtectedFile(endpoint: string, filename: string): Promise<string> {
  const FileSystem = require('expo-file-system/legacy');
  const safeName = filename.replace(/[^\w.\-()À-ɏḀ-ỿ ]+/g, '_');
  const target = `${FileSystem.cacheDirectory}smr_${Date.now()}_${safeName}`;
  const url = `${API_BASE_URL}${endpoint}`;
  let res = await FileSystem.downloadAsync(url, target, { headers: await authHeader() });
  if (res.status === 401) {
    const token = await refreshAccessToken();
    if (!token) throw new Error('Phiên đăng nhập đã hết hạn.');
    res = await FileSystem.downloadAsync(url, target, { headers: { Authorization: `Bearer ${token}` } });
  }
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`Không tải được file (HTTP ${res.status}).`);
  }
  return res.uri as string;
}

const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  mp4: 'video/mp4',
};

export function guessMimeType(filename: string): string | undefined {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXT[ext];
}

/**
 * Tải file rồi MỞ bằng ứng dụng xem của hệ thống:
 * - Android: intent ACTION_VIEW với content:// URI → hộp thoại "Mở bằng…" (PDF reader, Word, trình phát
 *   nhạc...). Không dùng share sheet nữa (trước đây dùng expo-sharing nên trông như "Chia sẻ").
 * - iOS: expo-sharing (Quick Look/Mở bằng) — cách chuẩn trên iOS.
 * Nếu Android không có app nào mở được loại file đó → rơi về share sheet để người dùng tự chọn.
 */
export async function downloadAndOpen(endpoint: string, filename: string, mimeType?: string): Promise<void> {
  const uri = await downloadProtectedFile(endpoint, filename);
  const type = mimeType || guessMimeType(filename) || 'application/octet-stream';

  if (Platform.OS === 'android') {
    try {
      const FileSystem = require('expo-file-system/legacy');
      const IntentLauncher = require('expo-intent-launcher');
      const contentUri: string = await FileSystem.getContentUriAsync(uri);
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
        data: contentUri,
        type,
        flags: 1, // FLAG_GRANT_READ_URI_PERMISSION — app ngoài mới đọc được file trong cache của mình
      });
      return;
    } catch (e: any) {
      console.warn('[Files] Không có app mở trực tiếp, chuyển sang hộp thoại chọn app:', e?.message);
    }
  }

  const Sharing = require('expo-sharing');
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: type, dialogTitle: `Mở ${filename} bằng…`, UTI: undefined });
  } else {
    throw new Error('Thiết bị không hỗ trợ mở file.');
  }
}

/** Tên file gốc từ file_path do BE trả (bỏ tiền tố uuid_ — khớp FileStorageHelper.display_filename). */
export function displayFilename(filePath?: string | null, fallback = 'tai-lieu'): string {
  if (!filePath) return fallback;
  const name = filePath.split('/').pop() || fallback;
  const m = name.match(/^[0-9a-f]{32}_(.+)$/i);
  return m ? m[1] : name;
}
