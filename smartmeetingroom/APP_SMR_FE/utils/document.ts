import { DocumentStatus } from '@/types';

export function getDocumentStatusBadge(status: DocumentStatus): {
  label: string;
  color: string;
  bgColor: string;
  borderColor: string;
  iconName: string;
} {
  switch (status) {
    case 'DA_CHOT':
      return {
        label: 'Đã chốt',
        color: '#059669',
        bgColor: '#ECFDF5',
        borderColor: '#A7F3D0',
        iconName: 'checkmark-circle-outline',
      };
    case 'CHO_DUYET_CUOI':
      return {
        label: 'Chờ duyệt cuối',
        color: '#D97706',
        bgColor: '#FFFBEB',
        borderColor: '#FDE68A',
        iconName: 'time-outline',
      };
    case 'DA_NHAN_GOP_Y':
      return {
        label: 'Đã nhận góp ý',
        color: '#7C3AED',
        bgColor: '#F5F3FF',
        borderColor: '#DDD6FE',
        iconName: 'chatbox-ellipses-outline',
      };
    case 'DANG_THAM_VAN':
      return {
        label: 'Đang tham vấn',
        color: '#AD171C',
        bgColor: '#FEF5F5',
        borderColor: '#F5C6C8',
        iconName: 'people-outline',
      };
    case 'CHO_CHU_TRI_DUYET':
      return {
        label: 'Chờ chủ trì duyệt',
        color: '#EA580C',
        bgColor: '#FFF7ED',
        borderColor: '#FFEDD5',
        iconName: 'shield-checkmark-outline',
      };
    case 'DANG_SOAN':
    default:
      return {
        label: 'Đang soạn thảo',
        color: '#475569',
        bgColor: '#F8FAFC',
        borderColor: '#E2E8F0',
        iconName: 'create-outline',
      };
  }
}
