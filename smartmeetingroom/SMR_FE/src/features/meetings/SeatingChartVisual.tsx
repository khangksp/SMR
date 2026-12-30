import { useRef, useState } from "react";
import { CloseOutlined } from "@ant-design/icons";
import { Grid, Typography } from "antd";

import type { RoomPlan } from "@/features/room3d/plans";
import { DEFAULT_TABLE, FIXTURE_LABEL, type TableGeometry } from "@/utils/seatLayout";
import {
  FIXTURE_TYPE,
  TABLE_SHAPE,
  type SeatingAssignment,
  type SeatingFixture,
  type SeatingLayout,
  type TableShape,
} from "@/types";

const { Text } = Typography;

type Seat = SeatingLayout["seats"][number];
type ResizeCorner = "nw" | "ne" | "sw" | "se";
type DragTarget =
  | { kind: "seat"; seatId: string }
  | { kind: "move" }
  | { kind: "resize"; corner: ResizeCorner }
  | { kind: "fixture"; fixtureId: string };

interface SeatingChartVisualProps {
  tableShape?: TableShape;
  table?: TableGeometry;
  seats: Seat[];
  /** Màn hình / cửa — vẽ để định hướng; kéo được ở chế độ thiết kế (editable). */
  fixtures?: SeatingFixture[];
  assignments: SeatingAssignment[];
  canManage: boolean;
  /** User đang đăng nhập — để tô riêng ghế CỦA MÌNH và cho phép tự đăng ký/bỏ ghế (kiểu chọn ghế
   * đặt vé xem phim) khi không phải Thư ký. */
  currentUserId?: number;
  /** Cho người tham dự thường bấm ghế trống để tự đăng ký, bấm ghế của mình để bỏ. Ghế người khác
   * đã đặt bị khoá. */
  canSelfRegister?: boolean;
  /** Bấm vào ghế còn trống (KHÔNG bật editable) — Thư ký: mở form gán người; người thường (khi
   * canSelfRegister): tự đăng ký ghế đó. */
  onSeatClick?: (seat: Seat) => void;
  /** Bấm vào ghế đã có người (KHÔNG bật editable) — Thư ký: bỏ gán bất kỳ ai; người thường: chỉ
   * ghế của chính mình. */
  onUnassign?: (assignment: SeatingAssignment) => void;
  /** Bật chế độ THIẾT KẾ: kéo-thả định vị ghế + kéo/đổi cỡ cái bàn + hiện nút xoá trên từng ghế,
   * thay cho click-để-gán người (2 chế độ tương tác khác nhau, không dùng chung 1 lúc). */
  editable?: boolean;
  /** Gọi liên tục trong lúc kéo ghế (chỉ cập nhật vị trí tại chỗ, KHÔNG lưu — xem onDragEnd). */
  onSeatMove?: (seatId: string, x: number, y: number) => void;
  /** Gọi liên tục trong lúc kéo/đổi cỡ bàn (chỉ cập nhật tại chỗ, KHÔNG lưu — xem onDragEnd). */
  onTableChange?: (table: TableGeometry) => void;
  /** Gọi 1 lần khi thả chuột (dù đang kéo ghế hay kéo bàn) — nơi phù hợp để lưu lên server (tránh
   * gọi API dồn dập theo từng pixel kéo). */
  onDragEnd?: () => void;
  onSeatDelete?: (seatId: string) => void;
  /** Kéo màn hình/cửa (editable) — cập nhật tại chỗ, lưu ở onDragEnd. */
  onFixtureMove?: (fixtureId: string, x: number, y: number) => void;
  onFixtureDelete?: (fixtureId: string) => void;
  /** Bước lưới (%) ở chế độ thiết kế: vẽ lưới mờ trên khung và BÁM mọi thao tác kéo (ghế, bàn,
   * màn hình, cửa) vào mắt lưới gần nhất để xếp thẳng hàng. 0/undefined = tắt. */
  gridStep?: number;
  /** Khung lấp đầy chiều cao của cha (dùng trong modal cao cố định theo viewport) thay vì tự tính
   * cao theo tỉ lệ 16:11 — tránh sinh scrollbar trong modal. */
  fitHeight?: boolean;
  /** Mặt bằng thật của phòng (phòng đã có mô hình 3D): vẽ phòng/bàn/TV/cửa từ số đo 3D làm nền, giữ
   *  đúng tỉ lệ phòng; bỏ cái bàn + vật cố định kéo-thả chung chung. */
  plan?: RoomPlan | null;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const MIN_TABLE_SIZE = 12;

const TABLE_CLIP_PATH: Record<TableShape, string | undefined> = {
  [TABLE_SHAPE.RECTANGLE]: undefined,
  [TABLE_SHAPE.CIRCLE]: undefined,
  // Chữ U: hình chữ nhật khoét 1 rãnh chữ nhật ở giữa cạnh trên — nhìn từ trên xuống giống bàn họp
  // xếp hình chữ U, ghế đặt quanh mép ngoài lẫn mép trong rãnh đều được.
  [TABLE_SHAPE.U_SHAPE]: "polygon(0% 0%, 32% 0%, 32% 55%, 68% 55%, 68% 0%, 100% 0%, 100% 100%, 0% 100%)",
};

const RESIZE_CORNERS: { corner: ResizeCorner; top: number | string; left: number | string; cursor: string }[] = [
  { corner: "nw", top: -6, left: -6, cursor: "nwse-resize" },
  { corner: "ne", top: -6, left: "calc(100% - 6px)", cursor: "nesw-resize" },
  { corner: "sw", top: "calc(100% - 6px)", left: -6, cursor: "nesw-resize" },
  { corner: "se", top: "calc(100% - 6px)", left: "calc(100% - 6px)", cursor: "nwse-resize" },
];

function resizeFromCorner(corner: ResizeCorner, start: TableGeometry, pointer: { x: number; y: number }): TableGeometry {
  const right = start.x + start.width;
  const bottom = start.y + start.height;
  switch (corner) {
    case "se":
      return {
        x: start.x,
        y: start.y,
        width: Math.max(MIN_TABLE_SIZE, pointer.x - start.x),
        height: Math.max(MIN_TABLE_SIZE, pointer.y - start.y),
      };
    case "sw": {
      const width = Math.max(MIN_TABLE_SIZE, right - pointer.x);
      return { x: right - width, y: start.y, width, height: Math.max(MIN_TABLE_SIZE, pointer.y - start.y) };
    }
    case "ne": {
      const height = Math.max(MIN_TABLE_SIZE, bottom - pointer.y);
      return { x: start.x, y: bottom - height, width: Math.max(MIN_TABLE_SIZE, pointer.x - start.x), height };
    }
    case "nw": {
      const width = Math.max(MIN_TABLE_SIZE, right - pointer.x);
      const height = Math.max(MIN_TABLE_SIZE, bottom - pointer.y);
      return { x: right - width, y: bottom - height, width, height };
    }
  }
}

/** Sơ đồ chỗ ngồi trực quan — bàn họp ở giữa theo hình dạng chọn sẵn (chữ nhật/tròn/chữ U), tự
 * kéo-thả đổi vị trí/kích thước bàn và kéo ghế tự do quanh bàn (editable=true).
 * Không phải yêu cầu bắt buộc của spec SMR (spec chỉ nói "hiển thị sơ đồ", không quy
 * định hình dạng cụ thể). */
export function SeatingChartVisual({
  tableShape = TABLE_SHAPE.RECTANGLE,
  table = DEFAULT_TABLE,
  seats,
  fixtures = [],
  assignments,
  canManage,
  currentUserId,
  canSelfRegister,
  onSeatClick,
  onUnassign,
  editable,
  onSeatMove,
  onTableChange,
  onDragEnd,
  onSeatDelete,
  onFixtureMove,
  onFixtureDelete,
  gridStep,
  fitHeight,
  plan,
}: SeatingChartVisualProps) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const snapOn = !!editable && !!gridStep && gridStep > 0;
  // Bám lưới: làm tròn về bội số của gridStep (giữ nguyên nếu tắt)
  const snap = (v: number) => (snapOn ? Math.round(v / gridStep!) * gridStep! : v);
  const [dragTarget, setDragTarget] = useState<DragTarget | null>(null);
  const dragStartRef = useRef<{ pointer: { x: number; y: number }; table: TableGeometry } | null>(null);
  // Kéo fixture: nhớ offset từ điểm bấm tới góc trên-trái để không bị "nhảy" lúc bắt đầu kéo.
  const fixtureGrabRef = useRef<{ dx: number; dy: number; width: number; height: number } | null>(null);

