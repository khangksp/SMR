import { Suspense, useRef, useState } from "react";
import { CheckOutlined, DeleteOutlined, EditOutlined, PlusOutlined } from "@ant-design/icons";
import { Alert, App, Button, Card, Empty, List, Segmented, Skeleton, Space, Spin, Typography } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { MeetingRoom3D, Room3DBoundary } from "@/features/room3d/lazyRoom3D";
import { ApiClientError } from "@/api/client";
import { getRoomPlan } from "@/features/room3d/plans";
import { getRoomScene } from "@/features/room3d/rooms";
import { useAuth } from "@/hooks/useAuth";
import { useMeeting } from "@/hooks/useMeeting";
import { useMeetingParticipants } from "@/hooks/useMeetingParticipants";
import { useMyMeetingRoles } from "@/hooks/useMyMeetingRoles";
import { useSeatingChart } from "@/hooks/useSeatingChart";
import { seatingChartService } from "@/services/seatingChartService";
import { createFixture, createSeat, getFixtures, getTableGeometry, type TableGeometry } from "@/utils/seatLayout";
import {
  TrangThaiCuocHop,
  TrangThaiDiemDanh,
  TABLE_SHAPE,
  VaiTro,
  type FixtureType,
  type SeatingAssignment,
  type SeatingFixture,
  type SeatingLayout,
  type TableShape,
} from "@/types";


import { AssignSeatModal } from "./AssignSeatModal";
import { SeatingChartVisual } from "./SeatingChartVisual";
import { SeatingLayoutEditor } from "./SeatingLayoutEditor";

const { Text } = Typography;

interface SeatingTabProps {
  meetingId: number;
}

type Seat = SeatingLayout["seats"][number];

function SeatLegend({ color, border, label }: { color: string; border: string; label: string }) {
  return (
    <Space size={6} align="center">
      <span
        style={{
          display: "inline-block",
          width: 14,
          height: 14,
          borderRadius: 3,
          background: color,
          border: `1px solid ${border}`,
          verticalAlign: "middle",
        }}
      />
      <Text type="secondary" style={{ fontSize: 12 }}>
        {label}
      </Text>
    </Space>
  );
}

function getLayoutParts(layout: SeatingLayout | Record<string, never> | null | undefined) {
  const seats = layout && "seats" in layout && Array.isArray(layout.seats) ? layout.seats : [];
  const tableShape: TableShape =
    (layout && "tableShape" in layout && layout.tableShape) || TABLE_SHAPE.RECTANGLE;
  return { seats, tableShape, table: getTableGeometry(layout), fixtures: getFixtures(layout) };
}

/** Sơ đồ chỗ ngồi của cuộc họp — mặc định gán sẵn từ phòng đã chọn (Meeting.room_id): BE tự copy
 * Room.seat_layout vào SeatingChart.layout khi lần đầu mở tab này (xem
 * services/seatingChart.py::get_or_create_chart). Thiết kế MẪU/mặc định của phòng vẫn chỉ làm ở
 * Quản lý phòng (RoomSeatLayoutModal.tsx) — ở đây chỉ CHỈNH lại cho đúng cuộc họp cụ thể này khi
 * cần (đổi hình dạng/cỡ bàn, thêm/bớt/kéo lại vài ghế), không đụng tới sơ đồ mặc định của phòng (2
 * bản JSON độc lập ngay từ lúc copy, xem test_meeting_seating_chart_edit_does_not_change_room_layout). */
