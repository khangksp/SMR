import { Ionicons } from '@expo/vector-icons';

/** Biểu tượng + màu theo loại file (giống trang "Tài liệu của tôi" trên web). */
export function fileIcon(ext: string): { name: keyof typeof Ionicons.glyphMap; color: string } {
  if (ext === 'pdf') return { name: 'document-text', color: '#DC2626' };
  if (['doc', 'docx', 'odt', 'rtf', 'txt'].includes(ext)) return { name: 'document', color: '#2563EB' };
  if (['xls', 'xlsx'].includes(ext)) return { name: 'grid', color: '#16A34A' };
  if (['ppt', 'pptx'].includes(ext)) return { name: 'easel', color: '#EA580C' };
  if (['png', 'jpg', 'jpeg'].includes(ext)) return { name: 'image', color: '#7C3AED' };
  return { name: 'document-outline', color: '#64748B' };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Ngày dạng 07/12/2026 (trống nếu không đọc được). */
export function shortDate(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}
