import { useEffect, useLayoutEffect, useMemo, useRef } from "react";

import { useAgendaItems } from "@/hooks/useAgendaItems";
import { useDocumentReaders } from "@/hooks/useDocumentReaders";
import { useDocuments } from "@/hooks/useDocuments";
import { useLocalReading } from "@/hooks/useLocalReading";
import { useMeeting } from "@/hooks/useMeeting";
import { useMeetingCamera } from "@/hooks/useMeetingCamera";
import { useMeetingParticipants } from "@/hooks/useMeetingParticipants";
import { useMicStates } from "@/hooks/useMicStates";
import { useSeatingChart } from "@/hooks/useSeatingChart";
import { useSpeakingQueue } from "@/hooks/useSpeakingQueue";
import {
  HinhThucThamDu,
  TrangThaiDiemDanh,
  TrangThaiPhatBieu,
  type SeatingAssignment,
  type SeatingLayout,
} from "@/types";

import { setSceneReaders } from "./readingStore";
import { Room3DView } from "./Room3DView";
import { getRoomScene } from "./rooms";
import type { TvShare } from "./TvScreen";
import { isSpeakingNow } from "@/types/speakingRequest";

/**
 * Phòng họp 3D gắn với MỘT cuộc họp cụ thể — tự lấy đủ dữ liệu cần thiết (sơ đồ ghế, điểm danh,
 * hàng chờ phát biểu, trạng thái micro) rồi dựng cảnh.
 *
 * Gom việc lấy dữ liệu vào đây để nơi nào muốn nhúng phòng 3D cũng chỉ cần truyền `meetingId`:
 * tab "Sơ đồ chỗ ngồi", sân khấu "Trong cuộc họp", và sau này là màn hình TV. Mọi hook bên dưới đều
 * đã tự nghe realtime nên cảnh 3D cập nhật theo cuộc họp mà không cần làm gì thêm.
 */
export function MeetingRoom3D({
  meetingId,
  compact,
  showLabels,
  height,
  onSeatClick,
  onSeatRelease,
  currentUserId,
  autoDirector,
  share,
  onShareClick,
}: {
  meetingId: number;
  /** true = bỏ thanh công cụ và chú giải, chỉ còn khung cảnh (dùng khi nhúng vào sân khấu). */
  compact?: boolean;
  /** Hiện tên trên đầu (màn Trong cuộc họp có nút bật/tắt riêng). */
  showLabels?: boolean;
  height?: number | string;
  onSeatClick?: (seat: SeatingLayout["seats"][number]) => void;
  onSeatRelease?: (assignment: SeatingAssignment) => void;
  currentUserId?: number;
  /** Camera tự lia vào người đang nói (sân khấu Trong cuộc họp). */
  autoDirector?: boolean;
  /** Màn hình đang được chia sẻ → chiếu lên TV của phòng; bấm TV gọi `onShareClick`. */
  share?: TvShare | null;
  onShareClick?: () => void;
}) {
  const { data: chart } = useSeatingChart(meetingId);
  const { data: meeting } = useMeeting(meetingId);
  const { data: participants } = useMeetingParticipants(meetingId);
  const { data: queue } = useSpeakingQueue(meetingId);
  const { data: micStates } = useMicStates(meetingId);
  // Camera thật của phòng: chỉ hỏi vé khi phòng có camera và cuộc họp đang diễn ra
  const cameraWanted = meeting?.trang_thai === "DANG_DIEN_RA" && !!meeting?.room?.has_camera;
  const { data: camera } = useMeetingCamera(meetingId, cameraWanted);

  const seats = useMemo<SeatingLayout["seats"]>(() => {
    const layout = chart?.layout;
    return layout && "seats" in layout && Array.isArray(layout.seats) ? layout.seats : [];
  }, [chart]);

  // undefined khi chưa tải xong — để cảnh 3D biết chưa so được ai MỚI có mặt (xem Room3DView).
  const presentUserIds = useMemo(
    () =>
      participants
        ? new Set(
            participants
              .filter((p) => p.attendance_status === TrangThaiDiemDanh.CO_MAT)
              .map((p) => p.user_id),
          )
        : undefined,
    [participants],
  );

  // Màn TV kiểu Meet: mọi người đã điểm danh có mặt, kể cả người dự trực tuyến (gắn nhãn "Từ xa")
  const tvPeople = useMemo(
    () =>
      (participants ?? [])
        .filter((p) => p.attendance_status === TrangThaiDiemDanh.CO_MAT)
        .map((p) => ({
          userId: p.user_id,
          name: p.user?.ho_va_ten ?? `#${p.user_id}`,
          remote: p.hinh_thuc_tham_du === HinhThucThamDu.TRUC_TUYEN,
        })),
    [participants],
  );

  const micOnUserIds = useMemo(
    () => new Set((micStates ?? []).filter((m) => !m.is_muted).map((m) => m.user_id)),
    [micStates],
  );

  const handRaisedUserIds = useMemo(
    // đang chờ duyệt, hoặc đã duyệt nhưng chưa tới lượt: vẫn giơ tay chờ
    () =>
      new Set(
        (queue ?? [])
          .filter((r) => r.trang_thai === TrangThaiPhatBieu.DANG_CHO || (r.trang_thai === TrangThaiPhatBieu.DA_CHAP_NHAN && !isSpeakingNow(r)))
          .map((r) => r.user_id),
      ),
    [queue],
  );

  const speakingUserId = queue?.find(isSpeakingNow)?.user_id ?? null;

  // Sấp giấy trên bàn dày theo số tài liệu + chương trình họp (đúng số tờ trong kẹp)
  const { data: documents } = useDocuments(meetingId);
  const { data: agenda } = useAgendaItems(meetingId);
  const docCount = (documents?.length ?? 0) + (agenda?.length ? 1 : 0);

  // Mỗi phòng một mô hình riêng. Phòng chưa gán mô hình thì không dựng bừa phòng khác — nơi gọi
  // (SeatingTab/MeetingStage) tự quay về sơ đồ 2D.
  const scene = getRoomScene(meeting?.room?.mo_hinh_3d);
  // (đang chia sẻ màn hình thì không có TV nào để chiếu → hiện thẳng hình chia sẻ)
  if (!scene) return share?.stream ? <FlatShare stream={share.stream} onClick={onShareClick} /> : null;

  return (
    <>
      <ReadersSync meetingId={meetingId} currentUserId={currentUserId} />
    <Room3DView
      scene={scene}
      seats={seats}
      assignments={chart?.assignments ?? []}
      presentUserIds={presentUserIds}
      speakingUserId={speakingUserId}
      micOnUserIds={micOnUserIds}
      handRaisedUserIds={handRaisedUserIds}
      docCount={docCount}
      compact={compact}
      showLabels={showLabels}
      height={height}
      onSeatClick={onSeatClick}
      onSeatRelease={onSeatRelease}
      currentUserId={currentUserId}
      cameraStreamUrl={cameraWanted && camera?.available ? camera.stream_url : null}
      cameraCalib={meeting?.room?.camera_calib ?? null}
      tvPeople={tvPeople}
      tvTitle={meeting?.room?.ten_phong}
      autoDirector={autoDirector}
      share={share}
      onShareClick={onShareClick}
    />
    </>
  );
}

