import { useQuery } from "@tanstack/react-query";

import { notificationService } from "@/services/notificationService";
import { useAuth } from "@/hooks/useAuth";

export function useNotifications() {
  const { isAuthenticated } = useAuth();
  return useQuery({
    queryKey: ["notifications"],
    queryFn: notificationService.list,
    enabled: isAuthenticated,
    refetchInterval: 60000,
  });
}
