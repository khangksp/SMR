import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useSocketEvent } from "@/hooks/useSocketEvent";
import { seatingChartService } from "@/services/seatingChartService";

/** Sơ đồ ghế, tự nạp lại khi có người được xếp / đổi ghế. Nghe ở đây chứ không ở từng tab: phòng 3D cần biết ghế mới
 *  thì nhân vật mới đi vào, kể cả khi tab Sơ đồ chỗ ngồi chưa mở lần nào. */
export function useSeatingChart(meetingId: number) {
  const queryClient = useQueryClient();
  useSocketEvent<{ meeting_id: number }>("seating_chart_updated", (d) => {
    if (d.meeting_id === meetingId) queryClient.invalidateQueries({ queryKey: ["seating-chart", meetingId] });
  });
  return useQuery({
    queryKey: ["seating-chart", meetingId],
    queryFn: () => seatingChartService.get(meetingId),
    enabled: Number.isFinite(meetingId),
  });
}
