import { useQuery } from "@tanstack/react-query";

import { seatingChartService } from "@/services/seatingChartService";

export function useSeatingChart(meetingId: number) {
  return useQuery({
    queryKey: ["seating-chart", meetingId],
    queryFn: () => seatingChartService.get(meetingId),
    enabled: Number.isFinite(meetingId),
  });
}