  // Khung hẹp (điện thoại, máy tính bảng) giữ dọc: xoay ngang thì ghế đè lên nhau.
  const landscape = !!Grid.useBreakpoint().xl && !!plan?.canLandscape;
  // Khung vẽ nới thêm về phía màn hình (y âm); toạ độ ghế lưu trong dữ liệu không đổi.
  const headroom = plan?.headroom ?? 0;
  const grow = 1 + headroom;
  const planAspect = plan ? plan.aspect / grow : 1;
  const aspect = landscape ? 1 / planAspect : planAspect;
  const toFrameY = (y: number) => (y + headroom * 100) / grow;

  const assignmentByLabel = new Map(assignments.map((a) => [a.vi_tri, a]));
  // Chế độ xem của phòng có mặt bằng: ghế xếp lại thẳng hàng cho dễ nhìn (chỉ hiển thị). Chế độ
  // thiết kế vẫn kéo-thả đúng vị trí thật (vị trí đó dựng cả phòng 3D).
  const schematic = !!plan?.arrange && !editable;
  // Phòng có luật áp ghế vào mép bàn (A1): vẽ ghế đúng chỗ phòng 3D đặt — kể cả sơ đồ cũ lưu trước
  // khi có luật này. Riêng lúc đang kéo thì để ghế đi theo chuột, thả ra mới áp vào bàn.
  const shownSeats = schematic
    ? plan!.arrange!(seats)
    : plan?.snapSeats && !dragTarget
      ? plan.snapSeats(seats)
      : seats;
  // Xoay ngang thì ghế kề nhau theo chiều NGANG, hàng ghế sát tường khít hơn hàng ở bàn.
  const extraSpots = landscape ? plan?.extraSpots?.(shownSeats) : undefined;

