import { apiGet, apiPost, apiPut, apiDelete } from '@/utils/apiClient';
import { Room } from '@/types';

/**
 * Lấy danh sách toàn bộ phòng họp thông minh (GET /rooms)
 */
export async function getRooms(): Promise<Room[]> {
  const res = await apiGet<Room[]>('/rooms');
  return Array.isArray(res) ? res : [];
}

/** Cuộc họp đang chiếm một phòng trong khung giờ đã hỏi. */
export interface RoomBusy {
  meeting_id: number;
  tieu_de: string;
  trang_thai: string;
  thoi_gian_bat_dau: string;
  thoi_gian_ket_thuc: string;
}

/**
 * Phòng nào bận trong [start, end) (GET /rooms/availability) — trả về {room_id: cuộc họp đang chiếm}.
 * Phòng không có trong kết quả là trống.
 */
export async function getRoomAvailability(start: string, end?: string): Promise<Record<string, RoomBusy>> {
  const res = await apiGet<{ busy: Record<string, RoomBusy> }>('/rooms/availability', { start, end });
  return res?.busy ?? {};
}

/**
 * Lấy chi tiết một phòng họp (GET /rooms/<id>)
 */
export async function getRoomById(roomId: number): Promise<Room> {
  return apiGet<Room>(`/rooms/${roomId}`);
}

/**
 * Tạo mới phòng họp (POST /rooms)
 */
export async function createRoom(payload: {
  ten_phong: string;
  suc_chua: number;
  vi_tri: string;
  trang_thai?: string;
  ghi_chu?: string;
}): Promise<Room> {
  return apiPost<Room>('/rooms', payload);
}

/**
 * Cập nhật thông tin phòng họp (PUT /rooms/<id>)
 */
export async function updateRoom(
  roomId: number,
  payload: Partial<{
    ten_phong: string;
    suc_chua: number;
    vi_tri: string;
    trang_thai: string;
    ghi_chu?: string;
  }>,
): Promise<Room> {
  return apiPut<Room>(`/rooms/${roomId}`, payload);
}

/**
 * Cập nhật sơ đồ bố trí ghế mặc định của phòng họp (PUT /rooms/<id>/seat-layout)
 */
export async function updateRoomSeatLayout(roomId: number, layout: any): Promise<Room> {
  return apiPut<Room>(`/rooms/${roomId}/seat-layout`, { layout });
}

/**
 * Xóa phòng họp (DELETE /rooms/<id>)
 */
export async function deleteRoom(roomId: number): Promise<void> {
  return apiDelete<void>(`/rooms/${roomId}`);
}