export function SeatingTab({ meetingId }: SeatingTabProps) {
  const { data: chart, isLoading } = useSeatingChart(meetingId);
  const { data: meeting } = useMeeting(meetingId);
  const { user } = useAuth();
  const { hasRole } = useMyMeetingRoles(meetingId);
  // Họp xong (hoặc đã huỷ) thì sơ đồ khoá lại, chỉ để xem: giữ đúng chỗ ngồi của buổi họp đó. Sơ đồ mặc
  // định của phòng chưa bao giờ bị đụng tới, nên cuộc họp sau vẫn bắt đầu từ sơ đồ gốc.
  const isClosed =
    meeting?.trang_thai === TrangThaiCuocHop.DA_KET_THUC || meeting?.trang_thai === TrangThaiCuocHop.DA_HUY;
  const canManage = hasRole(VaiTro.THU_KY) && !isClosed;
  // Kéo ghế (kể cả kéo ghế xanh lên sát bàn) cho riêng cuộc họp này: Thư ký và Chủ trì.
  const canEditLayout = (hasRole(VaiTro.THU_KY) || hasRole(VaiTro.CHU_TRI)) && !isClosed;

  const { message: messageApi, modal } = App.useApp();
  const queryClient = useQueryClient();
  const [assignOpen, setAssignOpen] = useState(false);
  const [initialSeatLabel, setInitialSeatLabel] = useState<string | undefined>();
  const [isEditingLayout, setIsEditingLayout] = useState(false);
  const [viewMode, setViewMode] = useState<"2d" | "3d">("2d");
  const editing = isEditingLayout && canEditLayout;

  const { seats, tableShape, table, fixtures } = getLayoutParts(chart?.layout);
  const assignments = chart?.assignments ?? [];
  // Phòng của cuộc họp đã có mô hình 3D chưa (Room.mo_hinh_3d) — chưa thì ẩn hẳn nút "Phòng 3D".
  const has3d = !!getRoomScene(meeting?.room?.mo_hinh_3d);
  const plan = getRoomPlan(meeting?.room?.mo_hinh_3d);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["seating-chart", meetingId] });


  const myAssignment = assignments.find((a) => a.user_id === user?.id);

  // Thư ký cần biết ai chưa có ghế: mọi người chưa báo vắng.
  const { data: participants } = useMeetingParticipants(meetingId);
  const seatedIds = new Set(assignments.map((a) => a.user_id));
  const unseated = (participants ?? []).filter(
    (p) =>
      !seatedIds.has(p.user_id) &&
      p.attendance_status !== TrangThaiDiemDanh.VANG_MAT,
  );
  const presentUnseated = unseated.filter((p) => p.attendance_status === TrangThaiDiemDanh.CO_MAT);
  const unseatedNames = (list: typeof unseated) =>
    list.map((p) => p.user?.ho_va_ten ?? `User #${p.user_id}`).join(", ");


  // Người tham dự thường tự đăng ký ghế cho mình (BE: assign không kèm user_id = chính mình).
  const selfRegisterMutation = useMutation({
    mutationFn: (viTri: string) => seatingChartService.assign(meetingId, null, viTri),
    onSuccess: (a) => {
      messageApi.success(`Bạn đã đăng ký ghế ${a.vi_tri}.`);
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Đăng ký ghế thất bại.");
      invalidate(); // ghế có thể vừa bị người khác đặt — tải lại để khoá đúng
    },
  });

  const removeMutation = useMutation({
    mutationFn: (assignmentId: number) =>
      seatingChartService.removeAssignment(meetingId, assignmentId),
    onSuccess: () => {
      messageApi.success("Đã xoá vị trí.");
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Xoá thất bại.");
    },
  });

  // Trong lúc kéo/gõ tên, hiển thị NGAY theo state cục bộ (draft) thay vì đợi round-trip lên server
  // — mượt hơn nhiều so với gọi API theo từng pixel kéo. Chỉ dọn draft SAU KHI query đã refetch xong
  // dữ liệu mới khớp với những gì vừa lưu — dọn sớm hơn sẽ làm ghế/bàn "giật" về vị trí cũ trong
  // khoảnh khắc chờ mạng trước khi nhảy tới vị trí mới.
  const [draft, setDraft] = useState<{ seats: Seat[]; table: TableGeometry; fixtures: SeatingFixture[] } | null>(
    null,
  );
  const liveSeats = draft?.seats ?? seats;
  const liveTable = draft?.table ?? table;
  const liveFixtures = draft?.fixtures ?? fixtures;

  const layoutMutation = useMutation({
    mutationFn: (layout: SeatingLayout) => seatingChartService.updateLayout(meetingId, layout),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["seating-chart", meetingId] });
      setDraft(null);
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Cập nhật sơ đồ thất bại.");
      setDraft(null);
    },
  });

  const persist = (
    nextSeats: Seat[],
    nextShape: TableShape,
    nextTable: TableGeometry,
    nextFixtures: SeatingFixture[] = liveFixtures,
  ) => {
    setDraft({ seats: nextSeats, table: nextTable, fixtures: nextFixtures });
    layoutMutation.mutate({
      tableShape: nextShape,
      tableX: nextTable.x,
      tableY: nextTable.y,
      tableWidth: nextTable.width,
      tableHeight: nextTable.height,
      seats: nextSeats,
      fixtures: nextFixtures,
    });
  };

  // Phòng có mặt bằng 3D: thêm / thả / xoá ghế xong thì đưa ghế về đúng chỗ phòng 3D đặt.
  const snapToPlan = (list: Seat[]) => (plan?.snapSeats ? plan.snapSeats(list) : list);

  const handleAddSeat = () => {
    const next = plan?.addSeat
      ? plan.addSeat(liveSeats, crypto.randomUUID())
      : [...liveSeats, createSeat(`Ghế ${liveSeats.length + 1}`, liveSeats.length)];
    if (next.length === liveSeats.length) {
      messageApi.warning(`Phòng đã đủ ${plan?.capacity} chỗ, không thêm được nữa.`);
      return;
    }
    persist(next, tableShape, liveTable);
  };

  const handleRemoveSeat = (seatId: string) => {
    persist(
      snapToPlan(snapToPlan(liveSeats).filter((s) => s.id !== seatId)),
      tableShape,
      liveTable,
    );
  };

  const handleAutoArrange = () => {
    if (!plan?.autoArrange) return;
    persist(plan.autoArrange(liveSeats), tableShape, liveTable);
  };

  // Số người cần ghế = mọi người tham dự chưa báo vắng.
  const attendingCount = (participants ?? []).filter(
    (p) => p.attendance_status !== TrangThaiDiemDanh.VANG_MAT,
  ).length;
  const handleFitToCount = () => {
    if (!plan?.fitToCount) return;
    const taken = new Set(assignments.map((a) => a.vi_tri));
    const next = plan.fitToCount(liveSeats, attendingCount, (label) => taken.has(label), () => crypto.randomUUID());
    const cap = plan.capacity;
    if (cap !== undefined && attendingCount > cap) {
      messageApi.warning(`Phòng chỉ có ${cap} chỗ, còn ${attendingCount - cap} người chưa có ghế.`);
    } else if (next.length > attendingCount) {
      messageApi.info("Giữ nguyên bàn chính và các ghế đã có người, nên số ghế nhiều hơn số người.");
    }
    persist(next, tableShape, liveTable);
  };

  const handleRenameSeat = (seatId: string, label: string) => {
    setDraft({
      seats: liveSeats.map((s) => (s.id === seatId ? { ...s, label } : s)),
      table: liveTable,
      fixtures: liveFixtures,
    });
  };

  // Ghế đang kéo và sơ đồ ngay trước lúc kéo — để lúc thả biết ghế đi từ hàng ghế xanh lên bàn hay ngược lại.
  const dragging = useRef<{ id: string; before: Seat[] } | null>(null);
  const handleDragEnd = () => {
    const d = dragging.current;
    dragging.current = null;
    const next = d && plan?.dropSeat ? plan.dropSeat(liveSeats, d.id, d.before) : snapToPlan(liveSeats);
    const pulledUp = d && next.find((s) => s.id === d.id)?.pulled && !d.before.find((s) => s.id === d.id)?.pulled;
    if (pulledUp) messageApi.success("Đã kéo ghế lên bàn cho cuộc họp này. Sơ đồ mặc định của phòng không đổi.");
    persist(next, tableShape, liveTable);
  };

  const handleSeatMove = (seatId: string, x: number, y: number) => {
    if (dragging.current?.id !== seatId) dragging.current = { id: seatId, before: liveSeats };
    setDraft({
      seats: liveSeats.map((s) => (s.id === seatId ? { ...s, x, y } : s)),
      table: liveTable,
      fixtures: liveFixtures,
    });
  };

  const handleTableChange = (nextTable: TableGeometry) => {
    setDraft({ seats: liveSeats, table: nextTable, fixtures: liveFixtures });
  };

  const handleShapeChange = (shape: TableShape) => {
    persist(liveSeats, shape, liveTable);
  };

  const handleAddFixture = (type: FixtureType) => {
    persist(liveSeats, tableShape, liveTable, [...liveFixtures, createFixture(type)]);
  };

  const handleFixtureMove = (fixtureId: string, x: number, y: number) => {
    setDraft({
      seats: liveSeats,
      table: liveTable,
      fixtures: liveFixtures.map((f) => (f.id === fixtureId ? { ...f, x, y } : f)),
    });
  };

  const handleRemoveFixture = (fixtureId: string) => {
    persist(liveSeats, tableShape, liveTable, liveFixtures.filter((f) => f.id !== fixtureId));
  };

  const handleRemove = (a: SeatingAssignment) => {
    const isMine = a.user_id === user?.id;
    modal.confirm({
      title: isMine && !canManage ? "Bỏ ghế của bạn?" : "Xoá vị trí?",
      content:
        isMine && !canManage
          ? `Bạn sẽ không còn ngồi ở ghế "${a.vi_tri}" nữa.`
          : `Bỏ gán vị trí "${a.vi_tri}" của "${a.user?.ho_va_ten ?? a.user_id}"?`,
      okText: isMine && !canManage ? "Bỏ ghế" : "Xoá",
      okButtonProps: { danger: true },
      cancelText: "Đóng",
      // onError của mutation đã hiện thông báo rồi; nuốt lỗi ở đây để không thành unhandled rejection
      onOk: () => removeMutation.mutateAsync(a.id).catch(() => {}),
    });
  };

  /** Bấm vào ghế ĐÃ có người trong cảnh 3D. Phải chặn đúng như sơ đồ 2D: người thường chỉ bỏ được
   *  ghế của chính mình — nếu cứ gọi API thì BE trả 403 "Bạn chỉ có thể bỏ chỗ ngồi của chính mình"
   *  và lỗi nổi lên dưới dạng unhandled rejection chứ không có thông báo tử tế nào. */
  const handleRelease3D = (a: SeatingAssignment) => {
    if (canManage || a.user_id === user?.id) {
      handleRemove(a);
      return;
    }
    messageApi.info(`Ghế ${a.vi_tri} là của ${a.user?.ho_va_ten ?? "người khác"}.`);
  };

  const handleSeatClick = (seat: Seat) => {
    if (canManage) {
      setInitialSeatLabel(seat.label);
      setAssignOpen(true);
      return;
    }
    modal.confirm({
      title: myAssignment ? `Đổi sang ghế ${seat.label}?` : `Đăng ký ghế ${seat.label}?`,
      content: myAssignment
        ? `Bạn đang ở ghế ${myAssignment.vi_tri}. Ghế cũ sẽ được trả lại cho người khác.`
        : "Ghế đã đăng ký sẽ được giữ cho bạn; bấm lại vào ghế của mình để bỏ.",
      okText: myAssignment ? "Đổi ghế" : "Đăng ký",
      cancelText: "Đóng",
      onOk: () => selfRegisterMutation.mutateAsync(seat.label).catch(() => {}),
    });
  };

  const handleOpenAssign = () => {
    setInitialSeatLabel(undefined);
    setAssignOpen(true);
  };

  return (
    <Card
      title="Sơ đồ chỗ ngồi"
      extra={
        <Space>
          {/* Chỉ phòng đã dựng mô hình 3D mới hiện nút chuyển — phòng chưa có thì bấm vào
              cũng chỉ ra khung trống, thà ẩn đi. */}
          {!editing && seats.length > 0 && has3d && (
            <Segmented
              size="small"
              value={viewMode}
              onChange={(v) => setViewMode(v as "2d" | "3d")}
              options={[
                { value: "2d", label: "Sơ đồ 2D" },
                { value: "3d", label: "Phòng 3D" },
              ]}
            />
          )}
          {(canManage || canEditLayout) && (
          <Space>
            {canManage && !editing && (
              <Button type="link" icon={<PlusOutlined />} onClick={handleOpenAssign}>
                Gán vị trí
              </Button>
            )}
            {canEditLayout && (
            <Button
              type="link"
              icon={editing ? <CheckOutlined /> : <EditOutlined />}
              onClick={() => setIsEditingLayout((v) => !v)}
            >
              {editing ? "Xong" : "Chỉnh sửa sơ đồ"}
            </Button>
            )}
          </Space>
          )}
        </Space>
      }
    >
      {isClosed && seats.length > 0 && (
        <Alert
          style={{ marginBottom: 8 }}
          type="info"
          showIcon
          message="Cuộc họp đã kết thúc: sơ đồ được giữ nguyên đúng chỗ ngồi lúc họp để xem lại, không sửa được nữa. Sơ đồ mặc định của phòng không bị thay đổi."
        />
      )}
      {editing && plan?.dropSeat && (
        <Alert
          style={{ marginBottom: 8 }}
          type="info"
          showIcon
          message="Muốn ngồi gần bàn thì kéo ghế xanh sát tường lên mép bàn; kéo về sát tường để trả lại. Chỉ đổi cho cuộc họp này, người được gán ghế đi theo ghế."
        />
      )}
      {isLoading ? (
        <Skeleton active />
      ) : editing ? (
        <SeatingLayoutEditor
          tableShape={tableShape}
          table={liveTable}
          seats={liveSeats}
          fixtures={liveFixtures}
          saving={layoutMutation.isPending}
          onShapeChange={handleShapeChange}
          onAddSeat={handleAddSeat}
          onAddFixture={handleAddFixture}
          onSeatMove={handleSeatMove}
          onTableChange={handleTableChange}
          onDragEnd={handleDragEnd}
          onSeatDelete={handleRemoveSeat}
          onFixtureMove={handleFixtureMove}
          onFixtureDelete={handleRemoveFixture}
          onRenameSeat={handleRenameSeat}
          onRenameCommit={() => persist(liveSeats, tableShape, liveTable)}
          plan={plan}
          onAutoArrange={plan?.autoArrange ? handleAutoArrange : undefined}
          fitToCount={plan?.fitToCount && attendingCount > 0 ? { count: attendingCount, onFit: handleFitToCount } : undefined}
        />
      ) : seats.length > 0 && viewMode === "3d" ? (
        <Room3DBoundary>
        <Suspense
          fallback={
            <div style={{ height: 320, display: "grid", placeItems: "center" }}>
              <Spin description="Đang dựng phòng 3D…" />
            </div>
          }
        >
          {/* Dùng lại đúng 2 hàm xử lý của sơ đồ 2D: Thư ký bấm ghế trống để gán người, người
              thường bấm để tự đăng ký; bấm ghế đã có người thì bỏ gán (quyền do 2 hàm đó tự lo). */}
          <MeetingRoom3D
            meetingId={meetingId}
            currentUserId={user?.id}
            onSeatClick={isClosed ? undefined : handleSeatClick}
            onSeatRelease={isClosed ? undefined : handleRelease3D}
          />
        </Suspense>
        </Room3DBoundary>
      ) : seats.length > 0 ? (
        <>
          {canManage && presentUnseated.length > 0 && (
            <Alert
              style={{ marginBottom: 8 }}
              type="warning"
              showIcon
              message={`Hết ghế trống: ${presentUnseated.length} người đã có mặt nhưng chưa có ghế (${unseatedNames(presentUnseated)}).`}
            />
          )}
          {canManage && presentUnseated.length === 0 && unseated.length > 0 && (
            <Alert
              style={{ marginBottom: 8 }}
              type="info"
              showIcon
              message={`${unseated.length} người chưa có ghế (${unseatedNames(unseated)}). Hệ thống sẽ tự xếp khi họ điểm danh.`}
            />
          )}
          <Space wrap size={[16, 4]} style={{ marginBottom: 8 }}>
            {!canManage && !isClosed && (
              <Text>
                {myAssignment ? (
                  <>
                    Ghế của bạn: <Text strong>{myAssignment.vi_tri}</Text> — bấm ghế trống khác để đổi,
                    bấm ghế của bạn để bỏ.
                  </>
                ) : (
                  "Bấm vào 1 ghế trống để đăng ký chỗ ngồi của bạn."
                )}
              </Text>
            )}
            <Space size={12} wrap>
              <SeatLegend color="#f6ffed" border="#95de64" label="Ghế của bạn" />
              <SeatLegend color="#fff" border="#d9d9d9" label="Trống" />
              <SeatLegend
                color={canManage ? "#e6f4ff" : "#f5f5f5"}
                border={canManage ? "#91caff" : "#d9d9d9"}
                label={canManage ? "Đã gán" : "Đã có người"}
              />
            </Space>
          </Space>
          <SeatingChartVisual
            tableShape={tableShape}
            table={table}
            seats={seats}
            fixtures={fixtures}
            assignments={assignments}
            canManage={canManage}
            currentUserId={user?.id}
            canSelfRegister={!isClosed}
            onSeatClick={isClosed ? undefined : handleSeatClick}
            onUnassign={isClosed ? undefined : handleRemove}
            plan={plan}
          />
        </>
      ) : assignments.length === 0 ? (
        <Empty
          description={
            canManage
              ? 'Chưa có sơ đồ chỗ ngồi — bấm "Chỉnh sửa sơ đồ" để tự thiết kế cho cuộc họp này, hoặc "Gán vị trí" để gán thủ công theo tên.'
              : "Chưa gán vị trí nào."
          }
        />
      ) : (
        <List
          dataSource={assignments}
          renderItem={(a) => (
            <List.Item
              actions={
                canManage
                  ? [
                      <Button
                        key="remove"
                        type="text"
                        size="large"
                        danger
                        icon={<DeleteOutlined />}
                        onClick={() => handleRemove(a)}
                      />,
                    ]
                  : []
              }
            >
              <List.Item.Meta
                title={a.vi_tri}
                description={a.user?.ho_va_ten ?? `User #${a.user_id}`}
              />
            </List.Item>
          )}
        />
      )}

      {canManage && (
        <AssignSeatModal
          open={assignOpen}
          meetingId={meetingId}
          seats={seats}
          takenSeatLabels={assignments.filter((a) => !a.tu_dong).map((a) => a.vi_tri)}
          autoSeatLabels={assignments.filter((a) => a.tu_dong).map((a) => a.vi_tri)}
          initialSeatLabel={initialSeatLabel}
          onClose={() => setAssignOpen(false)}
        />
      )}
    </Card>
  );
}
