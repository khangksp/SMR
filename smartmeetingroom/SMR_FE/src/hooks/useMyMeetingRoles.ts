import { useMemo } from "react";

import { useAuth } from "@/hooks/useAuth";
import { useMeetingParticipants } from "@/hooks/useMeetingParticipants";
import type { VaiTro } from "@/types";

/** Vai trò của user hiện tại trong 1 cuộc họp cụ thể — dùng để ẩn/khoá các nút thao tác
 * mà BE sẽ từ chối (400) nếu user không có vai trò tương ứng (xem API_DOCS.md mục 1.3). */
export function useMyMeetingRoles(meetingId: number) {
  const { user } = useAuth();
  const { data: participants, isLoading } = useMeetingParticipants(meetingId);

  const roles = useMemo<VaiTro[]>(() => {
    if (!user || !participants) return [];
    return participants.find((p) => p.user_id === user.id)?.roles ?? [];
  }, [participants, user]);

  const hasRole = (...checked: VaiTro[]) => checked.some((role) => roles.includes(role));

  return { roles, hasRole, isLoading };
}
