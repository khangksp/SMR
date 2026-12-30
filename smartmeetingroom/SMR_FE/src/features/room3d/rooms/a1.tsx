import {
  Attendee,
  Chair,
  ConferenceTable,
  FlowerBasket,
  Microphone,
  Nameplate,
  ObserverChair,
  Podium,
} from "../Furniture";
import { A1_SCREEN, FRONT_UNIT_Z, MAIN_DOOR_X, RoomShell, TECH_CHAIR } from "../RoomShell";
import { LAYOUT_AREA, PALETTE, ROOM } from "../roomSpec";
import { TABLET_EDGE, TABLET_FRONT, WritingTablet, tabletKey } from "../WritingTablet";
import { REACH, TABLE_SURFACE_Y, type TableFootprint } from "../tableGeometry";

import { A1_SIDE_CHAIRS } from "./a1Layout";
import type { PlacedSeat, RoomScene } from "./types";

/**
 * Phòng họp A1 — gói lại cảnh đã dựng sẵn (ảnh gốc ở `PhongHopA1/`) theo hợp đồng `RoomScene`.
 * Toàn bộ hình khối vẫn nằm ở `RoomShell.tsx` / `Furniture.tsx` như cũ, file này chỉ lắp chúng lại.
 */

function A1Lights() {
  return (
    <>
      {/* Nền trời mềm + đèn trần chính đổ bóng + 2 dải hắt dọc 2 bên như trần thật */}
      <hemisphereLight args={["#ffffff", "#8a7a6a", 1.15]} />
      <directionalLight
        position={[2.5, 6, 3]}
        intensity={1.1}
        castShadow
        shadow-mapSize={[1024, 1024]}
        // Bó sát khu bàn ghế: cùng một tấm shadow map nhưng trải trên vùng nhỏ hơn nên bóng nét
        // hơn, lại không phải dựng bóng cho mấy món sát tường vốn chẳng ai nhìn.
        shadow-camera-left={-5}
        shadow-camera-right={5}
        shadow-camera-top={6}
        shadow-camera-bottom={-6}
      />
      <pointLight position={[-2.6, 3, -3]} intensity={18} distance={11} color={PALETTE.coveLight} />
      <pointLight position={[2.6, 3, 3]} intensity={18} distance={11} color={PALETTE.coveLight} />
    </>
  );
}

function A1Decor({ footprint, items }: { footprint: TableFootprint; items: PlacedSeat[] }) {
  // Bục phát biểu đặt ở TRỌNG TÂM của 3 mốc: mặt màn hình, đầu bàn họp phía màn hình, và chỗ ngồi
  // của bên kỹ thuật — tính từ hình học thật nên bàn hay tủ có đổi thì bục tự dời theo.
  const tableFrontZ = footprint.frontArcZ - footprint.halfWidth;
  const marks = [
    { x: 0, z: FRONT_UNIT_Z },
    { x: 0, z: tableFrontZ },
    { x: TECH_CHAIR.x, z: TECH_CHAIR.z },
  ];
  // Trọng tâm thuần tuý rơi hơi sát tủ và hơi lệch trái so với mắt nhìn thực tế, nên nhích ra giữa
  // phòng (+Z) và sang phải (+X) một chút cho thoáng.
  const NUDGE = { x: 0.45, z: 0.4 };
  const podium: [number, number, number] = [
    marks.reduce((t, m) => t + m.x, 0) / marks.length + NUDGE.x,
    0,
    marks.reduce((t, m) => t + m.z, 0) / marks.length + NUDGE.z,
  ];

  return (
    <>
      {/* Lẵng hoa đứng dưới SÀN, trong lòng vòng bàn */}
      <FlowerBasket position={[0, 0, (footprint.frontArcZ + footprint.backArcZ) / 2]} />
      <Podium position={podium} />

      {/* Hàng ghế xanh dọc CẢ HAI tường — ghế thêm trên sơ đồ ngồi đúng vào những ghế này */}
      {/* Chiếc nào đã được mang lên bàn trong cuộc họp này thì không còn ở sát tường nữa */}
      {A1_SIDE_CHAIRS.filter((_, k) => !items.some((i) => i.seat.pulled && i.seat.fromSpot === k)).map((c) => (
        <ObserverChair
          key={`${c.x}|${c.z}`}
          position={[c.x, 0, c.z]}
          rotationY={c.rotationY}
          tablet={!items.some((i) => i.extra && i.x === c.x && i.z === c.z)}
        />
      ))}
    </>
  );
}

