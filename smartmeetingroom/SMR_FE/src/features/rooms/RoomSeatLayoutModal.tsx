import { useEffect, useRef, useState } from "react";
import { App, Modal, Typography } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { SeatingLayoutEditor } from "@/features/meetings/SeatingLayoutEditor";
import { getRoomPlan } from "@/features/room3d/plans";
import { roomService } from "@/services/roomService";
import { createFixture, createSeat, getFixtures, getTableGeometry, type TableGeometry } from "@/utils/seatLayout";
import {
  TABLE_SHAPE,
  type FixtureType,
  type Room,
  type SeatingFixture,
  type SeatingLayout,
  type TableShape,
} from "@/types";

const { Text } = Typography;

type Seat = SeatingLayout["seats"][number];

interface RoomSeatLayoutModalProps {
  open: boolean;
  room: Room | null;
  onClose: () => void;
}

/** Thiết kế sơ đồ chỗ ngồi MẶC ĐỊNH của 1 phòng — cuộc họp gắn phòng này sẽ tự nạp sẵn sơ đồ khi
 * lần đầu mở tab "Sơ đồ chỗ ngồi" (xem SeatingTab.tsx + BE services/seatingChart.py), Thư ký chỉ
 * cần gán người vào ghế có sẵn thay vì thiết kế lại từ đầu mỗi cuộc họp. Chọn hình dạng bàn, kéo để
 * di chuyển/đổi cỡ bàn, rồi kéo-thả từng ghế tự do quanh bàn — không còn gán cứng vào 1 cạnh cố
 * định hay 1 kích thước bàn cố định như trước. */
