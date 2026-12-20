import { useQuery } from "@tanstack/react-query";

import { attendanceService } from "@/services/attendanceService";

export function useAttendanceStats(meetingId: number) {
  return useQuery({
    queryKey: ["attendance", meetingId],
    queryFn: () => attendanceService.getStats(meetingId),
    enabled: Number.isFinite(meetingId),
  });
}
