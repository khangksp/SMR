import { useQuery } from "@tanstack/react-query";

import { roomService } from "@/services/roomService";

export function useRooms() {
  return useQuery({ queryKey: ["rooms"], queryFn: () => roomService.list() });
}
