import { request } from "@/api/client";
import type { Room, SeatingLayout, TrangThaiPhong } from "@/types";

export interface RoomInput {
  ten_phong: string;
  suc_chua: number;
  vi_tri: string;
  trang_thai: TrangThaiPhong;
  ghi_chu?: string;
}

/** Cuộc họp đang chiếm một phòng trong khung giờ đã hỏi. */
export interface RoomBusy {
  meeting_id: number;
  tieu_de: string;
  trang_thai: string;
  thoi_gian_bat_dau: string;
  thoi_gian_ket_thuc: string;
}

export const roomService = {
  list() {
    return request<Room[]>({ method: "GET", url: "/rooms" });
  },

  /** Phòng nào bận trong [start, end) (end bỏ trống = start + 2 giờ) — key là room_id. */
  availability(start: string, end?: string, excludeMeetingId?: number) {
    return request<{ busy: Record<string, RoomBusy> }>({
      method: "GET",
      url: "/rooms/availability",
      params: { start, end, exclude_meeting_id: excludeMeetingId },
    });
  },

  create(values: RoomInput) {
    return request<Room>({ method: "POST", url: "/rooms", data: values });
  },

  update(roomId: number, values: RoomInput) {
    return request<Room>({ method: "PUT", url: `/rooms/${roomId}`, data: values });
  },

  remove(roomId: number) {
    return request<null>({ method: "DELETE", url: `/rooms/${roomId}` });
  },

  updateSeatLayout(roomId: number, layout: SeatingLayout) {
    return request<Room>({ method: "PUT", url: `/rooms/${roomId}/seat-layout`, data: { layout } });
  },


};
