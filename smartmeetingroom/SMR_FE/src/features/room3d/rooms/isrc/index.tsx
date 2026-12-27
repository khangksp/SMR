import { Attendee, Nameplate, type NameplateMount } from "../../Furniture";
import type { RoomScene } from "../types";

import { DISPLAY_SCREEN, HexConferenceTables, IsrcDecor, MeetingChair, TABLE_SURFACE_Y } from "./Furniture";
import { faceOwnTable } from "./seatClusters";
import { IsrcShell } from "./Shell";
import { FLOOR_PLAN, LAYOUT_AREA, PALETTE, ROOM, SERVER, WALL, wallSegment } from "./spec";

/**
 * Phòng ISRC — Trung tâm Nghiên cứu Hệ thống Thông minh.
 *
 * Dựng từ video quay thật (`PhongISRC/`). Đây là phòng LAB chứ không phải phòng họp nghi thức như
 * A1: bàn họp là bàn lục giác 6 chỗ, mọi người ngồi QUAY VÀO GIỮA bàn, không có micro cổ ngỗng hay
 * biển tên trên bàn — biển tên gắn sau lưng ghế giống A1 (nhìn từ sau vẫn biết ai ngồi đâu).
 */

/** Lưng ghế lưới ISRC: tâm cao 0,78 m, lùi 0,21 m, ngả 0,13 rad, dày 6 cm → mặt sau ở độ cao 0,9 m nằm
 *  khoảng z ≈ 0,255; biển tên ốp sát ngay sau đó và ngả theo lưng ghế. */
const ISRC_NAMEPLATE: NameplateMount = { y: 0.9, z: 0.262, tilt: 0.13 };

/** Chỗ đặt sấp tài liệu trước mặt người ngồi: mép bàn lục giác cách ghế 0,3 m (SEAT_TO_EDGE) → tâm sấp ở 0,45 m. */
const ISRC_DESK = { y: TABLE_SURFACE_Y, z: -0.45, edge: 0.3 };
/** Ghế thêm ở bàn máy tính: trước mặt là bàn phím nên giấy nằm bên phải bàn phím. */
const ISRC_PC_DESK = { ...ISRC_DESK, x: 0.32, z: -0.36 };

/** Cửa chính và mặt chữ phòng server song song nhau — góc nhìn "Toàn cảnh" đi dọc pháp tuyến cửa. */
const ENTRANCE = wallSegment(WALL.entrance);
const FACE: [number, number] = [
  (SERVER.corner[0] + SERVER.faceEnd[0]) / 2,
  (SERVER.corner[1] + SERVER.faceEnd[1]) / 2,
];
/** Tâm phần phòng còn lại (bỏ phòng server) — giữa khoảng bàn (8), bàn (9) và cửa chính. */
const CENTER = { x: LAYOUT_AREA.offsetX, z: LAYOUT_AREA.offsetZ };

function IsrcLights() {
  return (
    <>
      {/* Phòng đèn LED trắng, không có đèn hắt vàng như A1 — để nền trời hơi lạnh cho đúng chất */}
      <hemisphereLight args={["#ffffff", "#5e6d7e", 1.25]} />
      <directionalLight
        position={[CENTER.x + 2, 6, 3.5]}
        intensity={0.95}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-6}
        shadow-camera-right={6}
        shadow-camera-top={6}
        shadow-camera-bottom={-6}
      />
    </>
  );
}

