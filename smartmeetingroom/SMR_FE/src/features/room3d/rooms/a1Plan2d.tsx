import { LAYOUT_AREA } from "../roomSpec";
import { A1_SIDE_CHAIRS, a1PulledSpots, a1TableFootprint } from "./a1Layout";
import { HEADROOM_2D, MAIN_DOOR_X_2D, SURFACE_DEPTH_2D } from "./a1Plan2dConst";

/**
 * Mặt bằng 2D phòng A1 nhìn từ trên xuống — vẽ ĐÚNG cái bàn vòng mà phòng 3D dựng (cùng hàm
 * `footprintFromSeats`), theo toạ độ MÉT, khung giữ đúng tỉ lệ vùng xếp ghế nên không méo. Ô ghế do
 * SeatingChartVisual vẽ đè lên trên. Không import three.js (sơ đồ 2D nằm trong bundle chính).
 */

const { width: AW, length: AL, offsetZ: OZ } = LAYOUT_AREA;
const X0 = -AW / 2;
const Z0 = OZ - AL / 2;
/** Mép khung phía màn hình (nới thêm so với vùng xếp ghế) và chiều dài khung vẽ. */
const TOP = Z0 - HEADROOM_2D;
const FULL = AL + HEADROOM_2D;
const BAR = 0.24;

const C = {
  floor: "#fbf6f1",
  border: "#d6c7b8",
  wood: "#ead2a8",
  woodEdge: "#9a4b2c",
  screen: "#14161d",
  door: "#f59e0b",
  side: "#8c9bd1",
};

function ringPath(r: number, frontZ: number, backZ: number) {
  // Đi xuống cạnh trái → vòng qua đầu bàn phía cửa (z lớn) → lên cạnh phải → vòng qua đầu phía màn hình.
  return `M ${-r} ${frontZ} L ${-r} ${backZ} A ${r} ${r} 0 0 0 ${r} ${backZ} L ${r} ${frontZ} A ${r} ${r} 0 0 0 ${-r} ${frontZ} Z`;
}

function Label({
  x,
  z,
  text,
  color,
  size = 0.2,
  turn = 0,
}: {
  x: number;
  z: number;
  text: string;
  color: string;
  size?: number;
  turn?: number;
}) {
  return (
    <text
      x={x}
      y={z}
      transform={turn ? `rotate(${turn} ${x} ${z})` : undefined}
      fontSize={size}
      fill={color}
      fontWeight={700}
      textAnchor="middle"
      dominantBaseline="central"
      style={{ letterSpacing: "0.06em", userSelect: "none" }}
    >
      {text}
    </text>
  );
}

export function A1Plan2D({
  seats,
  gridStep,
  landscape,
}: {
  seats: { x: number; y: number; pulled?: boolean; fromSpot?: number }[];
  schematic?: boolean;
  gridStep?: number;
  landscape?: boolean;
}) {
  const fp = a1TableFootprint(seats);
  const gone = a1PulledSpots(seats);

  return (
    <svg
      viewBox={landscape ? `${-(Z0 + AL)} ${X0} ${FULL} ${AW}` : `${X0} ${TOP} ${AW} ${FULL}`}
      preserveAspectRatio="none"
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
      aria-hidden
    >
      <g transform={landscape ? "rotate(90)" : undefined}>
      <rect x={X0} y={TOP} width={AW} height={FULL} rx={0.25} fill={C.floor} stroke={C.border} strokeWidth={0.05} />
      {!!gridStep &&
        Array.from({ length: Math.floor(100 / gridStep) + 1 }, (_, k) => {
          const major = k % 4 === 0;
          const stroke = major ? "rgba(173,23,28,0.16)" : "rgba(0,0,0,0.05)";
          const x = X0 + (AW * k * gridStep) / 100;
          const z = Z0 + (AL * k * gridStep) / 100;
          return (
            <g key={k}>
              <line x1={x} y1={TOP} x2={x} y2={Z0 + AL} stroke={stroke} strokeWidth={0.015} />
              <line x1={X0} y1={z} x2={X0 + AW} y2={z} stroke={stroke} strokeWidth={0.015} />
            </g>
          );
        })}

      {/* Cửa chính ở cuối phòng, lệch phải — như phòng 3D */}
      <rect x={MAIN_DOOR_X_2D - 0.8} y={Z0 + AL - 0.08 - BAR} width={1.6} height={BAR} rx={0.05} fill={C.door} />
      <Label x={MAIN_DOOR_X_2D} z={Z0 + AL - 0.08 - BAR / 2} text="CỬA" color="#fff" size={0.16} />

      {/* Hàng ghế xanh sát hai tường: chỗ cho ghế thêm */}
      {/* Ghế xanh đã được mang lên bàn trong cuộc họp này: chỉ còn viền đứt ở chỗ cũ */}
      {A1_SIDE_CHAIRS.map(({ plan }, k) =>
        gone.has(k) ? (
          <rect key={`${plan.x}|${plan.z}`} x={plan.x - 0.2} y={plan.z - 0.2} width={0.4} height={0.4} rx={0.06}
            fill="none" stroke={C.side} strokeWidth={0.03} strokeDasharray="0.08 0.06" />
        ) : (
          <rect key={`${plan.x}|${plan.z}`} x={plan.x - 0.2} y={plan.z - 0.2} width={0.4} height={0.4} rx={0.06} fill={C.side} />
        ),
      )}

      {fp && (
        <g>
          <path
            d={`${ringPath(fp.halfWidth, fp.frontArcZ, fp.backArcZ)} ${
              fp.halfWidth - SURFACE_DEPTH_2D > 0.12
                ? ringPath(fp.halfWidth - SURFACE_DEPTH_2D, fp.frontArcZ, fp.backArcZ)
                : ""
            }`}
            fill={C.wood}
            fillRule="evenodd"
            stroke={C.woodEdge}
            strokeWidth={0.04}
          />
          <Label x={0} z={(fp.frontArcZ + fp.backArcZ) / 2} text="BÀN HỌP" color="#a16207" size={0.22} turn={landscape ? -90 : 0} />
        </g>
      )}

      {/* Màn hình đầu phòng: vẽ sau bàn để đầu bàn không che chữ */}
      <rect x={-1.5} y={TOP + 0.08} width={3} height={BAR} rx={0.05} fill={C.screen} />
      <Label x={0} z={TOP + 0.08 + BAR / 2} text="MÀN HÌNH" color="#fff" size={0.16} />
      </g>
    </svg>
  );
}