/** Phòng chưa có mô hình 3D: hình chia sẻ phủ khung. */
function FlatShare({ stream, onClick }: { stream: MediaStream; onClick?: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.srcObject = stream;
    ref.current.play().catch(() => undefined);
  }, [stream]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      onClick={onClick}
      style={{ width: "100%", height: "100%", objectFit: "contain", background: "#000", cursor: onClick ? "pointer" : undefined }}
    />
  );
}

/**
 * Ai đang cầm kẹp tài liệu → kho readingStore (nhân vật 3D đọc thẳng mỗi khung hình: lấy tập giấy trên bàn lên
 * đọc, lật theo trang, hạ xuống khi "nhìn quanh"). Vị trí xem = tài liệu (tờ chương trình họp là 0) × 10000 + trang.
 * Tách thành component riêng để mỗi lần có người lật trang chỉ component này vẽ lại, không phải cả cảnh 3D.
 * Nhân vật của CHÍNH MÌNH theo kẹp tài liệu ở máy này ngay lập tức (không đợi máy chủ báo về).
 */
function ReadersSync({ meetingId, currentUserId }: { meetingId: number; currentUserId?: number }) {
  const { data: readerList } = useDocumentReaders(meetingId);
  const mine = useLocalReading(meetingId);
  useLayoutEffect(() => {
    const map = new Map(
      (readerList ?? []).map((r) => [r.user_id, { peek: r.mode === "peek", page: (r.document_id ?? 0) * 10000 + (r.trang ?? 1) }]),
    );
    if (mine && currentUserId != null) {
      if (mine.reading) map.set(currentUserId, { peek: mine.mode === "peek", page: mine.document_id * 10000 + mine.trang });
      else map.delete(currentUserId);
    }
    setSceneReaders(map);
  }, [readerList, mine, currentUserId]);
  useLayoutEffect(() => () => setSceneReaders(new Map()), []);
  return null;
}
