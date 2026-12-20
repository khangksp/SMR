import { useCallback, useState } from 'react';
import { Alert } from 'react-native';

import { downloadAndOpen } from '@/utils/files';

/** Mở file được bảo vệ (tài liệu, góp ý, chương trình, ghi âm) bằng app ngoài — có trạng thái bận
 * theo từng endpoint để hiện spinner đúng nút. */
export function useFileActions() {
  const [busy, setBusy] = useState<string | null>(null);

  const openFile = useCallback(
    async (endpoint: string, filename: string, mimeType?: string) => {
      if (busy) return;
      setBusy(endpoint);
      try {
        await downloadAndOpen(endpoint, filename, mimeType);
      } catch (e: any) {
        Alert.alert('Không mở được file', e?.message || 'Vui lòng thử lại.');
      } finally {
        setBusy(null);
      }
    },
    [busy],
  );

  return { openFile, busyEndpoint: busy };
}