/** Chỗ đặt sấp tài liệu trước mặt người ngồi: trên mặt bàn, cách ghế 0,55 m (mép bàn ở 0,42 m — xem REACH). */
/** Mép bàn cách ghế REACH (ghế xếp lùi khỏi mép bàn đúng khoảng này — tableGeometry.ts). */
const A1_DESK = { y: TABLE_SURFACE_Y, z: -0.55, edge: REACH };
/** Người ngồi ghế thêm: giấy nằm trên bàn viết đã kéo ra trước mặt. */
const A1_TABLET = { y: TABLET_FRONT.y, z: TABLET_FRONT.z, edge: TABLET_EDGE };

export const a1Scene: RoomScene = {
  key: "a1",
  label: "Phòng họp A1",
  dims: { width: ROOM.width, length: ROOM.length, height: ROOM.height },
  layoutArea: LAYOUT_AREA,
  palette: {
    coveLight: PALETTE.coveLight,
    seatPresent: PALETTE.seatPresent,
    seatAssigned: PALETTE.seatAssigned,
    seatEmpty: PALETTE.seatEmpty,
    seatSpeaking: PALETTE.seatSpeaking,
  },
  Lights: A1Lights,
  Shell: RoomShell,
  Table: ConferenceTable,
  Decor: A1Decor,
  Seat: ({ item, seatColor }) => (
    <>
      {/* Ghế thêm (hàng xanh): ghế đã dựng sẵn trong Decor, không có micro bàn và biển tên */}
      {item.extra && <WritingTablet x={item.x} z={item.z} rotationY={item.rotationY} open={item.present} />}
      {!item.extra && (
        <Chair
          position={[item.x, 0, item.z]}
          rotationY={item.rotationY}
          highlight={item.speaking ? PALETTE.seatSpeaking : null}
        />
      )}
      {/* Avatar CHỈ hiện khi người đó đã điểm danh có mặt — vào phòng thì xuất hiện, rời đi thì
          biến mất. Ghế được gán nhưng chưa tới thì chỉ thấy ghế trống. */}
      {item.present && (
        <Attendee
          position={[item.x, 0, item.z]}
          rotationY={item.rotationY}
          speaking={item.speaking}
          handRaised={item.handRaised}
          userId={item.assignment?.user_id}
          docCount={item.docCount}
          desk={item.extra ? A1_TABLET : A1_DESK}
          tablet={item.extra ? tabletKey(item.x, item.z) : undefined}
          seed={String(item.assignment?.user_id ?? item.seat.id)}
        />
      )}
      {!item.extra && (
        <>
          {/* Micro đặt trên mặt bàn, ngay trước mặt người ngồi. Mặt bàn nằm trong khoảng 0,42–1,14 m
              tính từ chỗ ngồi (xem REACH / SURFACE_DEPTH) nên 0,62 là vừa tầm tay. */}
          <Microphone
            position={[
              item.x - Math.sin(item.rotationY) * 0.62,
              TABLE_SURFACE_Y,
              item.z - Math.cos(item.rotationY) * 0.62,
            ]}
            rotationY={item.rotationY}
            active={item.speaking || item.micOn}
          />
          {/* Biển tên gắn lên lưng ghế: truyền thẳng toạ độ ghế, phần lệch ra sau lưng đã tính sẵn
              trong hệ toạ độ nội bộ của biển. */}
          <Nameplate
            position={[item.x, 0, item.z]}
            rotationY={item.rotationY}
            color={seatColor}
            text={item.assignment?.user?.ho_va_ten ?? item.seat.label}
          />
        </>
      )}
    </>
  ),
  views: ({ chairEye }) => ({
    // Đứng ở một GÓC phòng, thấy được cả dãy người ngồi lẫn màn hình chiếu
    overview: { position: [3.25, 2.45, 5.35], label: "Toàn cảnh" },
    chair: { position: chairEye, label: "Chỗ chủ trì" },
    screen: { position: [0, 2.1, -5.4], label: "Phía màn hình" },
    // Nhìn từ trên xuống: phải ra NGOÀI trần mới bao hết phòng, nên góc này khoá camera lại
    top: { position: [0, 14, 0.4], label: "Nhìn bao quát", locked: true, up: [1, 0, 0] },
  }),
  lookAt: [0, 1, 0.4],
  bounds: {
    target: { x: 2.4, z: 4.8, yMin: 0.4, yMax: 2.2 },
    cameraMargin: 0.45,
    cameraYMin: 0.75,
  },
  overlayY: { mic: 1.68, label: 1.45 },
  // Cửa chính 4 cánh ở tường cuối phòng (z dương); cửa xoay 180° nên +Z nội bộ chỉ về −Z phòng.
  entrance: { x: MAIN_DOOR_X, z: ROOM.length / 2 - 0.06, rotationY: Math.PI },
  // Màn hình LED đầu phòng — không có camera thật nên chiếu lưới người đang có mặt
  tvScreen: A1_SCREEN,
};
