import { MinutesStatus } from '@/types';

export interface MinutesBadgeInfo {
  label: string;
  color: string;
  bgColor: string;
  borderColor: string;
  iconName: string;
}

export function getMinutesStatusBadge(status?: MinutesStatus | string | null): MinutesBadgeInfo {
  switch (status) {
    case 'DU_THAO':
      return {
        label: 'Dự thảo biên bản',
        color: '#D97706',
        bgColor: '#FEF3C7',
        borderColor: '#FDE68A',
        iconName: 'create-outline',
      };
    case 'CHO_DUYET':
      return {
        label: 'Chờ Chủ trì duyệt',
        color: '#2563EB',
        bgColor: '#EFF6FF',
        borderColor: '#BFDBFE',
        iconName: 'hourglass-outline',
      };
    case 'DA_DUYET':
      return {
        label: 'Đã phê duyệt',
        color: '#059669',
        bgColor: '#ECFDF5',
        borderColor: '#A7F3D0',
        iconName: 'checkmark-done-circle-outline',
      };
    default:
      return {
        label: 'Chưa có biên bản',
        color: '#64748B',
        bgColor: '#F1F5F9',
        borderColor: '#E2E8F0',
        iconName: 'document-text-outline',
      };
  }
}
