import { SpeakingRequest, SpeakingStatus } from '@/types';

/** Người này đang phát biểu thật: được duyệt VÀ tới lượt (Chủ trì duyệt nhiều người thì nói theo thứ tự
 *  duyệt). Dữ liệu cũ không có `dang_phat_bieu` thì coi như đúng. */
export function isSpeakingNow(r: Pick<SpeakingRequest, 'trang_thai' | 'dang_phat_bieu'> | null | undefined): boolean {
  return !!r && r.trang_thai === 'DA_CHAP_NHAN' && r.dang_phat_bieu !== false;
}

export function getSpeakingStatusBadge(status: SpeakingStatus): {
  label: string;
  color: string;
  bgColor: string;
  borderColor: string;
  iconName: string;
} {
  switch (status) {
    case 'DA_CHAP_NHAN':
      return {
        label: 'Được phát biểu',
        color: '#059669',
        bgColor: '#ECFDF5',
        borderColor: '#A7F3D0',
        iconName: 'mic-outline',
      };
    case 'DANG_CHO':
      return {
        label: 'Đang chờ duyệt',
        color: '#D97706',
        bgColor: '#FFFBEB',
        borderColor: '#FDE68A',
        iconName: 'time-outline',
      };
    case 'TU_CHOI':
      return {
        label: 'Từ chối',
        color: '#DC2626',
        bgColor: '#FEF2F2',
        borderColor: '#FECACA',
        iconName: 'close-circle-outline',
      };
    case 'DA_PHAT_BIEU':
      return {
        label: 'Đã phát biểu',
        color: '#475569',
        bgColor: '#F1F5F9',
        borderColor: '#CBD5E1',
        iconName: 'checkmark-done-outline',
      };
    case 'DA_HUY':
    default:
      return {
        label: 'Đã hủy',
        color: '#94A3B8',
        bgColor: '#F8FAFC',
        borderColor: '#E2E8F0',
        iconName: 'remove-circle-outline',
      };
  }
}
