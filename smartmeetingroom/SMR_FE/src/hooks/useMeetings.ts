import { useQuery } from "@tanstack/react-query";

import { meetingService } from "@/services/meetingService";

export function useMeetings() {
  return useQuery({ queryKey: ["meetings"], queryFn: meetingService.list });
}
