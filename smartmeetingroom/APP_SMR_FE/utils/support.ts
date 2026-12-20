import { SupportRequestStatus } from '@/types';

export interface SupportBadgeInfo {
  label: string;
  color: string;
  bgColor: string;
  borderColor: string;
  iconName: string;
}

export function getSupportStatusBadge(status?: SupportRequestStatus | string | null): SupportBadgeInfo {
  switch (status) {
    case 'CHO_XU_LY':
      return {
        label: 'Chờ xử lý',
        color: '#D97706',
        bgColor: '#FEF3C7',
        borderColor: '#FDE68A',
        iconName: 'hourglass-outline',
      };
    case 'DA_XU_LY':
      return {
        label: 'Đã hỗ trợ xong',
        color: '#059669',
        bgColor: '#ECFDF5',
        borderColor: '#A7F3D0',
        iconName: 'checkmark-circle-outline',
      };
    case 'DA_HUY':
      return {
        label: 'Đã hủy',
        color: '#64748B',
        bgColor: '#F1F5F9',
        borderColor: '#E2E8F0',
        iconName: 'close-circle-outline',
      };
    default:
      return {
        label: 'Không xác định',
        color: '#64748B',
        bgColor: '#F1F5F9',
        borderColor: '#E2E8F0',
        iconName: 'help-circle-outline',
      };
  }
}