export const isrcScene: RoomScene = {
  key: "isrc",
  label: "Phòng ISRC",
  dims: { width: ROOM.width, length: ROOM.length, height: ROOM.height },
  layoutArea: LAYOUT_AREA,
  palette: {
    coveLight: "#eaf2ff",
    seatPresent: PALETTE.seatPresent,
    seatAssigned: PALETTE.seatAssigned,
    seatEmpty: PALETTE.seatEmpty,
    seatSpeaking: PALETTE.seatSpeaking,
  },
  Lights: IsrcLights,
  Shell: IsrcShell,
  Table: HexConferenceTables,
  Decor: IsrcDecor,
  // Phòng có HAI bàn lục giác nên phải quay mỗi người vào tâm bàn CỦA HỌ, không phải tâm phòng.
  seatRotation: faceOwnTable,
  Seat: ({ item, seatColor }) => (
    <>
      {/* Ghế thêm: ghế ở bàn máy tính đã dựng sẵn trong Decor */}
      {!item.extra && (
        <MeetingChair
          position={[item.x, 0, item.z]}
          rotationY={item.rotationY}
          highlight={item.speaking ? PALETTE.seatSpeaking : null}
        />
      )}
      {item.present && (
        <Attendee
          position={[item.x, 0, item.z]}
          rotationY={item.rotationY}
          speaking={item.speaking}
          handRaised={item.handRaised}
          userId={item.assignment?.user_id}
          docCount={item.docCount}
          desk={item.extra ? ISRC_PC_DESK : ISRC_DESK}
          seed={String(item.assignment?.user_id ?? item.seat.id)}
        />
      )}
      <Nameplate
        position={[item.x, 0, item.z]}
        rotationY={item.rotationY}
        color={seatColor}
        text={item.assignment?.user?.ho_va_ten ?? item.seat.label}
        mount={ISRC_NAMEPLATE}
      />
    </>
  ),
  views: ({ chairEye, items }) => {
    // Chỗ chủ trì nhìn THẲNG theo hướng ngồi, không ngó về tâm phòng.
    const chu = items.find((i) => /chu_?tri|chủ trì/i.test(`${i.seat.id} ${i.seat.label}`));
    const chairTarget: [number, number, number] = chu
      ? [chairEye[0] - Math.sin(chu.rotationY) * 4, 1.0, chairEye[2] - Math.cos(chu.rotationY) * 4]
      : [FACE[0], 1.4, FACE[1]];
    return {
      // Vừa bước qua cửa chính: nhìn thẳng vào mặt chữ trung tâm + TV trên vách phòng server.
      overview: {
        position: [ENTRANCE.x + ENTRANCE.nx * 0.7, 2.35, ENTRANCE.z + ENTRANCE.nz * 0.7],
        target: [FACE[0], 1.35, FACE[1]],
        label: "Toàn cảnh",
      },
      chair: { position: chairEye, target: chairTarget, label: "Chỗ chủ trì" },
      // Đứng ngay dưới mặt chữ phòng server nhìn ngược về phía cửa chính.
      screen: {
        position: [FACE[0] - 0.45, 2.45, FACE[1] + 0.45],
        target: [ENTRANCE.x, 0.9, ENTRANCE.z],
        label: "Phía màn hình",
      },
      // Phòng server nằm PHÍA TRÊN khung hình như hình vẽ ⇒ hướng "lên" là −Z.
      top: {
        position: [CENTER.x, 14.5, CENTER.z],
        target: [CENTER.x, 0, CENTER.z],
        label: "Nhìn bao quát",
        locked: true,
        up: [0, 0, -1],
      },
    };
  },
  lookAt: [CENTER.x - 0.6, 0.9, CENTER.z + 0.9],
  bounds: {
    target: { x: 4.2, z: 4.2, yMin: 0.4, yMax: 2.2 },
    center: CENTER,
    cameraMargin: 0.4,
    cameraYMin: 0.7,
    cameraBox: {
      minX: -ROOM.width / 2 + 0.4,
      maxX: LAYOUT_AREA.offsetX + LAYOUT_AREA.width / 2 - 0.4,
      minZ: -ROOM.length / 2 + 0.4,
      maxZ: LAYOUT_AREA.offsetZ + LAYOUT_AREA.length / 2 - 0.4,
    },
    // Mặt bằng thật trừ khối phòng server: đi từ góc A men theo 3 mặt kính (thay cho lưng chéo A→C) rồi
    // tiếp các tường còn lại — camera không lọt vào phòng server hay ra ngoài góc vát cửa chính.
    walkArea: [FLOOR_PLAN[0], SERVER.corner, SERVER.faceEnd, ...FLOOR_PLAN.slice(1)],
  },
  overlayY: { mic: 1.62, label: 1.4 },
  // Cửa chính ở góc vát dưới-trái; +Z nội bộ của cửa chỉ vào phòng (đúng như khi dựng MainDoor).
  entrance: { x: ENTRANCE.x, z: ENTRANCE.z, rotationY: ENTRANCE.rotationY },
  // Camera Dahua thật (DH-IPC-HDW2449T-S-LED) gắn gần cửa chính. Giải 20/10/2026 từ ảnh thật: bàn
  // lục giác phải phải ra lục giác đều + tường cửa kính ⟂ tường TV phải ⇒ ra góc cúi, độ nghiêng, góc
  // nhìn và độ méo ống kính; sau đó bàn ghế/xe TV được đặt lại "chép" theo ảnh. fov là góc nhìn DỌC.
  // Có kết quả căn lưu trong DB (Room.camera_calib) thì dùng cái đó thay cho số này.
  realCamera: {
    position: [-6.613, 2.75, 4.423],
    target: [-3.5097, 0.9508, 0.9394],
    up: [0.2727, 0.9321, -0.2384],
    fov: 51.35,
    k1: -0.2304,
  },
  // Màn hình tương tác trên xe đẩy trước phòng server — chiếu camera thật / lưới người dự
  tvScreen: DISPLAY_SCREEN,
};
