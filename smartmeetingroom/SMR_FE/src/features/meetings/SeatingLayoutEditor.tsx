import { ColumnHeightOutlined, DeleteOutlined, PlusOutlined, TeamOutlined } from "@ant-design/icons";
import { Button, Empty, Input, Segmented, Space, Typography } from "antd";
import type { RoomPlan } from "@/features/room3d/plans";

import { FIXTURE_TYPE, TABLE_SHAPE, type FixtureType, type SeatingFixture, type SeatingLayout, type TableShape } from "@/types";
import type { TableGeometry } from "@/utils/seatLayout";

import { SeatingChartVisual } from "./SeatingChartVisual";

const { Text } = Typography;

type Seat = SeatingLayout["seats"][number];

const TABLE_SHAPE_OPTIONS: { label: string; value: TableShape }[] = [
  { label: "Chữ nhật", value: TABLE_SHAPE.RECTANGLE },
  { label: "Tròn", value: TABLE_SHAPE.CIRCLE },
  { label: "Chữ U", value: TABLE_SHAPE.U_SHAPE },
];

/** Bước lưới bám (% khung) — cố định, đủ mịn để xếp ghế sát nhau mà vẫn thẳng hàng. */
const GRID_STEP = 2.5;

interface SeatingLayoutEditorProps {
  tableShape: TableShape;
  table: TableGeometry;
  seats: Seat[];
  fixtures: SeatingFixture[];
  saving?: boolean;
  onShapeChange: (shape: TableShape) => void;
  onAddSeat: () => void;
  onAddFixture: (type: FixtureType) => void;
  onSeatMove: (seatId: string, x: number, y: number) => void;
  onTableChange: (table: TableGeometry) => void;
  onDragEnd: () => void;
  onSeatDelete: (seatId: string) => void;
  onFixtureMove: (fixtureId: string, x: number, y: number) => void;
  onFixtureDelete: (fixtureId: string) => void;
  /** Gõ tên ghế — chỉ cập nhật tại chỗ; lưu khi blur/Enter qua onRenameCommit. */
  onRenameSeat: (seatId: string, label: string) => void;
  onRenameCommit: () => void;
  /** Lấp đầy chiều cao cha (modal cao cố định) — sơ đồ co theo chiều cao thay vì tỉ lệ 16:11. */
  fitHeight?: boolean;
  /** Phòng có mặt bằng 3D: bàn/TV/cửa vẽ sẵn theo phòng thật — ẩn nút đổi hình bàn, thêm màn hình/cửa. */
  plan?: RoomPlan | null;
  /** Xếp đều lại mọi ghế theo số ghế (chỉ phòng có mặt bằng hỗ trợ — xem RoomPlan.autoArrange). */
  onAutoArrange?: () => void;
  /** Thêm/bớt ghế cho bằng số người họp rồi xếp đều. `count` hiện trên nút. */
  fitToCount?: { count: number; onFit: () => void };
}

/**
 * Trình thiết kế sơ đồ chỗ ngồi dùng chung cho tab Sơ đồ (cuộc họp) và modal sơ đồ mặc định của
 * phòng. Bố cục: thanh công cụ trên cùng → 2 cột: sơ đồ (trái, co giãn) + panel "Tên ghế" (phải,
 * cố định 260px, cuộn riêng, cao bằng sơ đồ). Màn hẹp: panel xếp LÊN TRÊN sơ đồ.
 * Lưới bám (mặc định 2.5%) giúp kéo ghế/bàn thẳng hàng thay vì canh tay.
 */
export function SeatingLayoutEditor({
  tableShape,
  table,
  seats,
  fixtures,
  saving,
  onShapeChange,
  onAddSeat,
  onAddFixture,
  onSeatMove,
  onTableChange,
  onDragEnd,
  onSeatDelete,
  onFixtureMove,
  onFixtureDelete,
  onRenameSeat,
  onRenameCommit,
  fitHeight,
  plan,
  onAutoArrange,
  fitToCount,
}: SeatingLayoutEditorProps) {
  return (
    <div className={`seat-editor${fitHeight ? " seat-editor-fit" : ""}`}>
      <div className="seat-editor-toolbar">
        {plan ? (
          <Text type="secondary">Bàn, TV, cửa vẽ theo phòng thật — kéo ghế, bàn tự đi theo vòng ghế.</Text>
        ) : (
          <Space size={8} align="center">
            <Text strong>Hình dạng bàn:</Text>
            <Segmented options={TABLE_SHAPE_OPTIONS} value={tableShape} onChange={onShapeChange} />
          </Space>
        )}
        <Space wrap size={8}>
          <Button type="primary" icon={<PlusOutlined />} loading={saving} onClick={onAddSeat}>
            Thêm ghế
          </Button>
          {onAutoArrange && (
            <Button icon={<ColumnHeightOutlined />} disabled={saving} onClick={onAutoArrange}>
              Xếp đều ghế
            </Button>
          )}
          {fitToCount && (
            <Button icon={<TeamOutlined />} disabled={saving} onClick={fitToCount.onFit}>
              Khớp số ghế ({fitToCount.count} người)
            </Button>
          )}
          {!plan && <Button onClick={() => onAddFixture(FIXTURE_TYPE.SCREEN)}>+ Màn hình</Button>}
          {!plan && <Button onClick={() => onAddFixture(FIXTURE_TYPE.DOOR)}>+ Cửa</Button>}
        </Space>
      </div>

      <div className="seat-editor-body">
        <div className="seat-editor-canvas">
          <SeatingChartVisual
            tableShape={tableShape}
            table={table}
            seats={seats}
            fixtures={fixtures}
            assignments={[]}
            canManage={false}
            editable
            gridStep={GRID_STEP}
            fitHeight={fitHeight}
            plan={plan}
            onSeatMove={onSeatMove}
            onTableChange={onTableChange}
            onDragEnd={onDragEnd}
            onSeatDelete={onSeatDelete}
            onFixtureMove={onFixtureMove}
            onFixtureDelete={onFixtureDelete}
          />
          <Text type="secondary" style={{ display: "block", marginTop: 6, fontSize: 12 }}>
            {plan
              ? "Đủ chỗ ở bàn chính thì ghế thêm nằm ở hàng ghế có sẵn trong phòng. Kéo ghế rồi thả: ghế tự vào đúng chỗ như phòng 3D, lưu tự động."
              : "Kéo ghế/bàn/màn hình/cửa — tự bám vào lưới để thẳng hàng. Kéo góc bàn để đổi cỡ. Lưu tự động khi thả chuột."}
          </Text>
        </div>

        <aside className="seat-editor-panel">
          <div className="seat-editor-panel-head">
            <Text strong>Tên ghế</Text>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {seats.length} ghế
            </Text>
          </div>
          <div className="seat-editor-panel-list">
            {seats.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có ghế — bấm Thêm ghế" />
            ) : (
              seats.map((s, i) => (
                <div key={s.id} className="seat-editor-row">
                  <span className="seat-editor-row-idx">{i + 1}</span>
                  <Input
                    size="small"
                    value={s.label}
                    onChange={(e) => onRenameSeat(s.id, e.target.value)}
                    onBlur={onRenameCommit}
                    onPressEnter={(e) => e.currentTarget.blur()}
                  />
                  <Button
                    type="text"
                    size="small"
                    danger
                    icon={<DeleteOutlined />}
                    aria-label={`Xoá ghế ${s.label}`}
                    onClick={() => onSeatDelete(s.id)}
                  />
                </div>
              ))
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