  const pointerToPercent = (e: React.PointerEvent) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const u = clamp(((e.clientX - rect.left) / rect.width) * 100, 0, 100);
    const v = clamp(((e.clientY - rect.top) / rect.height) * 100, 0, 100);
    const fromFrameY = (f: number) => f * grow - headroom * 100;
    return landscape ? { x: v, y: fromFrameY(100 - u) } : { x: u, y: fromFrameY(v) };
  };

  const handleSeatPointerDown = (seatId: string) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (!editable) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragTarget({ kind: "seat", seatId });
  };

  const handleTablePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!editable) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { pointer: pointerToPercent(e), table };
    setDragTarget({ kind: "move" });
  };

  const handleFixturePointerDown = (f: SeatingFixture) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (!editable) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = pointerToPercent(e);
    fixtureGrabRef.current = { dx: p.x - f.x, dy: p.y - f.y, width: f.width, height: f.height };
    setDragTarget({ kind: "fixture", fixtureId: f.id });
  };

  const handleResizePointerDown = (corner: ResizeCorner) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (!editable) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { pointer: pointerToPercent(e), table };
    setDragTarget({ kind: "resize", corner });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragTarget) return;
    const pointer = pointerToPercent(e);

    if (dragTarget.kind === "seat") {
      onSeatMove?.(dragTarget.seatId, clamp(snap(pointer.x), 2, 98), clamp(snap(pointer.y), 2, 98));
      return;
    }
    if (dragTarget.kind === "fixture") {
      const grab = fixtureGrabRef.current;
      if (!grab) return;
      onFixtureMove?.(
        dragTarget.fixtureId,
        clamp(snap(pointer.x - grab.dx), 0, 100 - grab.width),
        clamp(snap(pointer.y - grab.dy), 0, 100 - grab.height),
      );
      return;
    }
    if (!dragStartRef.current) return;
    if (dragTarget.kind === "move") {
      const { pointer: startPointer, table: startTable } = dragStartRef.current;
      const dx = pointer.x - startPointer.x;
      const dy = pointer.y - startPointer.y;
      onTableChange?.({
        x: clamp(snap(startTable.x + dx), 0, 100 - startTable.width),
        y: clamp(snap(startTable.y + dy), 0, 100 - startTable.height),
        width: startTable.width,
        height: startTable.height,
      });
      return;
    }
    // đổi cỡ: bám góc đang kéo vào lưới, rồi tính lại hình chữ nhật
    const snappedPointer = { x: snap(pointer.x), y: snap(pointer.y) };
    onTableChange?.(resizeFromCorner(dragTarget.corner, dragStartRef.current.table, snappedPointer));
  };

  const handlePointerUp = () => {
    if (dragTarget) {
      setDragTarget(null);
      dragStartRef.current = null;
      fixtureGrabRef.current = null;
      onDragEnd?.();
    }
  };

  const renderFixture = (f: SeatingFixture) => {
    const isScreen = f.type === FIXTURE_TYPE.SCREEN;
    return (
      <div
        key={f.id}
        onPointerDown={handleFixturePointerDown(f)}
        title={editable ? "Kéo để đổi vị trí" : undefined}
        style={{
          position: "absolute",
          left: `${f.x}%`,
          top: `${f.y}%`,
          width: `${f.width}%`,
          height: `${f.height}%`,
          minHeight: 18,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 11,
          fontWeight: 600,
          letterSpacing: 1,
          textTransform: "uppercase",
          borderRadius: isScreen ? 4 : 6,
          background: isScreen ? "#1f1f1f" : "#fff7e6",
          color: isScreen ? "#fff" : "#ad6800",
          border: isScreen ? "2px solid #434343" : "2px solid #ffc069",
          boxShadow: isScreen ? "0 2px 6px rgba(0,0,0,0.25)" : undefined,
          cursor: editable ? "grab" : "default",
          touchAction: "none",
          userSelect: "none",
          zIndex: 1,
        }}
      >
        {f.label || FIXTURE_LABEL[f.type]}
        {editable && onFixtureDelete && (
          <button
            type="button"
            aria-label={`Xoá ${FIXTURE_LABEL[f.type]}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onFixtureDelete(f.id);
            }}
            style={{
              position: "absolute",
              top: -8,
              right: -8,
              width: 18,
              height: 18,
              borderRadius: "50%",
              border: "1px solid #d9d9d9",
              background: "#fff",
              color: "#000",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              padding: 0,
              lineHeight: 0,
            }}
          >
            <CloseOutlined style={{ fontSize: 9 }} />
          </button>
        )}
      </div>
    );
  };

  const renderSeat = (seat: Seat, index: number) => {
    const assignment = assignmentByLabel.get(seat.label);
    const isMine = !!assignment && assignment.user_id === currentUserId;
    const clickable =
      !editable &&
      (canManage
        ? assignment
          ? !!onUnassign
          : !!onSeatClick
        : !!canSelfRegister && (assignment ? isMine && !!onUnassign : !!onSeatClick));
    const lockedByOther = !editable && !canManage && !!assignment && !isMine;
    // Màu ghế: của mình = xanh lá; có người khác = xanh dương (Thư ký) / xám khoá (người thường);
    // trống = trắng.
    const background = isMine ? "#f6ffed" : assignment ? (lockedByOther ? "#f5f5f5" : "#e6f4ff") : "#fff";
    const borderColor = isMine ? "#95de64" : assignment ? (lockedByOther ? "#d9d9d9" : "#91caff") : "#d9d9d9";
    const nameColor = isMine ? "#389e0d" : assignment ? (lockedByOther ? "#8c8c8c" : "#1677ff") : "#999";
    const fullName = assignment ? (assignment.user?.ho_va_ten ?? `User #${assignment.user_id}`) : "";
    // Xoay ngang ô hẹp: hiện tên đệm + tên gọi, họ tên đầy đủ nằm ở chú thích khi rê chuột
    const shownName = landscape ? fullName.trim().split(/\s+/).slice(-2).join(" ") : fullName;
    return (
      <div
        key={seat.id}
        onPointerDown={handleSeatPointerDown(seat.id)}
        role={clickable ? "button" : undefined}
        tabIndex={clickable ? 0 : undefined}
        onClick={
          clickable
            ? () => (assignment ? onUnassign?.(assignment) : onSeatClick?.(seat))
            : undefined
        }
        title={
          editable
            ? "Kéo để đổi vị trí"
            : clickable
              ? assignment
                ? isMine && !canManage
                  ? "Bấm để bỏ ghế của bạn"
                  : assignment.tu_dong
                    ? "Hệ thống tự xếp. Bấm để bỏ gán"
                    : "Bấm để bỏ gán"
                : canManage
                  ? "Bấm để gán người vào ghế này"
                  : "Bấm để đăng ký ghế này"
              : lockedByOther
                ? "Ghế đã có người đặt"
                : undefined
        }
        style={{
          position: "absolute",
          left: `${landscape ? 100 - toFrameY(seat.y) : seat.x}%`,
          top: `${landscape ? seat.x : toFrameY(seat.y)}%`,
          transform: "translate(-50%, -50%)",
          // Ô ghế nhỏ gọn (trước đây 76–110px, padding 6/8 → 19 ghế của phòng A1 trên khung 420px
          // dính/đè lên nhau). Chiều cao khung giờ theo tỉ lệ khung hình (xem canvas bên dưới) nên
          // ghế xếp dọc 2 bên bàn có đủ chỗ.
          // Chế độ thiết kế: ô ghế cố định 56×34, chỉ nhãn — mọi ghế cùng cỡ nên xếp theo lưới nhìn
          // ngay ngắn; chế độ xem mới hiện thêm tên người ngồi.
          minWidth: landscape ? `${4.8 / grow}%` : editable ? 56 : 60,
          // Có ghế chen vào dãy thì các ghế sát nhau hơn: ô phải hẹp lại kẻo tên dài đè sang ô bên
          maxWidth: landscape ? `${(extraSpots?.[index] ? 5.4 : seats.some((s) => s.pulled) ? 5.8 : 7.2) / grow}%` : 92,
          height: editable ? 34 : undefined,
          padding: landscape ? (editable ? "0 2px" : "3px 2px") : editable ? "0 6px" : "3px 6px",
          display: editable ? "flex" : undefined,
          alignItems: editable ? "center" : undefined,
          justifyContent: editable ? "center" : undefined,
          borderRadius: 6,
          textAlign: "center",
          lineHeight: 1.25,
          cursor: editable ? "grab" : clickable ? "pointer" : lockedByOther ? "not-allowed" : "default",
          background,
          border: `${isMine ? 2 : 1}px solid ${borderColor}`,
          boxShadow: "0 1px 3px rgba(0,0,0,0.08)",
          opacity: lockedByOther ? 0.75 : 1,
          touchAction: "none",
          userSelect: "none",
          zIndex: isMine ? 3 : 2,
        }}
      >
        {editable && onSeatDelete && (
          <button
            type="button"
            aria-label={`Xoá ghế ${seat.label}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onSeatDelete(seat.id);
            }}
            style={{
              position: "absolute",
              top: -8,
              right: -8,
              width: 18,
              height: 18,
              borderRadius: "50%",
              border: "1px solid #d9d9d9",
              background: "#fff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              padding: 0,
              lineHeight: 0,
            }}
          >
            <CloseOutlined style={{ fontSize: 9 }} />
          </button>
        )}
        <div style={{ fontWeight: 600, fontSize: extraSpots?.[index] ? 11 : 12, whiteSpace: "nowrap" }}>{seat.label}</div>
        {!editable && (
          <div
            title={fullName || undefined}
            style={{
              fontSize: 11,
              color: nameColor,
              overflow: "hidden",
              textOverflow: "ellipsis",
              // Xoay ngang: ô hẹp nhưng còn chỗ phía dưới nên tên được xuống hàng thứ hai
              ...(landscape
                ? { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 2 }
                : { whiteSpace: "nowrap" }),
            }}
          >
            {isMine ? "Bạn" : assignment ? shownName : "Trống"}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      ref={canvasRef}
      // Chỉ nghe ở khung ngoài: ghế/bàn nằm trong khung nên sự kiện tự nổi lên đây. Gắn thêm ở từng ghế thì
      // mỗi lần thả chuột chạy hai lần, lần sau lưu đè lần đầu.
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      style={{
        position: "relative",
        width: "100%",
        // Cao theo tỉ lệ khung hình thay vì cố định 420px: khung càng rộng thì càng cao, ghế xếp
        // dọc 2 bên bàn (toạ độ %) có khoảng cách tương xứng, không đè nhau trên màn desktop.
        ...(plan
          ? landscape
            ? {
                aspectRatio: `${aspect}`,
                // Trong modal: 230px là phần tiêu đề, thanh nút và ghi chú quanh sơ đồ
                maxWidth: fitHeight ? `calc((100dvh - 230px) * ${aspect})` : 780 * grow,
                flex: "0 0 auto",
                margin: "0 auto",
              }
            : fitHeight
            ? { height: "100%", minHeight: 0, aspectRatio: `${planAspect}`, maxWidth: "100%", margin: "0 auto" }
            : { aspectRatio: `${planAspect}`, maxWidth: `${Math.round(720 * plan.aspect)}px`, margin: "0 auto" }
          : fitHeight
            ? { height: "100%", minHeight: 0 }
            : { aspectRatio: "16 / 11", minHeight: 460, maxHeight: 720 }),
        // Mặt bằng: khung trong suốt, chỉ còn đúng hình phòng (bỏ vùng ngoài phòng)
        background: plan ? "transparent" : "#fafafa",
        border: plan ? "none" : "1px dashed #e0e0e0",
        borderRadius: 12,
        overflow: "hidden",
        // Lưới thiết kế: đường mảnh mỗi gridStep%, đường đậm hơn mỗi 4 ô — mọi thao tác kéo bám vào
        // mắt lưới nên nhìn lưới là canh được ghế/bàn thẳng hàng.
        ...(snapOn && !plan && {
          backgroundImage: [
            "linear-gradient(to right, rgba(173,23,28,0.16) 1px, transparent 1px)",
            "linear-gradient(to bottom, rgba(173,23,28,0.16) 1px, transparent 1px)",
            "linear-gradient(to right, rgba(0,0,0,0.05) 1px, transparent 1px)",
            "linear-gradient(to bottom, rgba(0,0,0,0.05) 1px, transparent 1px)",
          ].join(","),
          backgroundSize: [
            `${gridStep! * 4}% ${gridStep! * 4}%`,
            `${gridStep! * 4}% ${gridStep! * 4}%`,
            `${gridStep}% ${gridStep}%`,
            `${gridStep}% ${gridStep}%`,
          ].join(","),
        }),
      }}
    >
      {plan && <plan.Backdrop seats={shownSeats} schematic={schematic} gridStep={snapOn ? gridStep : undefined} landscape={landscape} />}
      {!plan && (
      <div
        onPointerDown={handleTablePointerDown}
        title={editable ? "Kéo để di chuyển bàn — kéo góc để đổi cỡ" : undefined}
        style={{
          position: "absolute",
          left: `${table.x}%`,
          top: `${table.y}%`,
          width: `${table.width}%`,
          height: `${table.height}%`,
          background: "#f0f0f0",
          border: "3px solid #bfbfbf",
          borderRadius: tableShape === TABLE_SHAPE.CIRCLE ? "50%" : 16,
          clipPath: TABLE_CLIP_PATH[tableShape],
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: editable ? "grab" : "default",
          touchAction: "none",
          zIndex: 1,
        }}
      >
        <Text type="secondary" strong>
          BÀN HỌP
        </Text>

        {editable &&
          RESIZE_CORNERS.map(({ corner, top, left, cursor }) => (
            <div
              key={corner}
              onPointerDown={handleResizePointerDown(corner)}
              style={{
                position: "absolute",
                top,
                left,
                width: 12,
                height: 12,
                borderRadius: "50%",
                background: "#fff",
                border: "2px solid #1677ff",
                cursor,
                touchAction: "none",
              }}
            />
          ))}
      </div>
      )}

      {!plan && fixtures.map(renderFixture)}
      {shownSeats.map(renderSeat)}
    </div>
  );
}
