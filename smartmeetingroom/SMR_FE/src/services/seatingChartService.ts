import { request } from "@/api/client";
import type { SeatingAssignment, SeatingChart, SeatingLayout } from "@/types";

export const seatingChartService = {
  get(meetingId: number) {
    return request<SeatingChart>({ method: "GET", url: `/meetings/${meetingId}/seating-chart` });
  },

  updateLayout(meetingId: number, layout: SeatingLayout) {
    return request<SeatingChart>({
      method: "PUT",
      url: `/meetings/${meetingId}/seating-chart`,
      data: { layout },
    });
  },

  /** userId bỏ trống = tự đăng ký ghế cho chính mình (BE cho phép mọi người tham dự); Thư ký mới
   * được truyền user_id của người khác. */
  assign(meetingId: number, userId: number | null, viTri: string) {
    return request<SeatingAssignment>({
      method: "POST",
      url: `/meetings/${meetingId}/seating-chart/assignments`,
      data: userId ? { user_id: userId, vi_tri: viTri } : { vi_tri: viTri },
    });
  },

  removeAssignment(meetingId: number, assignmentId: number) {
    return request<null>({
      method: "DELETE",
      url: `/meetings/${meetingId}/seating-chart/assignments/${assignmentId}`,
    });
  },
};
