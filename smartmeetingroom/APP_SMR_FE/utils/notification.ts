import type { Href } from 'expo-router';

import { Notification, NotificationType } from '@/types';

/** Icon + màu theo loại thông báo (BE phát — models/enums.py::LoaiThongBao). */
export function getNotificationVisual(loai?: NotificationType): {
  icon: string;
  iconColor: string;
  bgColor: string;
} {
  switch (loai) {
    case 'THU_MOI':
      return { icon: 'calendar', iconColor: '#AD171C', bgColor: '#FDECEC' };
    case 'NHAC_LICH':
      return { icon: 'alarm', iconColor: '#D97706', bgColor: '#FEF3C7' };
    case 'TAI_LIEU_CHOT':
      return { icon: 'document-text', iconColor: '#7C3AED', bgColor: '#EDE9FE' };
    case 'BIEN_BAN_CONG_BO':
      return { icon: 'newspaper', iconColor: '#059669', bgColor: '#ECFDF5' };
    case 'YEU_CAU_HO_TRO':
      return { icon: 'hand-left', iconColor: '#EA580C', bgColor: '#FFEDD5' };
    case 'BAT_DAU_HOP':
      return { icon: 'play-circle', iconColor: '#059669', bgColor: '#ECFDF5' };
    case 'THAY_DOI_LICH':
      return { icon: 'time', iconColor: '#D97706', bgColor: '#FEF3C7' };
    case 'HUY_HOP':
      return { icon: 'close-circle', iconColor: '#B91C1C', bgColor: '#FEE2E2' };
    case 'TAI_LIEU':
      return { icon: 'document-text', iconColor: '#7C3AED', bgColor: '#EDE9FE' };
    case 'GIAO_VIEC':
      return { icon: 'checkbox', iconColor: '#2563EB', bgColor: '#DBEAFE' };
    case 'BIEN_BAN_DUYET':
      return { icon: 'create', iconColor: '#D97706', bgColor: '#FEF3C7' };
    case 'LAY_Y_KIEN':
      return { icon: 'chatbubbles', iconColor: '#0891B2', bgColor: '#CFFAFE' };
    default:
      return { icon: 'notifications', iconColor: '#64748B', bgColor: '#F1F5F9' };
  }
}

/** Tiêu đề hiển thị theo loại (BE chỉ trả noi_dung, không có tieu_de riêng). */
export function getNotificationTitle(n: Notification): string {
  switch (n.loai) {
    case 'THU_MOI':
      return 'Thư mời tham dự cuộc họp';
    case 'NHAC_LICH':
      return 'Nhắc lịch họp';
    case 'TAI_LIEU_CHOT':
      return 'Tài liệu đã được chốt';
    case 'BIEN_BAN_CONG_BO':
      return 'Biên bản cuộc họp đã được công bố';
    case 'YEU_CAU_HO_TRO':
      return 'Có yêu cầu hỗ trợ cần xử lý';
    case 'BAT_DAU_HOP':
      return 'Cuộc họp đã bắt đầu';
    case 'THAY_DOI_LICH':
      return 'Lịch họp đã thay đổi';
    case 'HUY_HOP':
      return 'Cuộc họp đã bị huỷ';
    case 'TAI_LIEU':
      return 'Tài liệu cần bạn xử lý';
    case 'GIAO_VIEC':
      // Cùng loại GIAO_VIEC nhưng nhiều việc khác nhau (BE services/meetingTask.py): giao mới, nhắc hạn, báo
      // xong, đổi hạn. Thông báo mới có du_lieu.type; thông báo cũ đoán theo nội dung.
      if (n.du_lieu?.type === 'TASK_DEADLINE_CHANGED' || /đã gia hạn việc|đã điều chỉnh thời hạn việc/.test(n.noi_dung))
        return 'Thời hạn công việc thay đổi';
      if (/đến hạn vào ngày mai|đã quá hạn/.test(n.noi_dung)) return 'Nhắc hạn công việc';
      if (/đã hoàn thành việc/.test(n.noi_dung)) return 'Việc đã hoàn thành';
      return 'Công việc được giao';
    case 'BIEN_BAN_DUYET':
      return 'Biên bản cần bạn xử lý';
    case 'LAY_Y_KIEN':
      return 'Xin ý kiến';
    default:
      return 'Thông báo cuộc họp';
  }
}

const TASK_TYPES = new Set(['GIAO_VIEC', 'TASK_ASSIGNED', 'TASK_DEADLINE', 'TASK_DONE', 'TASK_DEADLINE_CHANGED']);
const MEETING_TAB: Record<string, string> = {
  YEU_CAU_HO_TRO: 'SUPPORT',
  SUPPORT_REQUEST: 'SUPPORT',
  BIEN_BAN_CONG_BO: 'MINUTES',
  MINUTES_PUBLISHED: 'MINUTES',
  BIEN_BAN_DUYET: 'MINUTES',
  TAI_LIEU: 'DOCUMENTS',
  TAI_LIEU_CHOT: 'DOCUMENTS',
};

/**
 * Bấm vào thông báo (trong chuông hoặc push) → màn hình cần mở. `type` là loại thông báo (LoaiThongBao)
 * hoặc mã push BE gửi kèm (TASK_ASSIGNED, MINUTES_PUBLISHED...); có `taskId` thì mở luôn popup việc đó,
 * có `pollId` thì mở đúng phiếu lấy ý kiến. null: thông báo không gắn chỗ nào để mở.
 */
export function notificationHref(
  type?: string | null,
  meetingId?: string | number | null,
  taskId?: string | number | null,
  pollId?: string | number | null,
): Href | null {
  if (type && TASK_TYPES.has(type)) {
    return taskId ? { pathname: '/tasks', params: { task: String(taskId) } } : '/tasks';
  }
  if (type === 'LAY_Y_KIEN') {
    // app/polls/index.tsx là '/polls' (bộ sinh kiểu của expo-router ghi nhầm thành '/polls/index')
    return pollId ? { pathname: '/polls/[id]', params: { id: String(pollId) } } : ('/polls' as Href);
  }
  if (!meetingId) return null;
  const tab = type ? MEETING_TAB[type] : undefined;
  return { pathname: '/meeting/[id]', params: tab ? { id: String(meetingId), tab } : { id: String(meetingId) } };
}

const TAB_PATHS = ['/home', '/tasks', '/rooms', '/notifications', '/profile'];

/** Mở đích của một thông báo. Màn chính nằm trên thanh tab: dùng navigate để chuyển tab (kèm tham số,
 *  vd popup việc) thay vì push chồng thêm một bộ tab mới lên trên màn đang mở. */
export function openHref(router: { push: (h: Href) => void; navigate: (h: Href) => void }, href: Href) {
  const path = typeof href === 'string' ? href.split('?')[0] : String((href as { pathname: string }).pathname);
  if (TAB_PATHS.includes(path)) router.navigate(href);
  else router.push(href);
}

/** Bấm một thông báo trong chuông: dùng du_lieu (cùng dữ liệu với push) để mở đúng việc / đúng phiếu. */
export function notificationTarget(n: Notification): Href | null {
  const d = n.du_lieu ?? undefined;
  return notificationHref(d?.type ?? n.loai, n.meeting_id ?? d?.meeting_id, d?.task_id, d?.poll_id);
}
