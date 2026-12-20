import { useMemo } from "react";

import { useAuth } from "@/hooks/useAuth";
import { useMeeting } from "@/hooks/useMeeting";
import { useMicStates } from "@/hooks/useMicStates";
import { useMyMeetingRoles } from "@/hooks/useMyMeetingRoles";
import { useScreenShare } from "@/hooks/useScreenShare";
import { useSpeakingQueue } from "@/hooks/useSpeakingQueue";
import { TrangThaiPhatBieu, VaiTro } from "@/types";

/**
 * Ai đang được mở mic + chia sẻ màn hình trong cuộc họp này (một chỗ tính cho mọi màn hình).
 *
 * Luật giống hệt máy chủ (SMR_BE/app/services/speakingFloor.py): Chủ trì, Thư ký, hoặc người đã được đồng ý phát
 * biểu VÀ tới lượt. Ở đây chỉ để ẩn/hiện nút và lọc tiếng/hình — khoá thật nằm ở máy chủ: sửa trang web cho nút hiện
 * ra thì bấm vẫn bị từ chối, và máy người khác không phát tiếng/hình của người chưa được phép.
 */
export function useSpeakingFloor(meetingId: number) {
  const { user } = useAuth();
  const { data: meeting } = useMeeting(meetingId);
  const { data: queue } = useSpeakingQueue(meetingId);
  const { data: micStates } = useMicStates(meetingId);
  const { data: session } = useScreenShare(meetingId);
  const { hasRole } = useMyMeetingRoles(meetingId);

  const live = meeting?.trang_thai === "DANG_DIEN_RA";
  const isModerator = hasRole(VaiTro.CHU_TRI, VaiTro.THU_KY);
  const mine = queue?.find(
    (r) =>
      r.user_id === user?.id &&
      (r.trang_thai === TrangThaiPhatBieu.DANG_CHO || r.trang_thai === TrangThaiPhatBieu.DA_CHAP_NHAN),
  );
  const approved = mine?.trang_thai === TrangThaiPhatBieu.DA_CHAP_NHAN;
  // Đòi đúng `true` (không coi thiếu dữ liệu là được nói)
  const myTurn = live && approved && mine?.dang_phat_bieu === true;

  // Máy chủ chỉ để mic "bật" cho người đang được phép → ai không có trong tập này thì máy mình không phát tiếng họ
  const audible = useMemo(
    () => new Set((micStates ?? []).filter((s) => !s.is_muted).map((s) => s.user_id)),
    [micStates],
  );

  return {
    live,
    isModerator,
    canSpeak: live && (isModerator || myTurn),
    myTurn,
    /** Kế tiếp ngay sau người đang nói. */
    isNext: live && approved && mine?.luot === 2,
    mine,
    myMuted: !(user && audible.has(user.id)),
    audible,
    session: session ?? null,
    sharerId: session?.user_id ?? null,
  };
}

/** Phần mà lớp kết nối tiếng/hình (useWebRTCMesh) cần biết. */
export interface MediaGate {
  /** Mình đang được gửi tiếng/hình. Thành false là tự ngắt mic + chia sẻ ngay. */
  canSpeak: boolean;
  /** Những người được phát tiếng. */
  audible: ReadonlySet<number>;
  /** Người đang chia sẻ màn hình. */
  sharerId: number | null;
}
