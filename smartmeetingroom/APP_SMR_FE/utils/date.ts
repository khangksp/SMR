import { MeetingStatus, MeetingType } from '@/types';

/**
 * Định dạng ngày giờ chuẩn Việt Nam (ví dụ: "09:00 - 10:30, 20/08/2026")
 */
export function formatMeetingDateTime(startTimeStr: string, endTimeStr?: string | null): string {
  if (!startTimeStr) return 'Chưa xác định';

  try {
    const startDate = new Date(startTimeStr);
    const hoursStart = String(startDate.getHours()).padStart(2, '0');
    const minutesStart = String(startDate.getMinutes()).padStart(2, '0');
    const day = String(startDate.getDate()).padStart(2, '0');
    const month = String(startDate.getMonth() + 1).padStart(2, '0');
    const year = startDate.getFullYear();

    const timePartStart = `${hoursStart}:${minutesStart}`;
    const datePart = `${day}/${month}/${year}`;

    if (endTimeStr) {
      const endDate = new Date(endTimeStr);
      const hoursEnd = String(endDate.getHours()).padStart(2, '0');
      const minutesEnd = String(endDate.getMinutes()).padStart(2, '0');
      const timePartEnd = `${hoursEnd}:${minutesEnd}`;
      return `${timePartStart} - ${timePartEnd}, ${datePart}`;
    }

    return `${timePartStart}, ${datePart}`;
  } catch {
    return startTimeStr;
  }
}

/**
 * Định dạng riêng phần giờ (ví dụ: "09:00")
 */
export function formatTimeOnly(dateStr: string): string {
  try {
    const d = new Date(dateStr);
    const hours = String(d.getHours()).padStart(2, '0');
    const minutes = String(d.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
  } catch {
    return dateStr;
  }
}

/**
 * Định dạng riêng ngày (ví dụ: "Thứ Hai, 20/08/2026")
 */
export function formatDateWithWeekday(dateStr: string): string {
  try {
    const d = new Date(dateStr);
    const weekdays = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
    const weekday = weekdays[d.getDay()];
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${weekday}, ${day}/${month}/${year}`;
  } catch {
    return dateStr;
  }
}

/**
 * Trả về thông tin hiển thị (nhãn, màu chữ, màu nền) theo trạng thái cuộc họp
 */
export function getMeetingStatusBadge(status: MeetingStatus): {
  label: string;
  color: string;
  bgColor: string;
  borderColor: string;
  iconName: string;
} {
  switch (status) {
    case 'DANG_DIEN_RA':
      return {
        label: 'Đang diễn ra',
        color: '#DC2626',
        bgColor: '#FEF2F2',
        borderColor: '#FECACA',
        iconName: 'radio-button-on',
      };
    case 'DA_LEN_LICH':
      return {
        label: 'Đã lên lịch',
        color: '#2563EB',
        bgColor: '#EFF6FF',
        borderColor: '#BFDBFE',
        iconName: 'calendar-outline',
      };
    case 'DANG_CHUAN_BI_TAI_LIEU':
      return {
        label: 'Chuẩn bị tài liệu',
        color: '#D97706',
        bgColor: '#FFFBEB',
        borderColor: '#FDE68A',
        iconName: 'document-text-outline',
      };
    case 'DA_KET_THUC':
      return {
        label: 'Đã kết thúc',
        color: '#475569',
        bgColor: '#F1F5F9',
        borderColor: '#CBD5E1',
        iconName: 'checkmark-circle-outline',
      };
    case 'DA_HUY':
      return {
        label: 'Đã hủy',
        color: '#991B1B',
        bgColor: '#FEE2E2',
        borderColor: '#FCA5A5',
        iconName: 'close-circle-outline',
      };
    default:
      return {
        label: status,
        color: '#64748B',
        bgColor: '#F8FAFC',
        borderColor: '#E2E8F0',
        iconName: 'help-circle-outline',
      };
  }
}