export function RoomSeatLayoutModal({ open, room, onClose }: RoomSeatLayoutModalProps) {
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();
  const [seats, setSeats] = useState<Seat[]>([]);
  const [tableShape, setTableShape] = useState<TableShape>(TABLE_SHAPE.RECTANGLE);
  const [table, setTable] = useState<TableGeometry>(getTableGeometry(null));
  const [fixtures, setFixtures] = useState<SeatingFixture[]>([]);

  useEffect(() => {
    if (open) {
      setSeats(room?.seat_layout?.seats ?? []);
      setTableShape(room?.seat_layout?.tableShape ?? TABLE_SHAPE.RECTANGLE);
      setTable(getTableGeometry(room?.seat_layout));
      setFixtures(getFixtures(room?.seat_layout));
    }
  }, [open, room]);

  const saveMutation = useMutation({
    mutationFn: (layout: SeatingLayout) => {
      if (!room) throw new Error("Chưa chọn phòng.");
      return roomService.updateSeatLayout(room.id, layout);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["rooms"] });
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Lưu sơ đồ thất bại.");
    },
  });

  const persist = (
    nextSeats: Seat[],
    nextShape: TableShape,
    nextTable: TableGeometry,
    nextFixtures: SeatingFixture[] = fixtures,
  ) => {
    saveMutation.mutate({
      tableShape: nextShape,
      tableX: nextTable.x,
      tableY: nextTable.y,
      tableWidth: nextTable.width,
      tableHeight: nextTable.height,
      seats: nextSeats,
      fixtures: nextFixtures,
    });
  };

  const handleAddFixture = (type: FixtureType) => {
    const next = [...fixtures, createFixture(type)];
    setFixtures(next);
    persist(seats, tableShape, table, next);
  };

  const handleFixtureMove = (fixtureId: string, x: number, y: number) => {
    setFixtures((prev) => prev.map((f) => (f.id === fixtureId ? { ...f, x, y } : f)));
  };

  const handleRemoveFixture = (fixtureId: string) => {
    const next = fixtures.filter((f) => f.id !== fixtureId);
    setFixtures(next);
    persist(seats, tableShape, table, next);
  };

  // Phòng có mặt bằng 3D: thêm / thả / xoá ghế xong thì đưa ghế về đúng chỗ phòng 3D đặt.
  const plan = getRoomPlan(room?.mo_hinh_3d);
  const snapToPlan = (list: Seat[]) => (plan?.snapSeats ? plan.snapSeats(list) : list);
  const commitSeats = (next: Seat[]) => {
    setSeats(next);
    persist(next, tableShape, table);
  };

  const handleAddSeat = () => {
    const next = plan?.addSeat
      ? plan.addSeat(seats, crypto.randomUUID())
      : [...seats, createSeat(`Ghế ${seats.length + 1}`, seats.length)];
    if (next.length === seats.length) messageApi.warning(`Phòng đã đủ ${plan?.capacity} chỗ, không thêm được nữa.`);
    else commitSeats(next);
  };

  const handleRemoveSeat = (seatId: string) => {
    commitSeats(snapToPlan(snapToPlan(seats).filter((s) => s.id !== seatId)));
  };

  const handleRenameSeat = (seatId: string, label: string) => {
    setSeats((prev) => prev.map((s) => (s.id === seatId ? { ...s, label } : s)));
  };

  // Ghế đang kéo + sơ đồ ngay trước lúc kéo (để biết ghế xanh được kéo lên bàn hay trả về tường).
  const dragging = useRef<{ id: string; before: Seat[] } | null>(null);
  const handleSeatMove = (seatId: string, x: number, y: number) => {
    if (dragging.current?.id !== seatId) dragging.current = { id: seatId, before: seats };
    setSeats((prev) => prev.map((s) => (s.id === seatId ? { ...s, x, y } : s)));
  };
  const handleDragEnd = () => {
    const d = dragging.current;
    dragging.current = null;
    commitSeats(d && plan?.dropSeat ? plan.dropSeat(seats, d.id, d.before) : snapToPlan(seats));
  };

  const handleShapeChange = (shape: TableShape) => {
    setTableShape(shape);
    persist(seats, shape, table);
  };

  return (
    <Modal
      title={room ? `Sơ đồ chỗ ngồi mặc định: ${room.ten_phong}` : "Sơ đồ chỗ ngồi"}
      open={open}
      onCancel={onClose}
      footer={null}
      width={1240}
      centered
      // Modal cao đúng bằng viewport (trừ lề), phần thân là flex column: trình thiết kế lấp đầy phần
      // còn lại và sơ đồ co theo chiều cao → không bao giờ phải cuộn trang để xem hết modal.
      style={{ maxWidth: "96vw", paddingBottom: 0 }}
      styles={{
        container: {
          display: "flex",
          flexDirection: "column",
          height: "calc(100dvh - 32px)",
          maxHeight: "calc(100dvh - 32px)",
        },
        body: { flex: "1 1 auto", minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden" },
      }}
      destroyOnHidden
    >
      <Text type="secondary" style={{ display: "block", marginBottom: 10, fontSize: 12.5, flex: "0 0 auto" }}>
        Sơ đồ mặc định của phòng — cuộc họp gắn phòng này sẽ tự nạp sẵn, Thư ký chỉ cần gán người vào
        ghế.
      </Text>

      <SeatingLayoutEditor
        fitHeight
        tableShape={tableShape}
        table={table}
        seats={seats}
        fixtures={fixtures}
        saving={saveMutation.isPending}
        onShapeChange={handleShapeChange}
        onAddSeat={handleAddSeat}
        onAddFixture={handleAddFixture}
        onSeatMove={handleSeatMove}
        onTableChange={setTable}
        onDragEnd={handleDragEnd}
        onSeatDelete={handleRemoveSeat}
        onFixtureMove={handleFixtureMove}
        onFixtureDelete={handleRemoveFixture}
        onRenameSeat={handleRenameSeat}
        onRenameCommit={() => persist(seats, tableShape, table)}
        plan={plan}
        onAutoArrange={plan?.autoArrange ? () => commitSeats(plan.autoArrange!(seats)) : undefined}
      />
    </Modal>
  );
}
