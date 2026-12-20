import { ParticipantRole, InviteStatus, AttendanceStatus } from '@/types';

export function getRoleBadgeInfo(role: ParticipantRole): { label: string; color: string; bgColor: string; borderColor: string } {
  switch (role) {
    case 'CHU_TRI':
      return {
        label: 'Chủ trì',
        color: '#7C3AED',
        bgColor: '#F5F3FF',
        borderColor: '#DDD6FE',
      };
    case 'THU_KY':
      return {
        label: 'Thư ký',
        color: '#AD171C',
        bgColor: '#FEF5F5',
        borderColor: '#F5C6C8',
      };
    case 'DON_VI_THAM_VAN':
      return {
        label: 'Tham vấn',
        color: '#D97706',
        bgColor: '#FFFBEB',
        borderColor: '#FDE68A',
      };
    case 'HO_TRO_DIEU_HANH':
      return {
        label: 'Hỗ trợ điều hành',
        color: '#059669',
        bgColor: '#ECFDF5',
        borderColor: '#A7F3D0',
      };
    case 'THANH_VIEN':
    default:
      return {
        label: 'Thành viên',
        color: '#475569',
        bgColor: '#F8FAFC',
        borderColor: '#E2E8F0',
      };
  }
}

export function getInviteStatusBadgeInfo(status: InviteStatus): { label: string; color: string; bgColor: string } {
  switch (status) {
    case 'DA_CHAP_NHAN':
      return { label: 'Đã xác nhận', color: '#059669', bgColor: '#ECFDF5' };
    case 'TU_CHOI':
      return { label: 'Từ chối', color: '#DC2626', bgColor: '#FEF2F2' };
    case 'CHO_PHAN_HOI':
    default:
      return { label: 'Chờ phản hồi', color: '#D97706', bgColor: '#FFFBEB' };
  }
}

export function getAttendanceStatusBadgeInfo(status: AttendanceStatus): { label: string; color: string; bgColor: string } {
  switch (status) {
    case 'CO_MAT':
      return { label: 'Có mặt', color: '#059669', bgColor: '#ECFDF5' };
    case 'VANG_MAT':
      return { label: 'Vắng mặt', color: '#DC2626', bgColor: '#FEF2F2' };
    case 'CHUA_DIEM_DANH':
    default:
      return { label: 'Chưa điểm danh', color: '#64748B', bgColor: '#F1F5F9' };
  }
}
