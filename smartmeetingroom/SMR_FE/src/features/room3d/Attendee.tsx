import { useFrame } from "@react-three/fiber";
import { type MutableRefObject, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { useBatchedMeshes } from "./batching";
import { sceneIsTalking, sceneReaderOf, sceneSpeakerAt } from "./readingStore";
import { rideTablet, tabletGrip, tabletHand, tabletProgress, tabletSwing } from "./WritingTablet";
import { PALETTE } from "./roomSpec";

/**
 * Người dự họp dáng MA-NƠ-CANH ĐỘI TÓC: thân trắng trơn, đầu hình quả trứng với mặt tối giản (mắt hạt
 * huyền biết chớp, lông mày, mũi, tai — không vẽ miệng), tóc nam cắt ngắn, tay chân là ống thuôn bo tròn
 * — ra dáng người thật (tỉ lệ ~1m70 ngồi ghế) mà không vuông vức kiểu Roblox.
 * Cử chỉ khi họp (giơ tay xin phát biểu, khoa tay khi nói, quay đầu nhìn người nói...): xem `ActState`.
 *
 * Ai cũng mặc ĐỒNG PHỤC dự họp: sơ mi trắng, cà vạt, áo vest, quần tây, giày da, huy hiệu trường
 * ngực trái. Quần áo là các LỚP VỎ bọc ngoài chính khung người (cùng đường cong, nở thêm vài mm) nên
 * ôm đúng dáng. Chỉ màu vest và cà vạt đổi theo từng người cho đỡ đơn điệu.
 *
 * Hệ toạ độ nội bộ: gốc ở chân ghế trên sàn, người nhìn về -Z, nên "bên trái của người đó" là -X.
 * Hình học và vật liệu dùng CHUNG cho mọi người (cache cấp module) — 19 người không phải 19 bản sao.
 *
 * Tay chân là KHUNG XƯƠNG có khớp (hông → gối, vai → khuỷu): bình thường đứng yên ở tư thế ngồi,
 * truyền `motion` thì nội suy sang dáng đứng/bước đi — dùng cho cảnh người mới điểm danh đi từ cửa
 * vào ghế (xem `arrival/WalkingAttendee`).
 */

/**
 * Huy hiệu Trường Đại học Bình Dương đeo ngực trái: dán ĐÚNG ảnh logo của trường (`public/bdu-logo-3d.png`,
 * cũng là logo treo trên tường phòng ISRC) — không vẽ lại. Nạp MỘT LẦN rồi dùng chung cho mọi avatar.
 * Phần ngoài viền cánh hoa trong ảnh là trong suốt, nên huy hiệu có đúng mép lượn sóng như logo thật.
 */
const BADGE_URL = `${import.meta.env.BASE_URL}bdu-logo-3d.png`;
let badgeTexture: THREE.Texture | undefined;
function getBadgeTexture(): THREE.Texture {
  if (badgeTexture) return badgeTexture;
  badgeTexture = new THREE.TextureLoader().load(BADGE_URL);
  badgeTexture.colorSpace = THREE.SRGBColorSpace;
  badgeTexture.anisotropy = 8;
  return badgeTexture;
}

/** Màu cà vạt thường gặp nhất: xanh navy, đỏ đô, đỏ tươi, xám than, xanh rêu, tím mận, vàng đồng. */
const TIE_COLORS = ["#1f3566", "#7d1b23", "#a8252c", "#3b4049", "#2d5243", "#4c2a52", "#9a7320"];
type TiePattern = "solid" | "stripe" | "dot" | "grid";
const TIE_PATTERNS: TiePattern[] = ["solid", "stripe", "stripe", "dot", "grid"];

/** Mỗi lần mở trang lại cho ra bộ đồ + cà vạt khác, nhưng trong một phiên thì mỗi người giữ nguyên một bộ. */
const TIE_SESSION_SALT = Math.floor(Math.random() * 100000);

function hashString(v: string) {
  let h = 2166136261;
  for (let i = 0; i < v.length; i += 1) {
    h ^= v.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/** Vải cà vạt: nền trơn + hoạ tiết kẻ chéo / chấm bi / caro. Cache theo tổ hợp màu+hoạ tiết. */
const tieTextures = new Map<string, THREE.CanvasTexture | null>();
function getTieTexture(color: string, pattern: TiePattern): THREE.CanvasTexture | null {
  const key = `${color}|${pattern}`;
  const cached = tieTextures.get(key);
  if (cached !== undefined) return cached;

  const w = 96;
  const h = 288;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    tieTextures.set(key, null);
    return null;
  }

  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);

  if (pattern === "stripe") {
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.lineWidth = 7;
    for (let i = -h; i < w + h; i += 34) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + h, h);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(0,0,0,0.3)";
    ctx.lineWidth = 3;
    for (let i = -h + 17; i < w + h; i += 34) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + h, h);
      ctx.stroke();
    }
  } else if (pattern === "dot") {
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    for (let y = 14; y < h; y += 28) {
      for (let x = 14 + ((y / 28) % 2) * 14; x < w; x += 28) {
        ctx.beginPath();
        ctx.arc(x, y, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (pattern === "grid") {
    ctx.strokeStyle = "rgba(255,255,255,0.28)";
    ctx.lineWidth = 2.5;
    for (let x = 12; x < w; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 12; y < h; y += 24) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  tieTextures.set(key, texture);
  return texture;
}


// =====================================================================================
// Khung người
// =====================================================================================

/** Màu thân ma-nơ-canh: trắng ngà, hơi bóng như nhựa sơn mờ. */
const MANNEQUIN = "#f1efe9";

/** Đáy hông (chỗ chạm mặt ghế) — mọi độ cao trên thân tính tương đối từ đây. */
const BASE_Y = 0.56;
/** Thân lùi ra sau gốc ghế một chút cho lưng gần tựa ghế. */
const TORSO_Z = 0.02;
/** Thân là khối tròn xoay bị ÉP DẸT theo chiều trước-sau: dày bằng 0,68 lần rộng. */
const DEPTH = 0.68;

/** Mặt cắt nửa thân (bán kính, độ cao tương đối): hông → eo → ngực → vai → chân cổ. */
const TORSO_PROFILE: [number, number][] = [
  [0.0, -0.03],
  [0.09, -0.024],
  [0.14, 0.0],
  [0.148, 0.05],
  [0.142, 0.1],
  [0.128, 0.17],
  [0.133, 0.24],
  [0.146, 0.32],
  [0.152, 0.38],
  [0.151, 0.405],
  // vai tròn, dốc xuống từ cổ (không vuông góc — vuông thì nhìn vai u, "vâm")
  [0.143, 0.437],
  [0.128, 0.464],
  [0.103, 0.487],
  [0.064, 0.506],
  [0.048, 0.52],
];

/** Đường cong mặt cắt đã làm mượt (spline) rồi lấy mẫu dày — dùng cho cả thân lẫn mọi lớp áo. */
const PROFILE: THREE.Vector2[] = new THREE.SplineCurve(
  TORSO_PROFILE.map(([r, y]) => new THREE.Vector2(r, y)),
).getPoints(64);

/** Bán kính thân ở độ cao tương đối `y`. */
function radiusAt(y: number) {
  if (y <= PROFILE[0].y) return PROFILE[0].x;
  for (let i = 1; i < PROFILE.length; i += 1) {
    const a = PROFILE[i - 1];
    const b = PROFILE[i];
    if (y <= b.y) return a.x + ((b.x - a.x) * (y - a.y)) / Math.max(1e-6, b.y - a.y);
  }
  return PROFILE[PROFILE.length - 1].x;
}

/**
 * Điểm trên mặt thân (đã nở thêm `dr`) ở độ cao tương đối `y`, góc `phi` quanh trục đứng.
 * Quy ước giống LatheGeometry: x = r·sinφ, z = r·cosφ — phía TRƯỚC NGỰC (-Z) là φ = π.
 */
function surfacePoint(y: number, phi: number, dr: number) {
  const r = radiusAt(y) + dr;
  return new THREE.Vector3(r * Math.sin(phi), BASE_Y + y, TORSO_Z + DEPTH * r * Math.cos(phi));
}

/** Góc φ (gần mặt trước) ứng với vị trí ngang `x` trên mặt thân. */
function phiForX(y: number, x: number, dr: number) {
  const r = radiusAt(y) + dr;
  return Math.PI - Math.asin(THREE.MathUtils.clamp(x / r, -1, 1));
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const AXIS_Y = v(0, 1, 0);
const AXIS_Z = v(0, 0, 1);

/** Khớp tay chân cho mỗi bên (s = +1 bên phải người đó, −1 bên trái). Tư thế ngồi họp: khuỷu
 *  khép sát sườn, hai cẳng tay chụm vào nhau, bàn tay đan hờ trước bụng — không phụ thuộc mép bàn
 *  xa hay gần (mỗi phòng một kiểu bàn) mà nhìn vẫn tự nhiên. */
function buildSide(s: 1 | -1) {
  // khớp vai nằm TRONG vai (thấp hơn mặt trên vai ~4 cm) — đặt sát mép trên thì độn vai nhô thành u
  const shoulder = v(0.15 * s, 0.962, 0.025);
  const elbow = v(0.2 * s, 0.745, -0.035);
  const wrist = v(0.085 * s, 0.775, -0.29);
  const forearmDir = wrist.clone().sub(elbow).normalize();
  // Lòng bàn tay úp xuống và nghiêng vào trong, hai bàn tay gần chạm nhau.
  const handQ = new THREE.Quaternion()
    .setFromUnitVectors(AXIS_Z, forearmDir.clone().negate())
    .multiply(new THREE.Quaternion().setFromAxisAngle(AXIS_Z, s * 0.55));
  const inward = v(-s, 0, 0);
  const thumbA = wrist.clone().addScaledVector(forearmDir, 0.025).addScaledVector(inward, 0.028);
  const hip = v(0.08 * s, 0.6, 0.0);
  const knee = v(0.095 * s, 0.585, -0.43);
  const ankle = v(0.095 * s, 0.115, -0.45);
  return {
    s,
    shoulder,
    elbow,
    wrist,
    hand: wrist.clone().addScaledVector(forearmDir, 0.07),
    handQ,
    thumbA,
    thumbB: thumbA.clone().addScaledVector(forearmDir, 0.05).addScaledVector(inward, 0.012),
    /** Tay vest ngắn hơn sơ mi một chút để lộ măng-sét. */
    layerCuff: elbow.clone().lerp(wrist, 0.9),
    hip,
    knee,
    hem: ankle.clone().add(v(0, 0.012, 0)),
    foot: v(0.095 * s, 0.045, -0.5),
  };
}
const SIDES = [buildSide(1), buildSide(-1)];

/**
 * Khung xương cho mỗi bên. Mỗi đoạn xương là một group đặt ở khớp, xoay sao cho trục −Y nội bộ chỉ
 * dọc theo đoạn đó; đoạn con gắn ở (0, −dài, 0). Góc tư thế NGỒI lấy đúng từ các khớp ở trên nên
 * người ngồi yên trông y như trước; mọi thứ gắn vào bàn tay/bàn chân quy về toạ độ nội bộ của xương.
 */
const DOWN = v(0, -1, 0);
const AXIS_X = v(1, 0, 0);
const ORIGIN = v(0, 0, 0);
const boneQ = (from: THREE.Vector3, to: THREE.Vector3) =>
  new THREE.Quaternion().setFromUnitVectors(DOWN, to.clone().sub(from).normalize());
const toBone = (p: THREE.Vector3, pivot: THREE.Vector3, q: THREE.Quaternion) =>
  p.clone().sub(pivot).applyQuaternion(q.clone().invert());

function buildRig(sd: ReturnType<typeof buildSide>) {
  const thighQ = boneQ(sd.hip, sd.knee);
  const shinQ = boneQ(sd.knee, sd.hem);
  const upperQ = boneQ(sd.shoulder, sd.elbow);
  const foreQ = boneQ(sd.elbow, sd.wrist);
  const thighLen = sd.hip.distanceTo(sd.knee);
  const shinLen = sd.knee.distanceTo(sd.hem);
  const upperLen = sd.shoulder.distanceTo(sd.elbow);
  const foreLen = sd.elbow.distanceTo(sd.wrist);
  return {
    s: sd.s,
    thighQ,
    shinQ,
    upperQ,
    foreQ,
    shinLocalQ: thighQ.clone().invert().multiply(shinQ),
    foreLocalQ: upperQ.clone().invert().multiply(foreQ),
    thighEnd: v(0, -thighLen, 0),
    shinEnd: v(0, -shinLen, 0),
    upperEnd: v(0, -upperLen, 0),
    foreEnd: v(0, -foreLen, 0),
    cuffEnd: v(0, -foreLen * 0.9, 0),
    foot: toBone(sd.foot, sd.knee, shinQ),
    footQ: shinQ.clone().invert(),
    /** Cổ chân (tất) nối từ gấu quần xuống lòng giày — không có thì hở một khoảng, nhìn như chân cụt. */
    sockEnd: v(0, -shinLen - 0.08, 0),
    /** Gót giày nằm ngay dưới cổ chân; mũi giày (`foot`) chĩa ra trước. */
    heel: toBone(v(sd.foot.x, 0.042, sd.hem.z + 0.02), sd.knee, shinQ),
    hand: toBone(sd.hand, sd.elbow, foreQ),
    handQ: foreQ.clone().invert().multiply(sd.handQ),
    thumbA: toBone(sd.thumbA, sd.elbow, foreQ),
    thumbB: toBone(sd.thumbB, sd.elbow, foreQ),
  };
}
export const RIG = SIDES.map(buildRig);

/** Đứng thẳng thì hông cao hơn lúc ngồi bao nhiêu: ống quần + đùi dựng đứng, chân giày chạm sàn. */
const STAND_LIFT = SIDES[0].hem.y + SIDES[0].knee.distanceTo(SIDES[0].hem) + SIDES[0].hip.distanceTo(SIDES[0].knee) - SIDES[0].hip.y;

/** Trạng thái chuyển động, người điều khiển ghi vào mỗi khung hình. */
export interface AttendeeMotion {
  /** 0 = ngồi hẳn, 1 = đứng thẳng. */
  stand: number;
  /** 0 = đứng yên, 1 = sải bước đều. */
  walk: number;
  /** Pha bước chân (rad), tăng theo quãng đường đã đi. */
  phase: number;
}

// Quaternion tạm dùng lại mỗi khung hình. Đích và nguồn của slerpQuaternions PHẢI là hai biến khác
// nhau: nó copy nguồn thứ nhất vào đích trước rồi mới nội suy, trùng biến là mất luôn dáng đứng.
const standThigh = new THREE.Quaternion();
const standShin = new THREE.Quaternion();
const standUpper = new THREE.Quaternion();
const standFore = new THREE.Quaternion();
const outA = new THREE.Quaternion();
const outB = new THREE.Quaternion();
const tmp = new THREE.Quaternion();

const tmp2 = new THREE.Quaternion();
const tmp3 = new THREE.Quaternion();

export interface RigRefs {
  body: THREE.Group | null;
  thigh: (THREE.Group | null)[];
  shin: (THREE.Group | null)[];
  upper: (THREE.Group | null)[];
  fore: (THREE.Group | null)[];
  /** Thân trên (xoay quanh hông): nghiêng người, thở, xoay theo hướng nhìn. */
  spine?: THREE.Object3D | null;
  /** Cổ (xoay quanh chân cổ): quay đầu, cúi, gật. */
  neck?: THREE.Object3D | null;
  /** Hai mắt: co theo trục đứng là chớp mắt. */
  eyes?: THREE.Object3D | null;
}

/** Ngồi yên — dùng khi người không có `motion` riêng (ngồi sẵn trên ghế). */
export const SEATED: AttendeeMotion = { stand: 0, walk: 0, phase: 0 };

/** Quaternion xoay cặp (a1, a2) sang (b1, b2): a1 → b1 đúng hẳn, a2 → b2 gần nhất có thể. */
function alignQ(a1: THREE.Vector3, a2: THREE.Vector3, b1: THREE.Vector3, b2: THREE.Vector3) {
  const basis = (p: THREE.Vector3, q: THREE.Vector3) => {
    const x = p.clone().normalize();
    const z = x.clone().cross(q).normalize();
    const y = z.clone().cross(x);
    return new THREE.Matrix4().makeBasis(x, y, z);
  };
  const m = basis(b1, b2).multiply(basis(a1, a2).transpose());
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

/** Dáng GIƠ TAY PHẢI xin phát biểu: bắp tay chếch lên trước-ra ngoài, cẳng tay dựng đứng, lòng bàn
 *  tay hướng về phía trước (mu bàn tay quay về phía người giơ). Tính trong hệ toạ độ thân trên. */
const RAISE_UPPER = new THREE.Quaternion().setFromUnitVectors(DOWN, v(0.3, 0.86, -0.24).normalize());
const RAISE_FORE = alignQ(
  DOWN,
  v(0, 1, 0).applyQuaternion(RIG[0].handQ),
  v(-0.07, 1, -0.13).normalize(),
  v(0, 0, 1),
);

/** Tần số / biên độ ngẫu nhiên nhỏ — mỗi người một nhịp, không ai cử động đồng loạt như robot. */
function rng(seed: string) {
  let s = hashString(`${seed}|act`) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Mặt bàn trước người ngồi (hệ toạ độ của người, mặt hướng −Z): `y` độ cao mặt bàn, `z` chỗ đặt sấp giấy,
 *  `edge` khoảng cách từ tâm ghế tới mép bàn. `x` có khi sấp giấy nằm hẳn BÊN PHẢI người ngồi → chỉ tay
 *  phải với lấy, tay trái đỡ khi giấy đã về
 *  trước mặt. */
export interface DeskSpot {
  y: number;
  z: number;
  edge: number;
  x?: number;
}

/**
 * Cử chỉ khi ngồi họp, chạy mỗi khung hình:
 *  - chớp mắt mỗi 2–6 giây (thỉnh thoảng chớp đúp);
 *  - đang CHỜ phát biểu: giơ tay phải, tay đung đưa nhẹ, người hơi nhổm về trước;
 *  - đang PHÁT BIỂU: hai tay khoa nhẹ theo lời nói, đầu đảo nhìn quanh bàn, gật nhẹ theo nhịp;
 *  - có người phát biểu: quay đầu (và xoay người nếu cần) nhìn về phía người đó, thỉnh thoảng gật đầu;
 *  - không ai phát biểu: liếc quanh, có lúc cúi xuống xem tài liệu;
 *  - đang CẦM TÀI LIỆU (màn Trong cuộc họp): nghiêng người với lấy tập giấy trên bàn, nâng lên đọc, lật tới /
 *    lật lui theo trang người đó đang xem; "nhìn quanh" thì hạ tập giấy xuống, ngẩng lên; xong thì đặt lại;
 *  - lúc nào cũng thở nhẹ (ngực nhấp nhô rất ít).
 */
export class ActState {
  t = 0;
  raise = 0;
  talk = 0;
  /** 0..1 — tiến trình cầm tài liệu: 0 = nằm trên sấp giấy, 1 = đang cầm trước mặt (đi đều theo thời gian). */
  hold = 0;
  /** `hold` đã làm mượt — dùng cho dáng tay / vị trí tập giấy. */
  read = 0;
  /** 0..1 — đang với tay lấy / đặt tài liệu (cao nhất giữa chừng): nghiêng người về phía bàn. */
  reach = 0;
  /** 0..1 — đang hạ tài liệu xuống nhìn quanh phòng. */
  peek = 0;
  /** 0..1 — tay phải đang kéo / đẩy bàn viết của ghế (WritingTablet); `pullSide` = phần bàn còn ở bên hông. */
  pull = 0;
  pullSide = 0;
  /** Lật trang: +1 tới, −1 lui, lúc bắt đầu lật (giây). */
  flipDir = 0;
  flipAt = -10;
  private lastPage = 0;
  /** 0..1 — mức hai bàn tay bám theo tập giấy (IK): 0 = tư thế thường, 1 = nắm đúng hai góc mép dưới. */
  ik = 0;
  /** Như `ik`, riêng tay trái — khác `ik` khi sấp giấy nằm bên hông phải. */
  ikLeft = 0;
  /** Tư thế tập giấy đang cầm + chỗ đặt lòng bàn tay (phải, trái) — hệ toạ độ người ngồi, tính mỗi khung hình. */
  readonly docPos = new THREE.Vector3();
  readonly docQuat = new THREE.Quaternion();
  readonly grip = [new THREE.Vector3(), new THREE.Vector3()];
  /** Khối dựng tập giấy đang cầm + tờ đang lật (DeskDocs gắn vào) — đặt tư thế ngay sau khi tính dáng tay. */
  readonly docs: { root: THREE.Object3D | null; held: THREE.Object3D | null; leaf: THREE.Object3D | null } = {
    root: null,
    held: null,
    leaf: null,
  };
  lean = 0;
  yaw = 0;
  pitch = 0;
  spineYaw = 0;
  /** Xoay cả người trên ghế (hông + chân) — chỉ khi người cần nhìn ở hẳn bên hông / sau lưng. */
  bodyYaw = 0;
  /** Mặt bàn trước người ngồi (null = không có bàn, vd đang đi vào phòng) — khi xoay người thì đặt tay lên đó. */
  desk: DeskSpot | null = null;
  blink = 0;
  readonly phase: number;
  private rnd: () => number;
  private nextBlink: number;
  private blinkAt = -1;
  private blinkAgain = false;
  private nextGlance = 0;
  private glanceYaw = 0;
  private glancePitch = 0;
  private nextNod: number;
  private nodAt = -1;

  constructor(seed: string) {
    this.rnd = rng(seed);
    this.phase = this.rnd() * Math.PI * 2;
    this.nextBlink = 0.5 + this.rnd() * 3;
    this.nextNod = 2 + this.rnd() * 6;
    this.nextGlance = this.rnd() * 2;
  }

  step(
    dtRaw: number,
    speaking: boolean,
    handRaised: boolean,
    lookAt: readonly [number, number] | null | undefined,
    position: readonly [number, number, number],
    rotationY: number,
    reading = false,
    peeking = false,
    page = 1,
  ) {
    const dt = Math.min(dtRaw, 0.1);
    const t = (this.t += dt);
    const ease = (cur: number, target: number, rate: number) => cur + (target - cur) * Math.min(1, dt * rate);

    this.talk = ease(this.talk, speaking ? 1 : 0, 3);
    this.raise = ease(this.raise, handRaised && !speaking ? 1 : 0, 3.5);
    // Cầm / đặt tài liệu: đi đều trong HOLD_SECONDS. Lấy lên: nghiêng tới với tay (với xa nhất ở ~1/3 quãng),
    // tay chạm sấp giấy rồi tờ trên cùng mới rời sấp, theo tay về trước mặt. Đặt xuống: chạy ngược lại y vậy.
    const want = reading ? 1 : 0;
    this.hold += Math.sign(want - this.hold) * Math.min(Math.abs(want - this.hold), dt / HOLD_SECONDS);
    const k = THREE.MathUtils.clamp((this.hold - 0.3) / 0.7, 0, 1);
    const h = k * k * (3 - 2 * k);
    this.read = h;
    this.reach = Math.sin(Math.PI * this.hold ** 0.66) ** 2;
    this.peek = ease(this.peek, reading && peeking ? 1 : 0, 3);
    // Lật trang theo trang người đó đang xem: trang tăng → lật tới, giảm → lật lui.
    if (reading) {
      if (this.lastPage && page !== this.lastPage && h > 0.85 && t - this.flipAt > 0.25) {
        this.flipDir = page > this.lastPage ? 1 : -1;
        this.flipAt = t;
      }
      this.lastPage = page;
    } else {
      this.lastPage = 0;
    }
    const holding = h * (1 - this.peek);
    // với sang bên hông phải (giấy cạnh bàn phím, bàn viết của ghế)
    const paperAside = this.desk?.x != null;
    const toSide = Math.max(paperAside ? this.reach : 0, this.pull * this.pullSide);
    this.lean = ease(
      this.lean,
      (speaking ? 0.07 : handRaised ? 0.05 : 0.04 * holding) + (paperAside ? 0.08 : 0.22) * this.reach + 0.08 * this.pull,
      4,
    );

    // ---- chớp mắt ----
    if (this.blinkAt < 0 && t >= this.nextBlink) this.blinkAt = t;
    if (this.blinkAt >= 0) {
      const k = (t - this.blinkAt) / 0.15;
      if (k >= 1) {
        this.blink = 0;
        this.blinkAt = -1;
        if (!this.blinkAgain && this.rnd() < 0.2) {
          this.blinkAgain = true;
          this.nextBlink = t + 0.1;
        } else {
          this.blinkAgain = false;
          this.nextBlink = t + 2 + this.rnd() * 4;
        }
      } else {
        this.blink = Math.sin(Math.PI * k);
      }
    }

    // ---- hướng nhìn ----
    let yaw = 0;
    let pitch = 0;
    let spineYaw = 0;
    let bodyYaw = 0;
    if (speaking) {
      yaw = 0.45 * Math.sin(t * 0.33 + this.phase) + 0.12 * Math.sin(t * 0.9);
      pitch = 0.02 + 0.035 * Math.sin(t * 3.1 + this.phase);
    } else if (lookAt) {
      const dx = lookAt[0] - position[0];
      const dz = lookAt[1] - position[2];
      const c = Math.cos(rotationY);
      const s = Math.sin(rotationY);
      const want = Math.atan2(-(dx * c - dz * s), -(dx * s + dz * c));
      // Như người thật: người nói ở trước mặt thì chỉ quay đầu (thân theo một ít); ở hẳn bên hông / sau lưng thì
      // xoay người trên ghế, vặn thân rồi ngoái đầu qua vai. Tối đa ~26° + 31° + 69° ≈ 126° — ngồi sau lưng thẳng
      // tắp thì ngoái nhìn qua vai chứ không quay ngược hẳn ra sau.
      const side = Math.sign(want);
      bodyYaw = side * THREE.MathUtils.clamp((Math.abs(want) - 0.9) * 0.5, 0, 0.45);
      const rest = want - bodyYaw;
      spineYaw = THREE.MathUtils.clamp(rest * 0.35, -0.55, 0.55);
      yaw = THREE.MathUtils.clamp(rest - spineYaw, -1.2, 1.2);
      pitch = 0.05;
      if (this.nodAt < 0 && t >= this.nextNod) this.nodAt = t;
    } else {
      if (t >= this.nextGlance) {
        const r = this.rnd();
        this.glanceYaw = r < 0.35 ? 0 : (this.rnd() - 0.5) * 1.2;
        this.glancePitch = this.rnd() < 0.3 ? 0.24 : -0.03 + this.rnd() * 0.08;
        this.nextGlance = t + 2.5 + this.rnd() * 5;
      }
      yaw = this.glanceYaw;
      pitch = this.glancePitch;
    }
    if (handRaised && !speaking) pitch -= 0.04;
    // gật đầu (hai nhịp) khi đang nghe
    if (this.nodAt >= 0) {
      const k = (t - this.nodAt) / 0.9;
      if (k >= 1) {
        this.nodAt = -1;
        this.nextNod = t + 4 + this.rnd() * 8;
      } else {
        pitch += 0.12 * Math.sin(Math.PI * 2 * k) ** 2;
      }
    }
    // Đang đọc: nhìn xuống trang giấy (thôi liếc quanh / quay theo người nói). Lúc với lấy / đặt tài liệu thì
    // nhìn xuống bàn. "Nhìn quanh" thì ngẩng lên, liếc quanh như bình thường.
    const r = h * (1 - this.peek);
    if (r > 0.01) {
      yaw *= 1 - r;
      spineYaw *= 1 - r;
      bodyYaw *= 1 - r;
      pitch = pitch * (1 - r) + r * (0.32 + 0.03 * Math.sin(t * 0.7 + this.phase));
    }
    pitch += 0.3 * Math.max(this.reach, this.pull);
    if (toSide > 0) {
      // giấy ở bên hông phải: ngoái đầu, hơi vặn người sang đó khi lấy / đặt
      yaw = THREE.MathUtils.lerp(yaw, -0.75, toSide);
      spineYaw = THREE.MathUtils.lerp(spineYaw, -0.22, toSide);
      bodyYaw *= 1 - toSide;
    }
    this.yaw = ease(this.yaw, yaw, 3);
    this.pitch = ease(this.pitch, pitch, 5);
    // đầu quay trước, thân theo sau, cả người xoay trên ghế chậm nhất
    this.spineYaw = ease(this.spineYaw, spineYaw, 2);
    this.bodyYaw = ease(this.bodyYaw, bodyYaw, 1.4);
  }
}

/** Đặt dáng cho cả người từ `m`: đứng/ngồi nội suy bằng slerp giữa góc ngồi và góc bước đi; `a`
 *  (nếu có) thêm cử chỉ ngồi họp — giơ tay, khoa tay, quay đầu, chớp mắt, thở. */
export function applyMotion(refs: RigRefs, m: AttendeeMotion, a?: ActState) {
  const bodyY = m.stand * STAND_LIFT + m.walk * 0.014 * Math.abs(Math.cos(m.phase));
  const t = a?.t ?? 0;
  // đang đứng/đi thì thôi khoa tay, giơ tay, nhìn ngang ngó dọc
  const sit = 1 - m.stand;
  const swivel = (a?.bodyYaw ?? 0) * sit;
  if (refs.body) {
    refs.body.position.y = bodyY;
    refs.body.rotation.y = swivel;
  }
  // đang cầm tài liệu thì khoa tay ít lại
  const talk = (a?.talk ?? 0) * sit * (1 - 0.7 * (a?.read ?? 0));
  const raise = (a?.raise ?? 0) * sit;
  const breathe = a ? 0.012 * Math.sin(a.t * 1.45 + a.phase) : 0;
  // Đang lấy / cầm / đặt tài liệu: hai bàn tay bám đúng điểm nắm trên tập giấy (IK trong hệ toạ độ thân trên,
  // nên cần góc nghiêng người của khung hình này trước khi tính tay).
  const grabs = [(a?.ik ?? 0) * sit, (a?.ikLeft ?? 0) * sit];
  // Quay người nhìn người nói: hai cẳng tay đang khoanh hờ trước bụng sẽ chìa ra ngoài mép bàn, treo lơ lửng →
  // xoay càng nhiều càng ĐẶT HAI BÀN TAY LÊN MẶT BÀN, trượt theo người một nửa góc xoay (bàn không xoay theo ghế).
  // Không có bàn (đang đi vào phòng) thì úp lên đùi.
  const turnYaw = a ? swivel + a.spineYaw * sit : 0;
  const lapK = THREE.MathUtils.clamp((Math.abs(swivel) + Math.abs(turnYaw - swivel) - 0.12) / 0.33, 0, 1);
  const lap = lapK * lapK * (3 - 2 * lapK) * sit;
  if (a && (grabs[0] > 0.001 || lap > 0.001)) {
    spineInv.setFromEuler(spineEuler.set(-(a.lean * sit + breathe), a.spineYaw * sit, 0)).invert();
    spineP.set(SPINE_PIVOT[0], SPINE_PIVOT[1], SPINE_PIVOT[2]);
  }
  RIG.forEach((r, i) => {
    const ph = m.phase + (i === 0 ? 0 : Math.PI);
    const w = m.walk;
    // Chân: đùi lắc trước-sau, gối chỉ co khi chân đang đưa lên trước (pha cos > 0).
    const pitch = 0.42 * w * Math.sin(ph);
    const bend = w * (0.08 + 0.62 * Math.max(0, Math.cos(ph)));
    standThigh.setFromAxisAngle(AXIS_X, pitch);
    standShin.setFromAxisAngle(AXIS_X, pitch - bend);
    outA.slerpQuaternions(r.thighQ, standThigh, m.stand);
    outB.slerpQuaternions(r.shinQ, standShin, m.stand);
    refs.thigh[i]?.quaternion.copy(outA);
    refs.shin[i]?.quaternion.copy(outA.invert().multiply(outB));
    // Tay: buông dọc người, hơi dang ra; vung ngược chiều chân cùng bên, khuỷu co nhẹ.
    const arm = -0.36 * w * Math.sin(ph);
    standUpper.setFromAxisAngle(AXIS_X, arm).multiply(tmp.setFromAxisAngle(AXIS_Z, r.s * 0.09));
    standFore.setFromAxisAngle(AXIS_X, arm + 0.22 + 0.18 * w).multiply(tmp.setFromAxisAngle(AXIS_Z, r.s * 0.05));
    outA.slerpQuaternions(r.upperQ, standUpper, m.stand);
    outB.slerpQuaternions(r.foreQ, standFore, m.stand);
    // Khoa tay khi nói: khuỷu đưa ra trước một chút, cẳng tay nâng lên và mở sang hai bên theo nhịp.
    if (talk > 0.001) {
      const g = t * (2 + i * 0.45) + (a?.phase ?? 0) + i * 1.7;
      outA.premultiply(tmp.setFromAxisAngle(AXIS_X, talk * (0.1 + 0.06 * Math.sin(g * 0.7))));
      tmp2.setFromAxisAngle(AXIS_Y, -r.s * talk * (0.3 + 0.2 * Math.sin(g * 0.8 + 1)));
      tmp.setFromAxisAngle(AXIS_X, talk * (0.3 + 0.22 * Math.sin(g)));
      outB.premultiply(tmp2).premultiply(tmp);
    }
    // Giơ tay phải xin phát biểu, bàn tay đung đưa nhẹ.
    if (i === 0 && raise > 0.001) {
      outA.slerp(RAISE_UPPER, raise);
      tmp3.copy(RAISE_FORE).premultiply(tmp.setFromAxisAngle(AXIS_Z, 0.08 * Math.sin(t * 2.6)));
      outB.slerp(tmp3, raise);
    }
    // Đặt tay lên mặt bàn (hoặc đùi) khi đang quay người (tay phải đang giơ xin phát biểu thì để yên)
    const lw = lap * (1 - grabs[i]) * (i === 0 ? 1 - raise : 1);
    if (a && lw > 0.001) {
      restGoal(i, a.desk, swivel, bodyY, turnYaw);
      reachHand(i, ikGoal, lw, a.desk ? TABLE_ARC : 0);
    }
    // Cầm tài liệu (tay phải đang giơ xin phát biểu thì chỉ tay trái cầm)
    const gw = i === 0 ? grabs[0] * (1 - raise) : grabs[1];
    if (a && gw > 0.001) {
      ikGoal.copy(a.grip[i]);
      ikGoal.y -= bodyY;
      if (swivel) ikGoal.applyAxisAngle(AXIS_Y, -swivel);
      ikGoal.sub(spineP).applyQuaternion(spineInv).add(spineP);
      reachHand(i, ikGoal, gw);
    }
    refs.upper[i]?.quaternion.copy(outA);
    refs.fore[i]?.quaternion.copy(outA.invert().multiply(outB));
  });
  if (!a) return;
  // xoay X âm = ngả về trước (người nhìn về −Z)
  refs.spine?.rotation.set(-(a.lean * sit + breathe), a.spineYaw * sit, 0);
  const look = 1 - 0.8 * m.stand;
  refs.neck?.rotation.set(-a.pitch * look - breathe * 0.5, a.yaw * look, 0);
  refs.eyes?.scale.set(1, 1 - 0.9 * a.blink, 1);
}

// ---- Hai tay bám tập giấy (IK hai đoạn: vai → khuỷu → giữa lòng bàn tay) ----
/** Độ dài bắp tay và khuỷu → giữa lòng bàn tay (bàn tay nằm trên trục cẳng tay, xem buildSide). */
const ARM_LEN = SIDES.map((sd) => ({ upper: sd.shoulder.distanceTo(sd.elbow), hand: sd.elbow.distanceTo(sd.hand) }));
/** Khi cầm giấy, khuỷu chĩa ra ngoài và xuống dưới (hệ toạ độ thân trên). */
const ELBOW_POLE = SIDES.map((sd) => v(sd.s * 0.45, -0.85, 0.12).normalize());
/** Bàn tay đi từ chỗ đang để tới tập giấy theo đường vòng lên cao chừng này (m) — khỏi quét qua mép bàn. */
const IK_ARC = 0.09;
/** Chỗ úp lòng bàn tay trên đùi (hệ toạ độ thân dưới): mặt trên đùi, quá giữa đùi về phía gối — gần hông quá thì
 *  cẳng tay chúi dốc, bàn tay (gắn cứng theo cẳng tay) dựng đứng như đang lơ lửng; ra phía gối thì cẳng tay gần
 *  nằm ngang, lòng bàn tay úp lên đùi. */
const LAP = SIDES.map((sd) => v(sd.s * 0.095, 0.7, -0.33));
/** Bàn tay trên mặt bàn khi xoay người: lòng bàn tay cao hơn mặt bàn bấy nhiêu (bằng dáng ngồi thường ở ISRC — cổ
 *  tay chạm mặt bàn), nằm vào trong mép bàn ít nhất bấy nhiêu, và trượt theo người bấy nhiêu phần góc xoay. */
const PALM_LIFT = 0.032;
const TABLE_IN = 0.06;
const TABLE_FOLLOW = 0.5;
/** Lúc chuyển từ dáng thường lên mặt bàn, bàn tay vòng lên chừng này (m) — khỏi quét qua mép bàn (bàn A1 mép xa
 *  hơn chỗ để tay thường). */
const TABLE_ARC = 0.05;
/** Tay không với tới mặt bàn (xoay người nhiều mà bàn xa — tay phía sau lưng) thì hạ xuống đùi, nhưng lùi khỏi gầm
 *  bàn ít nhất bấy nhiêu so với mép bàn. */
const LAP_CLEAR = 0.05;
const ARM_REACH = ARM_LEN.map((l) => l.upper + l.hand);
const restTable = new THREE.Vector3();
const restLap = new THREE.Vector3();
const restShoulder = new THREE.Vector3();
const spineFwd = new THREE.Quaternion();
/** Kéo chỗ đặt tay vào trong tầm với bấy nhiêu phần sải tay (duỗi thẳng hết trông cứng đơ). */
const REST_REACH = 0.86;

/** Hệ toạ độ GHẾ (bàn đứng yên) → hệ toạ độ thân trên (đã trừ xoay ghế, nghiêng / vặn người) — nơi IK tính tay. */
function chairToSpine(p: THREE.Vector3, swivel: number, bodyY: number) {
  p.y -= bodyY;
  if (swivel) p.applyAxisAngle(AXIS_Y, -swivel);
  return p.sub(spineP).applyQuaternion(spineInv).add(spineP);
}

/** Ngược lại chairToSpine: hệ thân trên → hệ ghế. */
function spineToChair(p: THREE.Vector3, swivel: number, bodyY: number) {
  p.sub(spineP).applyQuaternion(spineFwd.copy(spineInv).invert()).add(spineP);
  if (swivel) p.applyAxisAngle(AXIS_Y, swivel);
  p.y += bodyY;
  return p;
}

/**
 * Chỗ đặt lòng bàn tay `i` khi đang xoay người → `ikGoal` (hệ thân trên). Có bàn: chỗ để tay lúc ngồi thẳng, xoay
 * theo một nửa góc người xoay, đẩy lên mặt bàn (vào trong mép bàn) — tay trượt trên mặt bàn chứ không chui xuống gầm.
 * Tay không với tới (vai đã quay ra xa bàn) thì chuyển dần xuống đùi, chỗ đùi nằm ngoài gầm bàn. Không có bàn: đùi.
 */
function restGoal(i: number, desk: DeskSpot | null, swivel: number, bodyY: number, turnYaw: number) {
  if (!desk) {
    ikGoal.copy(LAP[i]).sub(spineP).applyQuaternion(spineInv).add(spineP);
    return;
  }
  const zMax = -(desk.edge + TABLE_IN);
  restTable.copy(SIDES[i].hand).applyAxisAngle(AXIS_Y, TABLE_FOLLOW * turnYaw);
  restTable.z = Math.min(restTable.z, zMax);
  restTable.y = desk.y + PALM_LIFT;
  // Vai đã quay ra xa (tay phía sau khi xoay nhiều): kéo chỗ đặt tay về phía vai — vẫn trên mặt bàn, vào trong mép —
  // cho tới khi với tới, thay vì buông tay xuống đùi.
  spineToChair(restShoulder.copy(SIDES[i].shoulder), swivel, bodyY);
  const dy = restShoulder.y - restTable.y;
  const R2 = (REST_REACH * ARM_REACH[i]) ** 2 - dy * dy;
  if (R2 > 0) {
    const R = Math.sqrt(R2);
    let dx = restTable.x - restShoulder.x;
    let dz = restTable.z - restShoulder.z;
    const d = Math.hypot(dx, dz);
    if (d > R) {
      dx *= R / d;
      dz *= R / d;
    }
    if (restShoulder.z + dz > zMax) {
      // vòng tròn với tới cắt mép trong của mặt bàn: đứng trên đường z = zMax, x gần chỗ cũ nhất
      const back = zMax - restShoulder.z;
      if (back * back < R2) {
        const w = Math.sqrt(R2 - back * back);
        dz = back;
        dx = THREE.MathUtils.clamp(restTable.x - restShoulder.x, -w, w);
      }
    }
    restTable.x = restShoulder.x + dx;
    restTable.z = restShoulder.z + dz;
  }
  chairToSpine(restTable, swivel, bodyY);
  const r = restTable.distanceTo(SIDES[i].shoulder) / ARM_REACH[i];
  const off = THREE.MathUtils.smoothstep(r, 0.9, 1);
  if (off <= 0) {
    ikGoal.copy(restTable);
    return;
  }
  // đùi (xoay theo người) → hệ ghế để lùi ra khỏi gầm bàn → hệ thân trên
  restLap.copy(LAP[i]).applyAxisAngle(AXIS_Y, swivel);
  restLap.y += bodyY;
  restLap.z = Math.max(restLap.z, -(desk.edge - LAP_CLEAR));
  chairToSpine(restLap, swivel, bodyY);
  ikGoal.copy(restTable).lerp(restLap, off);
}
const spineEuler = new THREE.Euler();
const spineInv = new THREE.Quaternion();
const spineP = new THREE.Vector3();
const ikGoal = new THREE.Vector3();
const ikU = new THREE.Vector3();
const ikF = new THREE.Vector3();
const ikE0 = new THREE.Vector3();
const ikT = new THREE.Vector3();
const ikD = new THREE.Vector3();
const ikP = new THREE.Vector3();
const ikE = new THREE.Vector3();
const ikDir = new THREE.Vector3();
const ikQ = new THREE.Quaternion();

/**
 * Đưa giữa lòng bàn tay `i` tới `goal` (hệ toạ độ thân trên) với mức `w`: 0 = giữ nguyên dáng tay đang có
 * (outA/outB), 1 = chạm đúng `goal`. Chỉ xoay THÊM bắp tay và cẳng tay theo hướng mới (giữ độ xoắn sẵn có) nên
 * lúc bắt đầu / kết thúc không bị giật; mặt phẳng gập khuỷu đi dần từ khuỷu hiện tại sang hướng ngoài-xuống.
 */
function reachHand(i: number, goal: THREE.Vector3, w: number, arc = IK_ARC) {
  const S = SIDES[i].shoulder;
  const { upper: Lu, hand: Lh } = ARM_LEN[i];
  ikU.copy(DOWN).applyQuaternion(outA);
  ikF.copy(DOWN).applyQuaternion(outB);
  ikE0.copy(S).addScaledVector(ikU, Lu);
  // chỗ bàn tay đang để (dáng thường) → điểm nắm, vòng lên giữa chừng
  ikT.copy(ikE0).addScaledVector(ikF, Lh).lerp(goal, w);
  ikT.y += arc * Math.sin(Math.PI * w);
  ikD.subVectors(ikT, S);
  const d = THREE.MathUtils.clamp(ikD.length(), Math.abs(Lu - Lh) + 1e-3, Lu + Lh - 1e-3);
  ikD.normalize();
  ikP.subVectors(ikE0, S).normalize().lerp(ELBOW_POLE[i], w);
  ikP.addScaledVector(ikD, -ikP.dot(ikD));
  if (ikP.lengthSq() < 1e-8) ikP.copy(ELBOW_POLE[i]).addScaledVector(ikD, -ELBOW_POLE[i].dot(ikD));
  ikP.normalize();
  const cosA = THREE.MathUtils.clamp((Lu * Lu + d * d - Lh * Lh) / (2 * Lu * d), -1, 1);
  ikE.copy(S).addScaledVector(ikD, Lu * cosA).addScaledVector(ikP, Lu * Math.sqrt(1 - cosA * cosA));
  outA.premultiply(ikQ.setFromUnitVectors(ikU, ikDir.subVectors(ikE, S).normalize()));
  ikT.copy(S).addScaledVector(ikD, d);
  outB.premultiply(ikQ.setFromUnitVectors(ikF, ikDir.subVectors(ikT, ikE).normalize()));
}

/** Giây từ lúc với tay tới lúc tài liệu đã nâng trước mặt (đặt xuống cũng bấy nhiêu). */
const HOLD_SECONDS = 1.8;
/** Một tờ tài liệu (m): ngang × dọc; độ dày một xấp (một tài liệu) trong sấp giấy trên bàn. */
const SHEET_W = 0.17;
const SHEET_L = 0.24;
const SET_T = 0.004;
/** Sấp giấy cao tối đa bấy nhiêu xấp — cuộc họp nhiều tài liệu hơn thì sấp cũng chỉ cao chừng đó. */
const MAX_SETS = 12;
const FLIP_SECONDS = 0.65;
/** Tờ lật quanh mép dưới cái kẹp (cách mép trên tờ giấy bấy nhiêu m). */
const CLIP_BITE = 0.02;
/** Chỗ cầm trước mặt (hệ toạ độ người ngồi, mặt hướng −Z) khi đọc và khi hạ xuống nhìn quanh; `tilt` = góc dựng
 *  tờ giấy lên về phía mặt (0 = nằm phẳng như trên bàn). */
const HOLD_READ = { y: 0.95, z: -0.3, tilt: 1.0 };
const HOLD_PEEK = { y: 0.83, z: -0.33, tilt: 0.35 };
/** Sấp giấy nằm lệch sang phải người ngồi một chút (chừa chỗ micro ở giữa bàn), xoay nhẹ cho tự nhiên. */
const STACK_X = 0.13;
const STACK_YAW = 0.12;

/** Mặt trên tờ giấy: dòng tiêu đề + các dòng chữ xám (vẽ một lần, dùng chung). Mép trên ảnh = mép có kẹp (−Z). */
function pageTexture(): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 160;
  c.height = 225;
  const g = c.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#fffdf8";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#3b3b3b";
  g.fillRect(52, 26, 56, 4);
  g.fillRect(64, 34, 32, 3);
  g.fillStyle = "#8a1f1f";
  g.fillRect(28, 50, 104, 7);
  g.fillStyle = "#9a958c";
  const lens = [120, 112, 124, 96, 118, 124, 80, 120, 108, 124, 116, 70];
  lens.forEach((w, i) => g.fillRect(18, 72 + i * 11, w, 3));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

type DocMats = {
  stack: THREE.Material;
  page: THREE.Material;
  leaf: THREE.Material;
  clip: THREE.Material;
  wire: THREE.Material;
};
let docMats: DocMats | null = null;
function docMaterials(): DocMats {
  if (!docMats) {
    const tex = pageTexture();
    docMats = {
      stack: new THREE.MeshStandardMaterial({ color: "#ffffff", vertexColors: true, roughness: 0.92 }),
      page: new THREE.MeshStandardMaterial({ color: "#ffffff", map: tex, roughness: 0.9 }),
      leaf: new THREE.MeshStandardMaterial({ color: "#ffffff", map: tex, roughness: 0.9, side: THREE.DoubleSide }),
      clip: new THREE.MeshStandardMaterial({ color: "#1f2328", roughness: 0.45, metalness: 0.3 }),
      wire: new THREE.MeshStandardMaterial({ color: "#c9ced6", roughness: 0.3, metalness: 0.85 }),
    };
  }
  return docMats;
}
const UNIT_BOX = () => cached("unit-box", () => new THREE.BoxGeometry(1, 1, 1));
/** Tờ đang lật: nằm ngang, mặt hướng lên, mép bản lề (dưới cái kẹp) ở gốc toạ độ, thân tờ chạy về +Z. */
const LEAF_PLANE = () =>
  cached("doc-leaf", () => {
    const g = new THREE.PlaneGeometry(SHEET_W, SHEET_L - CLIP_BITE);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, (SHEET_L - CLIP_BITE) / 2);
    return g;
  });
const STACK_TINTS = ["#f3ecdc", "#fdfbf5", "#ebe7dd"];
/** Tập giấy: chỉ mặt trên có chữ, năm mặt còn lại lấy màu lề giấy trong cùng ảnh → một vật liệu, vẽ chung được. */
const SHEET = () =>
  cached("doc-sheet", () => {
    const g = new THREE.BufferGeometry().copy(new THREE.BoxGeometry(1, 1, 1));
    g.clearGroups();
    const uv = g.attributes.uv;
    const normal = g.attributes.normal;
    for (let i = 0; i < uv.count; i++) if (normal.getY(i) < 0.5) uv.setXY(i, 0.02, 0.02);
    return g;
  });
/** `sets` xấp nằm yên chồng lệch nhau một chút, màu xen kẽ — một khối dùng chung cho cả phòng. */
const STACK = (sets: number) =>
  cached(`doc-stack|${sets}`, () => {
    const rnd = rng(`desk-stack-${sets + 1}`);
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    return mergeGeometries(
      Array.from({ length: sets }, (_, i) => {
        o.position.set((rnd() - 0.5) * 0.014, (i + 0.5) * SET_T, (rnd() - 0.5) * 0.012);
        o.rotation.set(0, (rnd() - 0.5) * 0.12, 0);
        o.scale.set(SHEET_W, SET_T * 0.97, SHEET_L);
        o.updateMatrix();
        const g = new THREE.BoxGeometry(1, 1, 1).applyMatrix4(o.matrix);
        c.set(STACK_TINTS[i % STACK_TINTS.length]);
        g.setAttribute(
          "color",
          new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => [c.r, c.g, c.b]).flat(), 3),
        );
        return g;
      }),
    );
  });

/** Số xấp trong sấp giấy: mỗi tài liệu (và tờ chương trình họp) một xấp, tối đa MAX_SETS. */
const docSets = (count: number) => Math.max(1, Math.min(MAX_SETS, Math.round(count)));
/** Điểm nắm: ngay ngoài hai góc mép dưới tập giấy (phía người cầm), cách mép bên chừng này (m). */
const GRIP_IN = 0.015;
const GRIP_OUT = 0.012;
/** Lúc tập giấy còn nằm trên sấp: lòng bàn tay đặt cao hơn mặt giấy chừng này (bàn tay dày ~5 cm). */
const GRIP_LIFT = 0.024;
const _docEuler = new THREE.Euler();

/**
 * Tư thế tập giấy đang cầm cho khung hình này + chỗ đặt hai lòng bàn tay (hệ toạ độ người ngồi, mặt hướng −Z).
 * Lấy lên: nhấc khỏi sấp trước rồi mới đưa về phía người; đặt xuống thì ngược lại (đưa ra trên sấp rồi hạ).
 * Bàn tay bám vào tập giấy từ lúc với tới (IK tăng dần trong 30% đầu quãng) cho tới lúc đặt xuống xong.
 */
function placeHeldDoc(a: ActState, desk: DeskSpot, count: number) {
  const lerp = THREE.MathUtils.lerp;
  const h = THREE.MathUtils.clamp(a.read, 0, 1);
  const pk = a.peek;
  // chỗ cầm: trước mặt khi đọc ↔ hạ xuống khi nhìn quanh; khi đọc tay hơi nhích lên xuống
  const ty = lerp(HOLD_READ.y, HOLD_PEEK.y, pk) + 0.005 * Math.sin(a.t * 0.9 + a.phase) * (1 - pk);
  const tz = lerp(HOLD_READ.z, HOLD_PEEK.z, pk);
  const tilt = lerp(HOLD_READ.tilt, HOLD_PEEK.tilt, pk);
  const up = 1 - (1 - h) * (1 - h);
  const over = h * h;
  const sy = desk.y + (docSets(count) - 1) * SET_T + SET_T / 2;
  a.docPos.set(lerp(desk.x ?? STACK_X, 0, over), lerp(sy, ty, up) + 0.03 * Math.sin(Math.PI * h), lerp(desk.z, tz, over));
  a.docQuat.setFromEuler(_docEuler.set(tilt * h, STACK_YAW * (1 - over), 0, "YXZ"));
  RIG.forEach((r, i) => {
    a.grip[i]
      .set(r.s * (SHEET_W / 2 - GRIP_IN), GRIP_LIFT * (1 - h), (SHEET_L / 2 + GRIP_OUT) * (desk.x == null ? 1 : over))
      .applyQuaternion(a.docQuat)
      .add(a.docPos);
  });
  const k = THREE.MathUtils.clamp(a.hold / 0.3, 0, 1);
  a.ik = k * k * (3 - 2 * k);
  // giấy ở bên hông phải: tay trái với qua bụng không tới → đợi giấy về gần trước mặt mới đỡ
  a.ikLeft = desk.x == null ? a.ik : THREE.MathUtils.smoothstep(h, 0.45, 0.95);
}

/** Đặt tập giấy đang cầm theo tư thế đã tính + tờ đang lật quanh cái kẹp (tới = bật lên vòng qua kẹp ra sau;
 *  lui = tờ từ sau vòng về nằm lại). */
function poseDocs(a: ActState) {
  const g = a.docs.held;
  if (g) {
    g.position.copy(a.docPos);
    g.quaternion.copy(a.docQuat);
  }
  const L = a.docs.leaf;
  if (L) {
    const f = (a.t - a.flipAt) / FLIP_SECONDS;
    const on = a.flipDir !== 0 && f > 0 && f < 1 && a.read > 0.5;
    L.visible = on;
    if (on) {
      const e = f * f * (3 - 2 * f);
      L.rotation.x = -Math.PI * 0.96 * (a.flipDir > 0 ? e : 1 - e);
    }
  }
}

/**
 * Sấp tài liệu trên bàn trước mặt một người + xấp người đó cầm lên đọc. Sấp dày theo số tài liệu (+ chương trình
 * họp) của cuộc họp. Khi người đó mở tài liệu: tờ trên cùng được nhấc lên (lên trước, rồi đưa về phía người)
 * trong lúc người nghiêng tới với tay, dựng lên trước mặt; lật tới / lật lui quanh cái kẹp theo trang đang xem;
 * "nhìn quanh" thì hạ thấp xuống; đóng thì đưa ra lại và đặt xuống đúng chỗ cũ trên sấp. Đặt trong hệ toạ độ
 * của người ngồi (mặt hướng −Z); hệ toạ độ của tờ giấy: X ngang, Y vuông góc mặt giấy, mép có kẹp ở −Z.
 */
export function DeskDocs({ act, count, desk }: { act: ActState; count: number; desk: DeskSpot }) {
  const M = docMaterials();
  const n = docSets(count);
  const below = n - 1; // các xấp nằm yên dưới xấp được cầm lên
  const root = useRef<THREE.Group>(null);
  useBatchedMeshes(root, below);

  return (
    <group
      ref={(g) => {
        root.current = g;
        act.docs.root = g;
      }}
    >
      <group position={[desk.x ?? STACK_X, desk.y, desk.z]} rotation={[0, STACK_YAW, 0]}>
        {below > 0 && <mesh geometry={STACK(below)} material={M.stack} castShadow receiveShadow />}
      </group>
      <group
        ref={(g) => {
          act.docs.held = g;
        }}
      >
        <mesh geometry={SHEET()} material={M.page} scale={[SHEET_W, SET_T, SHEET_L]} castShadow receiveShadow />
        {/* kẹp giấy đen ôm mép trên, càng thép gập ra sau */}
        <mesh geometry={UNIT_BOX()} material={M.clip} position={[0, 0, -SHEET_L / 2 + CLIP_BITE / 2]} scale={[0.05, SET_T + 0.008, CLIP_BITE + 0.004]} />
        <mesh
          geometry={UNIT_BOX()}
          material={M.wire}
          position={[0, SET_T / 2 + 0.008, -SHEET_L / 2 - 0.006]}
          rotation={[0.45, 0, 0]}
          scale={[0.034, 0.002, 0.026]}
        />
        <group
          ref={(g) => {
            act.docs.leaf = g;
          }}
          position={[0, SET_T / 2 + 0.0008, -SHEET_L / 2 + CLIP_BITE]}
          visible={false}
        >
          <mesh geometry={LEAF_PLANE()} material={M.leaf} />
        </group>
      </group>
    </group>
  );
}

const NECK_A = v(0, 1.05, 0.015);
/** Chân cổ — nơi thân (đã ép dẹt) thu nhỏ lại bằng cổ. */
const NECK_TOP_Y = BASE_Y + 0.52;
const NECK_B = v(0, 1.14, 0.0);

/** Khớp thân trên (ngay trên mặt ghế) và khớp cổ. Mỗi khớp là một group đặt ở điểm xoay, bên trong
 *  có group bù ngược lại để các khối con giữ nguyên toạ độ cũ. */
const SPINE_PIVOT: [number, number, number] = [0, BASE_Y + 0.05, TORSO_Z];
const SPINE_BACK: [number, number, number] = [0, -SPINE_PIVOT[1], -SPINE_PIVOT[2]];
const NECK_PIVOT: [number, number, number] = [0, 1.1, 0.008];
const NECK_BACK: [number, number, number] = [0, -NECK_PIVOT[1], -NECK_PIVOT[2]];

/** Mặt (toạ độ trong hệ của đầu, trước khi bóp ngang 0,86): mắt hạt huyền, lông mày, mũi, tai.
 *  Không vẽ miệng — giữ chất ma-nơ-canh. */
const EYE_Y = -0.004;
const EYE_X = 0.037;
const FACE_YAW = 0.38;
const EYE_SCALE: [number, number, number] = [0.0115, 0.0155, 0.0068];


// =====================================================================================
// Hình học + vật liệu dùng chung
// =====================================================================================

const geoCache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry) {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}

const ball = (r: number) => cached(`ball|${r}`, () => new THREE.SphereGeometry(r, 18, 12));
const UNIT_BALL = () => cached("unit-ball", () => new THREE.SphereGeometry(1, 20, 14));
/** Khối cầu ít mặt cho chi tiết nhỏ trên mặt (mắt, lông mày, mũi, tai). */
const SMALL_BALL = () => cached("small-ball", () => new THREE.SphereGeometry(1, 12, 8));
const tube = (r1: number, r2: number, len: number) =>
  cached(`tube|${r1}|${r2}|${len.toFixed(4)}`, () => new THREE.CylinderGeometry(r2, r1, len, 18, 1, true));

/**
 * Một khúc thân (hoặc lớp áo/quần bọc thân) từ độ cao y0 tới y1, nở thêm `dr`. `gap` > 0 thì chừa
 * một khe hình chữ V ở ngực (vest mở cổ, áo len cổ tim) — khe nằm quanh φ = π.
 */
function shell(y0: number, y1: number, dr: number, gap = 0) {
  return cached(`shell|${y0}|${y1}|${dr}|${gap}`, () => {
    const pts = [new THREE.Vector2(radiusAt(y0) + dr, y0)];
    for (const p of PROFILE) if (p.y > y0 && p.y < y1) pts.push(new THREE.Vector2(p.x + dr, p.y));
    pts.push(new THREE.Vector2(radiusAt(y1) + dr, y1));
    const g = new THREE.LatheGeometry(pts, 40, Math.PI + gap / 2, Math.PI * 2 - gap);
    g.scale(1, 1, DEPTH);
    g.translate(0, BASE_Y, TORSO_Z);
    return g;
  });
}

/** Mặt cắt đầu hình quả trứng theo tham số t ∈ [0, π] (đáy cằm → đỉnh đầu): nửa dưới thon lại
 *  thành cằm, nửa trên tròn đầy. */
const HEAD_BOTTOM = 0.12;
const HEAD_TOP = 0.108;
function headProfile(t: number) {
  const lower = t < Math.PI / 2;
  return {
    y: -Math.cos(t) * (lower ? HEAD_BOTTOM : HEAD_TOP),
    r: Math.sin(t) * 0.1 * (lower ? 0.78 + 0.22 * Math.sin(t) : 1),
  };
}
const headT = (y: number) => Math.acos(THREE.MathUtils.clamp(-y / (y < 0 ? HEAD_BOTTOM : HEAD_TOP), -1, 1));

const HEAD = () =>
  cached("head", () => {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 28; i += 1) {
      const { y, r } = headProfile((i / 28) * Math.PI);
      pts.push(new THREE.Vector2(Math.max(r, 1e-4), y));
    }
    return new THREE.LatheGeometry(pts, 32);
  });

/**
 * Tóc = lớp vỏ BÁM THEO chính đường cong của đầu (dày 7 mm hai bên, ~13 mm trên đỉnh) từ độ cao y0
 * lên y1. Úp một khối cầu lên thì mép tóc loe ra như đội mũ nồi; bám theo đầu thì ôm khít.
 * `gap` > 0 chừa khoảng mặt phía trước (quanh φ = π).
 */
function hairShell(key: string, y0: number, y1: number, gap: number) {
  return cached(`hair|${key}`, () => {
    const pts: THREE.Vector2[] = [];
    const t0 = headT(y0);
    const t1 = headT(y1);
    for (let i = 0; i <= 18; i += 1) {
      const { y, r } = headProfile(t0 + ((t1 - t0) * i) / 18);
      const thick = 0.007 + 0.006 * Math.max(0, y) / HEAD_TOP;
      pts.push(new THREE.Vector2(Math.max(r, 1e-4) + thick * Math.max(0.2, r / 0.1), y + (y > 0 ? thick * 0.8 : 0)));
    }
    return new THREE.LatheGeometry(pts, 36, Math.PI + gap / 2, Math.PI * 2 - gap);
  });
}
/** Chỏm tóc: phủ kín từ chân tóc trên trán lên đỉnh. */
const HAIR_TOP = () => hairShell("top", 0.045, HEAD_TOP, 0);
/** Hai bên + gáy: xuống tới ngang dái tai, chừa khoảng mặt. */
const HAIR_SIDES = () => hairShell("sides", -0.065, 0.055, Math.PI * 0.76);

/**
 * Dải vải dán sát mặt thân: mỗi hàng là (độ cao, φ mép này, φ mép kia). Dùng cho cà vạt và ve áo
 * vest — tự uốn theo ngực nên không bị chọc xuyên hay lơ lửng như tấm phẳng.
 */
function surfaceStrip(key: string, rows: ([number, number, number] | [number, number, number, number])[], dr: number) {
  return cached(`strip|${key}|${dr}`, () => {
    const cols = 4;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    rows.forEach(([y, a, b, lift = 0], j) => {
      for (let i = 0; i <= cols; i += 1) {
        const p = surfacePoint(y, a + ((b - a) * i) / cols, dr + lift);
        pos.push(p.x, p.y, p.z);
        uv.push(i / cols, 1 - j / (rows.length - 1));
      }
    });
    for (let j = 0; j < rows.length - 1; j += 1) {
      for (let i = 0; i < cols; i += 1) {
        const a = j * (cols + 1) + i;
        const c = a + cols + 1;
        idx.push(a, c, a + 1, a + 1, c, c + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  });
}

const SHIRT_DR = 0.009;
const JACKET_DR = 0.02;
const JACKET_GAP = 0.8;

/** Cà vạt nằm trên sơ mi: bản hẹp dưới nút, nở dần xuống dưới rồi vót nhọn. */
function tieGeometry() {
  const dr = SHIRT_DR + 0.004;
  const rows: [number, number, number, number][] = [];
  const top = 0.507;
  const bottom = 0.235;
  for (let k = 0; k <= 14; k += 1) {
    const y = top + ((bottom - top) * k) / 14;
    const w = 0.02 + (0.062 - 0.02) * Math.sqrt(k / 14);
    // Ngay dưới nút, ngực còn thụt sâu vào cổ: dán bản cà vạt sát thân thì nó lùi ra sau nút
    // ~2 cm, nhìn nghiêng thấy rời hẳn. Nên đoạn đầu TREO THẲNG ĐỨNG từ nút xuống, tới chỗ ngực
    // nhô ra trước hơn nút thì áp theo áo — từ đó trở xuống lift = 0.
    const surfaceZ = TORSO_Z - DEPTH * (radiusAt(y) + dr);
    const lift = Math.max(0, (surfaceZ - (KNOT_Z + 0.004)) / DEPTH);
    rows.push([y, phiForX(y, w / 2, dr + lift), phiForX(y, -w / 2, dr + lift), lift]);
  }
  const tip = 0.2;
  rows.push([tip, phiForX(tip, 0.001, dr), phiForX(tip, -0.001, dr), 0]);
  return surfaceStrip("tie", rows, dr);
}

/** Trục cổ (lệch ra sau gốc ghế một chút) — cổ áo và nút cà vạt bám theo trục này. */
const NECK_ZC = 0.008;
const neckPoint = (r: number, y: number, phi: number) =>
  v(r * Math.sin(phi), y, NECK_ZC + r * Math.cos(phi));

interface CollarSpec {
  /** Khe hở phía trước (tổng góc, rad) — chỗ nút cà vạt / ve áo. */
  gap: number;
  /** Chân cổ (điểm thấp nhất mặt trong) và mép gập trên cùng; d = độ lệch góc so với chính giữa ngực. */
  base: (phi: number, d: number) => THREE.Vector3;
  top: (phi: number, d: number) => THREE.Vector3;
  /** Mép phần lật, nơi cổ áo đáp xuống vai/ngực. */
  end: (phi: number, d: number) => THREE.Vector3;
  /** Độ phồng của phần lật theo góc (0 = phẳng lì, lớn quá thì loe ra như nơ bèo). */
  bulge: (d: number) => number;
}

/**
 * Cổ áo dựng bằng cách QUÉT một mặt cắt quanh cổ: chân cổ đứng ôm cổ → bẻ gập ở mép trên → phần
 * lật đổ xuống, phồng nhẹ ra ngoài rồi đáp lên vai/ngực. Mép đáp đổi theo góc nên phía trước tự kéo
 * thành hai vạt nhọn. Liền một mảnh, pháp tuyến mượt — không còn mấy cái ống lồng nhau gãy cạnh.
 */
function collarSweep(key: string, spec: CollarSpec) {
  return cached(`collar|${key}`, () => {
    const cols = 56;
    const standRows = 3;
    const fallRows = 9;
    const perCol = standRows + fallRows;
    const pos: number[] = [];
    const idx: number[] = [];
    for (let j = 0; j <= cols; j += 1) {
      const a = spec.gap / 2 + ((Math.PI * 2 - spec.gap) * j) / cols;
      const phi = Math.PI + a;
      const d = a <= Math.PI ? a : Math.PI * 2 - a;
      const b = spec.base(phi, d);
      const t = spec.top(phi, d);
      const e = spec.end(phi, d);
      for (let i = 0; i < standRows; i += 1) {
        const p = b.clone().lerp(t, i / standRows);
        pos.push(p.x, p.y, p.z);
      }
      // phần lật: Bézier bậc 2 từ mép gập, điểm điều khiển đẩy ra ngoài ngang mép gập để cổ áo
      // cong tròn chứ không gập góc chết
      const out = v(Math.sin(phi), 0, Math.cos(phi));
      const rhoT = Math.hypot(t.x, t.z - NECK_ZC);
      const rhoE = Math.hypot(e.x, e.z - NECK_ZC);
      const c = t.clone().addScaledVector(out, Math.max(0.004, spec.bulge(d) * (rhoE - rhoT))).add(v(0, 0.003, 0));
      for (let k = 0; k < fallRows; k += 1) {
        const u = k / (fallRows - 1);
        const p = t.clone().multiplyScalar((1 - u) * (1 - u))
          .addScaledVector(c, 2 * u * (1 - u))
          .addScaledVector(e, u * u);
        pos.push(p.x, p.y, p.z);
      }
    }
    for (let j = 0; j < cols; j += 1) {
      for (let i = 0; i < perCol - 1; i += 1) {
        const p0 = j * perCol + i;
        const p1 = p0 + perCol;
        idx.push(p0, p1, p0 + 1, p0 + 1, p1, p1 + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  });
}

const lerp = THREE.MathUtils.lerp;
const clamp01 = (x: number) => THREE.MathUtils.clamp(x, 0, 1);
const smooth = (x: number) => THREE.MathUtils.smoothstep(x, 0, 1);

/** Cổ sơ mi: chân cổ cao ~4 cm ôm sát cổ, phần lật phủ kín chân cổ; phía trước kéo thành hai
 *  vạt nhọn chĩa xuống chếch ra ngoài, mũi vạt ở khoảng lệch 0,42 rad so với giữa ngực. */
const SHIRT_COLLAR = () =>
  collarSweep("shirt", {
    gap: 0.36,
    // chỉ hai vạt trước ngực mới phồng nhẹ; phần chui dưới vest phải nằm phẳng, không thì chọc
    // xuyên mặt vest thành đường răng cưa
    bulge: (d) => 0.02 + 0.26 * (1 - smooth(clamp01((d - 0.3) / 0.2))),
    base: (phi) => neckPoint(0.049, NECK_TOP_Y - 0.01, phi),
    top: (phi) => neckPoint(0.055, NECK_TOP_Y + 0.032, phi),
    end: (phi, d) => {
      const y =
        d <= 0.38
          ? lerp(0.486, 0.458, smooth(clamp01((d - 0.18) / 0.2)))
          : lerp(0.458, 0.505, smooth(clamp01((d - 0.38) / 0.55)));
      return surfacePoint(y, phi, SHIRT_DR + lerp(0.006, 0.003, smooth(clamp01((d - 0.35) / 0.3))));
    },
  });

/** Đỉnh chữ V (ngay trên cúc trên) và độ cao chữ V mở hết cỡ. */
const V_BOTTOM = 0.24;
const V_TOP = 0.44;
/** Gấu vest và chỗ vạt bắt đầu xẻ ra hai bên (ngay dưới cúc dưới). */
const HEM_Y = -0.025;
const CUTAWAY_Y = 0.125;
/** Mép trên thân vest (chân cổ) và nửa độ mở ở đó (rad tính từ giữa ngực): ~60°, tức ngay hai bên cổ. */
const JACKET_TOP = 0.505;
const NECK_OPEN_HALF = 1.05;
/** Từ độ cao này, khe chữ V bắt đầu mở rộng ra hai bên cổ. */
const NECK_OPEN_FROM = 0.43;

/**
 * Cổ vest dựng đúng cấu tạo cổ vest thật: CHÂN CỔ mọc từ mép trên thân vest → GẬP ngay bên ngoài cổ sơ
 * mi (chừa ~2 cm cổ trắng lộ ra sau gáy) → PHẦN LẬT bản ~4–5 cm đổ xuống, nằm sát vai. Ra phía trước thì
 * thu nhỏ dần và nhập vào góc trên của ve áo, nên đường gập cổ chạy liền xuống mép ve áo như vest may sẵn —
 * không còn vạt cổ to chìa ra trước ngực hay nằm vắt trên vai như áo choàng.
 */
const COLLAR_FRONT = NECK_OPEN_HALF;
/** Đoạn (rad, tính từ góc ve áo) để cổ vest lớn dần từ 0 lên đủ bản. */
const COLLAR_TAPER = 0.6;
/** Góc trên của ve áo phía bên `phi` — nơi cổ vest nhập vào ve áo. */
function collarCorner(phi: number) {
  const side = phi - Math.PI <= Math.PI ? 1 : -1;
  return surfacePoint(JACKET_TOP - 0.004, Math.PI + side * (jacketGap(JACKET_TOP - 0.004) / 2), JACKET_DR + 0.004);
}
const collarGrow = (d: number) => smooth(clamp01((d - COLLAR_FRONT) / COLLAR_TAPER));

const JACKET_COLLAR = () =>
  collarSweep("jacket", {
    gap: NECK_OPEN_HALF * 2,
    bulge: () => 0.2,
    // chân cổ: liền với mép trên thân vest (lùi vào trong 2 mm cho khỏi hở đường nối)
    base: (phi, d) => collarCorner(phi).lerp(surfacePoint(JACKET_TOP, phi, JACKET_DR - 0.002), collarGrow(d)),
    // đường gập: ôm ngoài cổ sơ mi, thấp ở hai bên cổ rồi cao dần ra sau gáy
    top: (phi, d) => {
      const k = smooth(clamp01((d - COLLAR_FRONT) / 1.4));
      return collarCorner(phi).lerp(neckPoint(0.068, lerp(NECK_TOP_Y + 0.002, NECK_TOP_Y + 0.012, k), phi), collarGrow(d));
    },
    // mép phần lật: đáp lên vai cách đường gập ~4–5 cm
    end: (phi, d) => collarCorner(phi).lerp(surfacePoint(0.495, phi, JACKET_DR + 0.005), collarGrow(d)),
  });

/** Nút cà vạt nằm ngay trước chân cổ sơ mi. */
const KNOT_Y = NECK_TOP_Y + 0.011;
const KNOT_Z = NECK_ZC - 0.049 - 0.017;

/**
 * Nút cà vạt kiểu Windsor: khối hình thang ngược (trên rộng, dưới hẹp), bo cạnh, nhô ra trước
 * cổ — thay cho viên bi tròn trước đây trông như cái cúc.
 */
const TIE_KNOT = () =>
  cached("tie-knot", () => {
    const shape = new THREE.Shape();
    shape.moveTo(-0.021, 0.018);
    shape.lineTo(0.021, 0.018);
    shape.lineTo(0.008, -0.018);
    shape.lineTo(-0.008, -0.018);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: 0.012,
      bevelEnabled: true,
      bevelThickness: 0.005,
      bevelSize: 0.004,
      bevelSegments: 3,
      curveSegments: 4,
    });
    g.center();
    return g;
  });


/**
 * Độ hở phía trước (góc, rad) của vest ở độ cao `y`: trên ngực là chữ V hẹp dần xuống tới cúc, quanh
 * hai cúc khép kín, dưới cúc dưới thì hai vạt xẻ chéo ra như vest thật (không phải khe chữ nhật).
 */
function jacketGap(y: number) {
  if (y >= V_BOTTOM) {
    // gần cổ, đường gập ve áo chạy chéo ra HAI BÊN CỔ (vest thật mở trọn phía trước cổ, lộ cổ sơ mi)
    const neck = smooth(clamp01((y - NECK_OPEN_FROM) / (JACKET_TOP - NECK_OPEN_FROM))) ** 1.5;
    return JACKET_GAP * clamp01((y - V_BOTTOM) / (V_TOP - V_BOTTOM)) + (NECK_OPEN_HALF * 2 - JACKET_GAP) * neck;
  }
  if (y <= CUTAWAY_Y) return 0.55 * smooth(clamp01((CUTAWAY_Y - y) / (CUTAWAY_Y - HEM_Y)));
  return 0;
}

/** Thân vest liền một mảnh từ gấu lên cổ, chừa khe theo `jacketGap`. Ở đoạn khép kín, hai mép khe
 *  trùng nhau giữa ngực — gộp pháp tuyến hai mép cho khỏi hiện đường gãy sáng tối. */
const JACKET_BODY = () =>
  cached("jacket-body", () => {
    const top = JACKET_TOP;
    const ys: number[] = [];
    for (let y = HEM_Y; y < top; y += 0.008) ys.push(y);
    ys.push(top);
    const cols = 48;
    const pos: number[] = [];
    const idx: number[] = [];
    ys.forEach((y) => {
      const g = jacketGap(y);
      for (let i = 0; i <= cols; i += 1) {
        const p = surfacePoint(y, Math.PI + g / 2 + ((Math.PI * 2 - g) * i) / cols, JACKET_DR);
        pos.push(p.x, p.y, p.z);
      }
    });
    for (let j = 0; j < ys.length - 1; j += 1) {
      for (let i = 0; i < cols; i += 1) {
        const a = j * (cols + 1) + i;
        const c = a + cols + 1;
        idx.push(a, a + 1, c, a + 1, c + 1, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const n = geo.getAttribute("normal") as THREE.BufferAttribute;
    ys.forEach((y, j) => {
      if (jacketGap(y) > 1e-4) return;
      const a = j * (cols + 1);
      const b = a + cols;
      const m = v(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, m.x, m.y, m.z);
      n.setXYZ(b, m.x, m.y, m.z);
    });
    return geo;
  });

/** Ve áo vest: bám theo mép khe chữ V (từ đỉnh chữ V ở cúc trên), bản rộng nhất ngang ngực rồi thu lại ở cổ. */
function lapelGeometry(side: 1 | -1) {
  const dr = JACKET_DR + 0.004;
  const rows: [number, number, number][] = [];
  for (let k = 0; k <= 14; k += 1) {
    const y = V_BOTTOM + ((0.5 - V_BOTTOM) * k) / 14;
    const edge = Math.PI + (side * jacketGap(y)) / 2;
    const width = y < V_TOP ? (0.42 * (y - V_BOTTOM)) / (V_TOP - V_BOTTOM) : 0.42 - ((y - V_TOP) / 0.06) * 0.14;
    rows.push([y, edge, edge + side * width]);
  }
  return surfaceStrip(`lapel${side}`, rows, dr);
}

const BUTTON = () => cached("button", () => new THREE.CylinderGeometry(0.009, 0.009, 0.005, 12));
/** Mặt huy hiệu: đĩa tròn phủ trọn ảnh logo (đường kính ~7 cm như huy hiệu cài áo thật). */
/**
 * Huy hiệu cài áo: mép lượn 8 cánh đúng theo viền logo (đo từ phần trong suốt của ảnh). `t` là góc
 * trong ẢNH logo (x sang phải, y lên trên), kết quả là bán kính tính theo bán kính lớn nhất.
 */
const BADGE_R = 0.0306;
const BADGE_DEPTH = 0.0026;
const BADGE_BEVEL = 0.0008;
const badgeEdge = (t: number) => 0.926 + 0.064 * Math.cos(8 * (t - 0.654));
/** Tâm logo trong ảnh (tính theo 0..1) và bán kính cánh xa nhất — để gắn đúng ảnh vào mặt huy hiệu. */
const LOGO_CU = 129.7 / 256;
const LOGO_CV = 1 - 124.5 / 256;
const LOGO_R = 120.7 / 256;

/** Đế kim loại: khối ép đùn từ đường viền 8 cánh, cạnh vát bo tròn — nhìn nghiêng thấy rõ độ dày. */
const BADGE_BASE = () =>
  cached("badge-base", () => {
    const shape = new THREE.Shape();
    const n = 64;
    for (let k = 0; k <= n; k += 1) {
      const t = (k / n) * Math.PI * 2;
      const r = BADGE_R * badgeEdge(t);
      if (k === 0) shape.moveTo(r * Math.cos(t), r * Math.sin(t));
      else shape.lineTo(r * Math.cos(t), r * Math.sin(t));
    }
    return new THREE.ExtrudeGeometry(shape, {
      depth: BADGE_DEPTH,
      bevelEnabled: true,
      bevelThickness: BADGE_BEVEL,
      bevelSize: BADGE_BEVEL,
      bevelSegments: 2,
      curveSegments: 1,
    });
  });

/**
 * Mặt huy hiệu in logo: lưới tròn đồng tâm theo đúng viền 8 cánh, hơi vồng ra trước (~1,5 mm ở giữa)
 * nên ánh đèn trượt trên mặt như men thật. Mặt nằm trước đế, hướng ra −Z (ra ngoài ngực).
 * Người nhìn từ phía trước thấy trục +X của huy hiệu ở bên TRÁI mình, nên ảnh được lật ngang khi gắn.
 */
const BADGE_FACE = () =>
  cached("badge-face", () => {
    const n = 64;
    const rings = 4;
    const front = -(BADGE_DEPTH + BADGE_BEVEL + 0.0002);
    const dome = 0.0015;
    const pos: number[] = [0, 0, front - dome];
    const uv: number[] = [LOGO_CU, LOGO_CV];
    const idx: number[] = [];
    for (let j = 1; j <= rings; j += 1) {
      const f = j / rings;
      for (let k = 0; k < n; k += 1) {
        const t = (k / n) * Math.PI * 2; // góc trong ảnh
        const rr = f * badgeEdge(t) * 0.99;
        // ảnh lật ngang: điểm ở góc t trong ảnh nằm ở x = −r·cos t của huy hiệu
        pos.push(-BADGE_R * rr * Math.cos(t), BADGE_R * rr * Math.sin(t), front - dome * (1 - f * f));
        uv.push(LOGO_CU + LOGO_R * rr * Math.cos(t), LOGO_CV + LOGO_R * rr * Math.sin(t));
      }
    }
    for (let k = 0; k < n; k += 1) idx.push(0, 1 + k, 1 + ((k + 1) % n));
    for (let j = 1; j < rings; j += 1) {
      const a0 = 1 + (j - 1) * n;
      const b0 = 1 + j * n;
      for (let k = 0; k < n; k += 1) {
        const k1 = (k + 1) % n;
        idx.push(a0 + k, b0 + k, b0 + k1, a0 + k, b0 + k1, a0 + k1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  });

const matCache = new Map<string, THREE.Material>();
/** Vật liệu dùng chung theo (màu, độ nhám, đang phát biểu, hai mặt). */
function mat(color: string, roughness: number, glow = false, doubleSide = false) {
  const key = `${color}|${roughness}|${glow}|${doubleSide}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness,
      emissive: glow ? PALETTE.seatSpeaking : "#000000",
      emissiveIntensity: glow ? 0.2 : 0,
      side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
    });
    matCache.set(key, m);
  }
  return m;
}

/** Kim loại vàng (khoá thắt lưng, viền huy hiệu). */
const gold = () => {
  let m = matCache.get("gold");
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: "#c9a95f", roughness: 0.32, metalness: 0.75 });
    matCache.set("gold", m);
  }
  return m;
};

function badgeMaterial() {
  let m = matCache.get("badge");
  if (!m) {
    // Ảnh logo đã có sẵn độ bóng kim loại vẽ trong hình → vật liệu chỉ hơi bóng, không cho kim loại
    // (kim loại thật trong phòng không có môi trường phản chiếu sẽ tối sầm). Cắt phần trong suốt quanh viền.
    const map = getBadgeTexture();
    m = new THREE.MeshStandardMaterial({
      map,
      // nổi khối theo chính độ sáng của ảnh: chữ, viền, máy bay, cuốn sách gồ lên như huy hiệu dập
      bumpMap: map,
      bumpScale: 2.5,
      roughness: 0.32,
      metalness: 0.15,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    });
    matCache.set("badge", m);
  }
  return m;
}

function tieMaterial(color: string, pattern: TiePattern) {
  const key = `tie|${color}|${pattern}`;
  let m = matCache.get(key);
  if (!m) {
    const map = getTieTexture(color, pattern);
    m = new THREE.MeshStandardMaterial({
      map: map ?? undefined,
      color: map ? "#ffffff" : color,
      roughness: 0.7,
      side: THREE.DoubleSide,
    });
    matCache.set(key, m);
  }
  return m;
}

// =====================================================================================
// Trang phục
// =====================================================================================

const SHIRT = "#eeede8";
const COLLAR = "#fcfcfa";
const HAIR = "#1f1a18";
const SHOE = "#17191c";
const SOCK = "#1e2026";
/** Vest + quần cùng tông: xanh than, xám than, ghi đậm, xanh đen. */
const SUITS = ["#1f2a44", "#2b2e34", "#3d424a", "#24324a"];

export interface Outfit {
  suit: string;
  tie: { color: string; pattern: TiePattern };
}

export function makeOutfit(seed: string): Outfit {
  const n = hashString(`${seed}#${TIE_SESSION_SALT}`);
  const k = Math.floor(n / SUITS.length);
  return {
    suit: SUITS[n % SUITS.length],
    tie: {
      color: TIE_COLORS[k % TIE_COLORS.length],
      pattern: TIE_PATTERNS[Math.floor(k / TIE_COLORS.length) % TIE_PATTERNS.length],
    },
  };
}

/** Vật liệu theo vai trò của từng khối (tên khối trong file glTF = vai trò). Dùng chung cho bản dựng
 *  bằng code và bản glTF nên hai bản luôn cùng màu: vest/quần theo bộ đồ của người đó, cà vạt có hoạ
 *  tiết. Người đang phát biểu GIỮ NGUYÊN màu áo (trước đây vest đỏ rực lên — user thấy giống bị đổi áo);
 *  việc đang nói đã thấy qua ghế sáng + đèn micro + cử chỉ khoa tay. */
export function roleMaterials(o: Outfit, _speaking: boolean): Record<string, THREE.Material> {
  return {
    skin: mat(MANNEQUIN, 0.48),
    hair: mat(HAIR, 0.95, false, true),
    shirt: mat(SHIRT, 0.86),
    collar: mat(COLLAR, 0.78, false, true),
    pants: mat(o.suit, 0.88),
    shoe: mat(SHOE, 0.42),
    sock: mat(SOCK, 0.85),
    jacket: mat(o.suit, 0.72, false, true),
    tie: tieMaterial(o.tie.color, o.tie.pattern),
    tieKnot: tieMaterial(o.tie.color, "solid"),
    button: mat("#15171a", 0.35),
    eye: mat("#1c1a1d", 0.16),
    gold: gold(),
    badge: badgeMaterial(),
  };
}

// =====================================================================================
// Thành phần
// =====================================================================================

/** Ống thuôn từ a (bán kính r1) tới b (bán kính r2), bo tròn hai đầu nếu cần. */
function Limb({
  a,
  b,
  r1,
  r2,
  material,
  capA,
  capB,
  shadow,
  name,
}: {
  /** Vai trò vật liệu (skin, shirt, jacket...) — thành tên khối khi xuất glTF, bản glTF gán lại vật liệu theo tên này. */
  name: string;
  a: THREE.Vector3;
  b: THREE.Vector3;
  r1: number;
  r2: number;
  material: THREE.Material;
  capA?: boolean;
  capB?: boolean;
  shadow?: boolean;
}) {
  const seg = useMemo(() => {
    const d = b.clone().sub(a);
    return {
      len: d.length(),
      mid: a.clone().add(b).multiplyScalar(0.5),
      q: new THREE.Quaternion().setFromUnitVectors(AXIS_Y, d.normalize()),
    };
  }, [a, b]);
  return (
    <>
      <mesh
        name={name}
        geometry={tube(r1, r2, seg.len)}
        material={material}
        position={seg.mid}
        quaternion={seg.q}
        castShadow={shadow}
      />
      {capA && <mesh name={name} geometry={ball(r1)} material={material} position={a} />}
      {capB && <mesh name={name} geometry={ball(r2)} material={material} position={b} />}
    </>
  );
}

/** Huy hiệu trường gắn ngực trái, xoay theo đúng độ cong của lớp áo ngoài cùng. */
function Badge({ dr }: { dr: number }) {
  const place = useMemo(() => {
    const y = 0.365;
    const phi = phiForX(y, -0.095, dr);
    const p = surfacePoint(y, phi, dr + 0.003);
    // pháp tuyến mặt elip tại điểm đó (chỉ lấy thành phần ngang)
    const nx = Math.sin(phi);
    const nz = Math.cos(phi) / DEPTH;
    return { p, yaw: Math.atan2(-nx, -nz) };
  }, [dr]);
  return (
    <group position={place.p} rotation={[0, place.yaw, 0]}>
      {/* đế kim loại vàng dày ~3 mm, cạnh bo — xoay 180° để mặt trước hướng ra ngoài (−Z) */}
      <mesh name="gold" geometry={BADGE_BASE()} material={gold()} rotation={[0, Math.PI, 0]} />
      {/* mặt men in logo trường, hơi vồng lên */}
      <mesh name="badge" geometry={BADGE_FACE()} material={badgeMaterial()} />
    </group>
  );
}

export interface AttendeeProps {
  position: [number, number, number];
  rotationY: number;
  speaking?: boolean;
  /** Đang chờ phát biểu (đã bấm xin phát biểu) → giơ tay phải. */
  handRaised?: boolean;
  /** Vị trí (x, z) người đang phát biểu — người khác quay đầu nhìn về đó. Không truyền (undefined) thì lấy từ
   *  readingStore mỗi khung hình (phòng 3D: đổi người nói không làm dựng lại mọi chỗ ngồi). */
  lookAt?: [number, number] | null;
  /** Người ngồi (user_id) — có thì trạng thái cầm tài liệu đọc thẳng từ readingStore mỗi khung hình (không qua
   *  props, khỏi dựng lại cả cảnh mỗi lần có người lật trang); ba prop reading / readPeek / readPage bị bỏ qua. */
  userId?: number;
  /** Đang cầm tài liệu trong phiên họp → với lấy tập giấy trên bàn, nâng lên đọc; false thì đặt lại. */
  reading?: boolean;
  /** Đang hạ tài liệu xuống để nhìn quanh phòng. */
  readPeek?: boolean;
  /** Trang đang xem — đổi trang thì nhân vật lật tới / lật lui theo. */
  readPage?: number;
  /** Số tờ (tài liệu + chương trình họp) của cuộc họp — sấp giấy trên bàn dày theo. 0 = không có giấy. */
  docCount?: number;
  /** Mặt bàn trước người ngồi (hệ toạ độ của người, mặt hướng −Z). Không có (người đang đi vào phòng) thì không
   *  có sấp giấy, xoay người thì tay úp lên đùi. */
  desk?: DeskSpot;
  /** Ghế có bàn viết kéo được (khoá `tabletKey`): giấy đi theo bàn, bàn đang chạy thì tay phải kéo / đẩy. */
  tablet?: string;
  /** Khoá để bốc màu vest + cà vạt (mã ghế hoặc id người). Cùng khoá thì trong một phiên luôn ra một bộ. */
  seed?: string;
  /** Có thì người cử động theo trạng thái này mỗi khung hình; không có thì ngồi yên. */
  motion?: MutableRefObject<AttendeeMotion>;
}

/** Trạng thái cử chỉ riêng của một người + hàm chạy mỗi khung hình (dùng chung cho bản code và bản glTF). */
export function useAttendeeActs(rig: () => RigRefs, p: AttendeeProps) {
  const [act] = useState(() => new ActState(p.seed ?? ""));
  useFrame((_, dt) => {
    const tab = tabletProgress(p.tablet);
    const docs = !!p.desk && (p.docCount ?? 0) > 0;
    const ready = tab === undefined || tab >= 1; // bàn viết kéo ra xong mới cầm giấy
    act.pull = tab === undefined ? 0 : tabletHand(tab);
    act.pullSide = tab === undefined ? 0 : 1 - tabletSwing(tab);
    if (tab !== undefined && act.docs.root) rideTablet(act.docs.root, tab);
    const live = p.userId != null ? sceneReaderOf(p.userId) : undefined;
    const reading = p.userId != null ? !!live : !!p.reading;
    const peek = p.userId != null ? !!live?.peek : !!p.readPeek;
    const page = p.userId != null ? (live?.page ?? 1) : (p.readPage ?? 1);
    // Đang nói thật (đo được tiếng) cũng làm cử chỉ nói như người có lượt phát biểu
    const speaking = !!p.speaking || sceneIsTalking(p.userId);
    const lookAt = p.lookAt !== undefined ? p.lookAt : speaking ? null : sceneSpeakerAt();
    act.desk = p.desk ?? null;
    act.step(dt, speaking, !!p.handRaised, lookAt, p.position, p.rotationY, reading && docs && ready, peek, page);
    if (p.desk && docs) placeHeldDoc(act, p.desk, p.docCount ?? 0);
    else act.ik = act.ikLeft = 0;
    if (act.pull > 0) {
      act.ik = act.pull;
      act.ikLeft = 0;
      tabletGrip(tab!, act.grip[0]);
    }
    applyMotion(rig(), p.motion?.current ?? SEATED, act);
    if (docs) poseDocs(act);
  });
  return act;
}

/** Mặt: mắt (chớp được), lông mày, mũi, tai — gắn trong hệ toạ độ của đầu. */
function Face({
  skin,
  hair,
  eye,
  eyesRef,
}: {
  skin: THREE.Material;
  hair: THREE.Material;
  eye: THREE.Material;
  eyesRef: (g: THREE.Group | null) => void;
}) {
  return (
    <>
      {/* tai: nhô ra khỏi lớp tóc hai bên */}
      {[1, -1].map((s) => (
        <mesh key={`ear${s}`} name="skin" geometry={SMALL_BALL()} material={skin} position={[s * 0.103, -0.014, 0.008]} rotation={[0, s * 0.25, 0]} scale={[0.012, 0.025, 0.017]} />
      ))}
      {/* mũi: sống mũi thấp, chỉ gợi khối */}
      <mesh name="skin" geometry={SMALL_BALL()} material={skin} position={[0, -0.03, -0.094]} rotation={[-0.25, 0, 0]} scale={[0.0095, 0.019, 0.011]} />
      {/* lông mày: ngang, đuôi hơi nhướn */}
      {[1, -1].map((s) => (
        <mesh key={`brow${s}`} name="hair" geometry={SMALL_BALL()} material={hair} position={[s * EYE_X, 0.03, -0.0895]} rotation={[0, -s * FACE_YAW, s * 0.06]} scale={[0.019, 0.0045, 0.006]} />
      ))}
      {/* mắt hạt huyền, khép lại theo trục đứng khi chớp */}
      <group name="Eyes" position={[0, EYE_Y, 0]} ref={eyesRef}>
        {[1, -1].map((s) => (
          <mesh key={`eye${s}`} name="eye" geometry={SMALL_BALL()} material={eye} position={[s * EYE_X, 0, -0.0912]} rotation={[0, -s * FACE_YAW, 0]} scale={EYE_SCALE} />
        ))}
      </group>
    </>
  );
}

/** Bản dựng hoàn toàn bằng code (hình khối Three.js). Bản glTF (AttendeeGltf.tsx) là bản tối ưu của
 *  chính bản này; lỗi nạp file mô hình thì `Attendee` tự quay về đây. */
export function ProceduralAttendee(props: AttendeeProps) {
  const { position, rotationY, speaking, seed = "" } = props;
  const o = useMemo(() => makeOutfit(seed), [seed]);
  const rig = useRef<RigRefs>({ body: null, thigh: [], shin: [], upper: [], fore: [] });
  const act = useAttendeeActs(() => rig.current, props);

  const M = roleMaterials(o, !!speaking);
  const { skin, hair, shirt, pants, shoe, sock, jacket } = M;
  const collarMat = M.collar;

  return (
    // Hình học/vật liệu là đồ dùng chung — dispose={null} để React không huỷ chúng khi một người rời phòng.
    // userData.noNav: người không phải vật cản khi tìm đường (họ ngồi trên ghế, ghế mới là vật cản).
    <group position={position} rotation={[0, rotationY, 0]} dispose={null} userData={{ noNav: true }}>
      {props.desk && (props.docCount ?? 0) > 0 && <DeskDocs act={act} count={props.docCount ?? 0} desk={props.desk} />}
      <group name="Body" ref={(g) => { rig.current.body = g; }}>
        {/* ----- Chân: hông → đùi → gối → ống quần → giày ----- */}
        {SIDES.map((sd, i) => {
          const r = RIG[i];
          const side = sd.s > 0 ? "R" : "L";
          return (
            <group key={sd.s} name={`Side_${side}`}>
              <group name={`Thigh_${side}`} position={sd.hip} quaternion={r.thighQ} ref={(g) => { rig.current.thigh[i] = g; }}>
                <Limb name="pants" a={ORIGIN} b={r.thighEnd} r1={0.082} r2={0.066} material={pants} capB shadow />
                <group name={`Shin_${side}`} position={r.thighEnd} quaternion={r.shinLocalQ} ref={(g) => { rig.current.shin[i] = g; }}>
                  <Limb name="pants" a={ORIGIN} b={r.shinEnd} r1={0.063} r2={0.058} material={pants} />
                  <Limb name="sock" a={r.shinEnd} b={r.sockEnd} r1={0.036} r2={0.033} material={sock} />
                  <mesh name="shoe" geometry={UNIT_BALL()} material={shoe} position={r.foot} quaternion={r.footQ} scale={[0.052, 0.046, 0.13]} />
                  <mesh name="shoe" geometry={UNIT_BALL()} material={shoe} position={r.heel} quaternion={r.footQ} scale={[0.047, 0.044, 0.065]} />
                </group>
              </group>
            </group>
          );
        })}
        {/* quần phần hông nằm yên trên ghế */}
        <mesh name="pants" geometry={shell(-0.03, 0.135, 0.014)} material={pants} />

        {/* ----- Thân trên: xoay quanh hông (nghiêng, thở, xoay người) ----- */}
        <group name="Spine" position={SPINE_PIVOT} ref={(g) => { rig.current.spine = g; }}>
          <group name="Torso" position={SPINE_BACK}>
            {/* ----- Cổ + đầu trứng + tóc + mặt (cùng hệ toạ độ với đầu nên tóc luôn ôm khít) ----- */}
            <Limb name="skin" a={NECK_A} b={NECK_B} r1={0.046} r2={0.041} material={skin} />
            <group name="Neck" position={NECK_PIVOT} ref={(g) => { rig.current.neck = g; }}>
              <group name="NeckBase" position={NECK_BACK}>
                <group name="Head" position={[0, 1.235, -0.008]} rotation={[0.15, 0, 0]} scale={[0.86, 1, 1]}>
                  <mesh name="skin" geometry={HEAD()} material={skin} castShadow />
                  <mesh name="hair" geometry={HAIR_SIDES()} material={hair} />
                  <mesh name="hair" geometry={HAIR_TOP()} material={hair} castShadow />
                  {/* mái rẽ ngôi lệch, vuốt chếch sang một bên trán */}
                  <mesh name="hair" geometry={UNIT_BALL()} material={hair} position={[-0.02, 0.07, -0.066]} rotation={[0.5, 0.2, 0.1]} scale={[0.072, 0.02, 0.04]} />
                  <Face skin={skin} hair={hair} eye={M.eye} eyesRef={(g) => { rig.current.eyes = g; }} />
                </group>
              </group>
            </group>

            {/* ----- Tay: vai → bắp tay → khuỷu → cẳng tay → bàn tay ----- */}
            {SIDES.map((sd, i) => {
              const r = RIG[i];
              const side = sd.s > 0 ? "R" : "L";
              return (
                <group key={sd.s} name={`Arm_${side}`}>
                  <group name={`Upper_${side}`} position={sd.shoulder} quaternion={r.upperQ} ref={(g) => { rig.current.upper[i] = g; }}>
                    <Limb name="shirt" a={ORIGIN} b={r.upperEnd} r1={0.042} r2={0.038} material={shirt} capB />
                    {/* đầu tay áo bo tròn ngay tại khớp vai, nằm khuất dưới vai áo — liền một khối với thân */}
                    <Limb name="jacket" a={ORIGIN} b={r.upperEnd} r1={0.049} r2={0.045} material={jacket} capA capB />
                    <group name={`Fore_${side}`} position={r.upperEnd} quaternion={r.foreLocalQ} ref={(g) => { rig.current.fore[i] = g; }}>
                      <Limb name="skin" a={ORIGIN} b={r.foreEnd} r1={0.033} r2={0.027} material={skin} capB />
                      <mesh name="skin" geometry={UNIT_BALL()} material={skin} position={r.hand} quaternion={r.handQ} scale={[0.043, 0.024, 0.078]} />
                      <Limb name="skin" a={r.thumbA} b={r.thumbB} r1={0.014} r2={0.012} material={skin} capB />
                      {/* tay sơ mi chỉ lộ măng-sét dưới tay vest */}
                      <Limb name="shirt" a={ORIGIN} b={r.foreEnd} r1={0.038} r2={0.034} material={shirt} />
                      <Limb name="jacket" a={ORIGIN} b={r.cuffEnd} r1={0.045} r2={0.04} material={jacket} />
                    </group>
                  </group>
                </group>
              );
            })}

            {/* ----- Sơ mi trắng + cổ áo ----- */}
            <mesh name="shirt" geometry={shell(0.11, 0.52, SHIRT_DR)} material={shirt} />
            {/* Cổ sơ mi: chân cổ ôm quanh cổ → bẻ gập → hai vạt nhọn úp xuống ngực */}
            <mesh name="collar" geometry={SHIRT_COLLAR()} material={collarMat} />

            {/* ----- Cà vạt ----- */}
            <mesh name="tie" geometry={tieGeometry()} material={M.tie} />
            {/* nút thắt nằm gọn trong khe cổ áo, đầu trên ngả vào cổ */}
            <mesh name="tieKnot" geometry={TIE_KNOT()} material={M.tieKnot} position={[0, KNOT_Y, KNOT_Z]} rotation={[0.2, 0, 0]} />

            {/* ----- Áo vest: cài 2 cúc, mở cổ chữ V có ve áo ----- */}
            <mesh name="jacket" geometry={JACKET_BODY()} material={jacket} castShadow />
            <mesh name="jacket" geometry={lapelGeometry(1)} material={jacket} />
            <mesh name="jacket" geometry={lapelGeometry(-1)} material={jacket} />
            <mesh name="jacket" geometry={JACKET_COLLAR()} material={jacket} />
            {[0.215, 0.155].map((y) => (
              <mesh key={y} name="button" geometry={BUTTON()} material={M.button} position={surfacePoint(y, Math.PI, JACKET_DR + 0.003)} rotation={[Math.PI / 2, 0, 0]} />
            ))}

            {/* ----- Huy hiệu Trường ĐH Bình Dương trên ngực trái áo vest ----- */}
            <Badge dr={JACKET_DR} />
          </group>
        </group>
      </group>
    </group>
  );
}
