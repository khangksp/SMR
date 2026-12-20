import { RoomStatus } from '@/types';

export interface RoomBadgeInfo {
  label: string;
  color: string;
  bgColor: string;
  borderColor: string;
  iconName: string;
}

export function getRoomStatusBadge(status?: RoomStatus | string | null): RoomBadgeInfo {
  switch (status) {
    case 'SAN_SANG':
      return {
        label: 'Sẵn sàng',
        color: '#059669',
        bgColor: '#ECFDF5',
        borderColor: '#A7F3D0',
        iconName: 'checkmark-circle-outline',
      };
    case 'DANG_SU_DUNG':
      return {
        label: 'Đang họp',
        color: '#DC2626',
        bgColor: '#FEF2F2',
        borderColor: '#FECACA',
        iconName: 'radio-button-on-outline',
      };
    case 'BAO_TRI':
      return {
        label: 'Bảo trì',
        color: '#D97706',
        bgColor: '#FEF3C7',
        borderColor: '#FDE68A',
        iconName: 'construct-outline',
      };
    default:
      return {
        label: 'Trống',
        color: '#64748B',
        bgColor: '#F1F5F9',
        borderColor: '#E2E8F0',
        iconName: 'easel-outline',
      };
  }
}
