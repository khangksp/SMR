import { type Dispatch, memo, type SetStateAction, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { OrbitControls } from "@react-three/drei";
import { EyeInvisibleOutlined, EyeOutlined } from "@ant-design/icons";
import { DeploymentUnitOutlined, RollbackOutlined, VideoCameraOutlined } from "@ant-design/icons";
import { Button, Segmented, Slider, Space, Spin, Typography } from "antd";

import type { SeatingAssignment } from "@/types";

import { EntranceControl, EntranceProvider } from "./arrival/entrance";
import { FovRig, fitLens, LiveVideoPlane, useStreamImage } from "./LiveCamera";
import { tabletKey, tabletProgress } from "./WritingTablet";
import { NavGridWarmup, WalkingAttendee } from "./arrival/WalkingAttendee";
import { getRoomPlan } from "./plans";
import { a1Scene } from "./rooms/a1";
import type { CameraCalib } from "./cameraSolve";
import type { PlacedSeat, RealCameraPose, RoomScene, Seat, SceneViewKey, ViewDef, ViewKey } from "./rooms/types";
import { RenderPauseGate } from "./RenderPauseGate";
import { InstanceBatchProvider, MergeStatic } from "./batching";
import { QualityGovernor, useQualityDpr } from "./quality";
import { setSceneSeats, setSceneSpeaker } from "./readingStore";
import { SeatLabel } from "./SeatLabel";
import { ShotDirector } from "./ShotDirector";
import { type TvCameraState, type TvPerson, TvScreen, type TvShare } from "./TvScreen";
import { type PickerTile, type SnapshotFn, SnapshotTaker, TvMonitorOverlay } from "./ViewPicker";
import { pushIntoWalkArea } from "./walkArea";
import { tableFootprint } from "./extraSeats";
import { snapToTable } from "./tableGeometry";

const { Text } = Typography;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
/** Độ nét mặc định khi bộ tự chỉnh chất lượng chưa chọn (hằng số: mảng mới mỗi lần dựng làm R3F đặt lại độ nét). */
const CANVAS_DPR: [number, number] = [1, 1.5];

/** Chỗ ngồi cũ của một người (để đổi ghế thì đứng dậy từ đúng chỗ đó). */
interface SeatSpot {
  seatId: string;
  x: number;
  z: number;
  rotationY: number;
}

/** Một người đang trên đường tới ghế `seatId`: từ cửa vào (không có `from`) hoặc từ ghế cũ sang. */
interface Arrival {
  seatId: string;
  from?: SeatSpot;
}

export interface Room3DViewProps {
  seats: Seat[];
  assignments: SeatingAssignment[];
  /** user_id → đã điểm danh có mặt chưa (để tô ghế xanh / xám như sơ đồ 2D và màn hình TV).
   *  `undefined` = danh sách điểm danh chưa tải xong (chưa so được ai MỚI vào). */
  presentUserIds?: Set<number>;
  /** Người đang phát biểu — làm nổi bật ghế + bật đèn micro. */
  speakingUserId?: number | null;
  /** user_id → micro đang MỞ. Dùng để bật đèn báo trên micro của đúng người đó. */
  micOnUserIds?: Set<number>;
  /** user_id → đang chờ phát biểu (đã xin, chưa được mời) — avatar giơ tay. */
  handRaisedUserIds?: Set<number>;
  /** Số tài liệu (+ chương trình họp) của cuộc họp — sấp giấy trên bàn dày theo. 0 = không đặt giấy. */
  docCount?: number;
  /** Hiện tên trên đầu từng chỗ ngồi — do nơi nhúng điều khiển (vd nút ở màn Trong cuộc họp). Không truyền thì
   *  dùng nút "Ẩn tên ghế" trên thanh công cụ của chính cảnh. */
  showLabels?: boolean;
  /** true = chỉ còn khung cảnh, bỏ thanh công cụ và chú giải — dùng khi nhúng vào sân khấu họp. */
  compact?: boolean;
  height?: number | string;
  /** Bấm vào ghế còn TRỐNG. Có truyền thì ghế mới bấm được; không truyền thì cảnh chỉ để xem. */
  onSeatClick?: (seat: Seat) => void;
  /** Bấm vào ghế ĐÃ có người. */
  onSeatRelease?: (assignment: SeatingAssignment) => void;
  /** User đang đăng nhập — ghế của chính mình được viền sáng cho dễ nhận ra. */
  currentUserId?: number;
  /** Phòng nào được dựng. Mặc định A1 để các chỗ gọi cũ giữ nguyên hành vi. */
  scene?: RoomScene;
  /** Luồng MJPEG camera thật của phòng (đã kèm vé). Có + phòng khai `realCamera` thì mới có góc
   *  "Camera thật", ô hình nhỏ và biển tên đè lên hình thật. */
  cameraStreamUrl?: string | null;
  /** Kết quả căn camera đã lưu của phòng (Room.camera_calib) — thay vị trí ước lượng sẵn trong mô hình. */
  cameraCalib?: CameraCalib | null;
  /** Chế độ căn camera: bấm vào cảnh trả về toạ độ điểm 3D trúng chuột. */
  onScenePick?: (point: [number, number, number]) => void;
  /** Điểm đã chấm khi căn camera — vẽ chấm đánh số trong cảnh. */
  markers?: { position: [number, number, number]; label: string; color?: string }[];
  /** Ép góc nhìn từ bên ngoài (vd xem thử kết quả căn ở góc "camera"). */
  forcedView?: ViewKey | null;
  /** (Cũ) ô hình trực tiếp ở góc — nay hình camera chiếu trên TV trong phòng nên prop này không còn tác dụng. */
  hidePip?: boolean;
  /** Người đang có mặt (cả dự từ xa) cho màn TV kiểu Meet khi phòng không có / mất camera. Không truyền thì lấy người
   *  đã ngồi ghế. */
  tvPeople?: { userId: number; name: string; remote: boolean }[];
  /** Dòng tiêu đề trên màn TV (tên phòng). */
  tvTitle?: string;
  /** Màn hình đang được chia sẻ trong cuộc họp → TV chiếu ngay (thay camera / lưới người dự). */
  share?: TvShare | null;
  /** Bấm TV lúc đang chiếu màn hình chia sẻ (nơi nhúng phóng to cho xem rõ). */
  onShareClick?: () => void;
  /** Camera tự lia vào người đang nói (chỉ ở chế độ gọn — sân khấu Trong cuộc họp). */
  autoDirector?: boolean;
}

/**
 * Mô hình 3D phòng họp A1 (`PhongHopA1/` là ảnh gốc dùng để dựng). Cảnh lấy dữ liệu từ ĐÚNG sơ đồ
 * chỗ ngồi 2D của cuộc họp, nên ai ngồi đâu, ai đã điểm danh, ai đang phát biểu đều khớp với tab
 * "Sơ đồ chỗ ngồi" mà không phải nhập lại lần nào.
 *
 * Nhân vật hiện là khối dáng người tối giản — bước tiếp theo theo kế hoạch là thay bằng avatar glTF.
 */
/** Màn cảm ứng (điện thoại, máy tính bảng) — đổi chữ hướng dẫn thao tác chuột thành thao tác ngón tay */
const COARSE_POINTER = typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;

export function Room3DView({
  seats,
  assignments,
  presentUserIds,
  speakingUserId,
  micOnUserIds,
  handRaisedUserIds,
  docCount = 0,
  showLabels: showLabelsProp,
  compact = false,
  height = 520,
  onSeatClick,
  onSeatRelease,
  currentUserId,
  scene = a1Scene,
  cameraStreamUrl,
  cameraCalib,
  onScenePick,
  markers,
  forcedView,
  tvPeople,
  tvTitle,
  share = null,
  onShareClick,
  autoDirector = false,
}: Room3DViewProps) {
  const [view, setView] = useState<ViewKey>("overview");
  // Góc "Camera thật": 1 = toàn hình thật, 0 = toàn cảnh 3D, ở giữa = trượt mờ hai lớp.
  const [liveMix, setLiveMix] = useState(1);
  // Hình camera trên TV: không ra hình (camera tắt, mất mạng) → TV chiếu lưới người dự, 30 giây sau tự thử lại.
  const [camState, setCamState] = useState<TvCameraState>("none");
  const [camRetry, setCamRetry] = useState(0);
  useEffect(() => {
    if (camState !== "error") return;
    const t = window.setTimeout(() => setCamRetry((n) => n + 1), 30000);
    return () => window.clearTimeout(t);
  }, [camState]);
  // Màn hình TV phóng to (bấm TV lúc không có camera) + ảnh xem trước từng góc; null = đang đóng
  const [picker, setPicker] = useState<Partial<Record<ViewKey, string>> | null>(null);
  const snapshotRef = useRef<SnapshotFn | null>(null);
  // Đang quay cận người nói (ShotDirector) → chỉ hiện tên người được quay, tên người ngồi sát máy khỏi che hình
  const [shotIds, setShotIds] = useState<number[] | null>(null);
  const pose: (RealCameraPose & { up?: [number, number, number]; k1?: number; k2?: number }) | undefined =
    cameraCalib ?? scene.realCamera;
  const liveCamera = pose && cameraStreamUrl ? { pose, url: cameraStreamUrl } : null;
  // TV và góc "Camera thật" đọc chung một luồng; đổi `r` là mở lại luồng (thử lại sau khi camera mất kết nối)
  const streamUrl = liveCamera ? `${liveCamera.url}${liveCamera.url.includes("?") ? "&" : "?"}r=${camRetry}` : null;
  // khung hình camera cho ô "Camera thật" trong bảng chọn góc nhìn (chỉ giữ luồng khi bảng đang mở)
  const pickerStreamImg = useStreamImage(picker && streamUrl ? streamUrl : null);
  // Độ nắn hiển thị + kích thước tấm hình camera thật (LiveCamera.fitLens), tính theo kết quả căn camera.
  const lensFit = useMemo(() => fitLens(pose?.fov ?? 48, pose?.k1, pose?.k2), [pose]);
  const [ownLabels, setShowLabels] = useState(true);
  const showLabels = showLabelsProp ?? ownLabels;
  const [hoveredSeatId, setHoveredSeatId] = useState<string | null>(null);
  // độ nét do bộ tự chỉnh chất lượng chọn theo sức máy (quality.tsx)
  const qualityDpr = useQualityDpr();
  const interactive = !!(onSeatClick || onSeatRelease);

  // Con trỏ chuột đổi thành bàn tay khi rê lên ghế bấm được. Phải dọn ở cleanup, nếu không rời
  // trang lúc đang hover là con trỏ kẹt mãi ở hình bàn tay.
  useEffect(() => {
    if (!interactive) return;
    document.body.style.cursor = hoveredSeatId ? "pointer" : "";
    return () => {
      document.body.style.cursor = "";
    };
  }, [hoveredSeatId, interactive]);

  // bấm ghế: hàm ổn định (SeatSlot memo), luôn gọi handler mới nhất của nơi dùng
  const seatHandlers = useRef({ onSeatClick, onSeatRelease });
  useLayoutEffect(() => {
    seatHandlers.current = { onSeatClick, onSeatRelease };
  });
  const pickSeat = useCallback((it: PlacedSeat) => {
    if (it.assignment) seatHandlers.current.onSeatRelease?.(it.assignment);
    else seatHandlers.current.onSeatClick?.(it.seat);
  }, []);
  const prevItems = useRef(new Map<string, PlacedSeat>());
  const placed = useMemo(() => {
    const { width: aw, length: al, offsetZ, offsetX = 0 } = scene.layoutArea;
    const world = seats.map((s) => ({
      seat: s,
      x: (s.x / 100 - 0.5) * aw + offsetX,
      z: (s.y / 100 - 0.5) * al + offsetZ,
    }));
    // Bàn chính chỉ dựng theo ghế ngồi ở bàn; ghế thêm ngồi vào ghế có sẵn trong phòng
    const extra = getRoomPlan(scene.key)?.extraSpots?.(seats) ?? [];
    const points = world.filter((_, i) => !extra[i]).map((w) => ({ x: w.x, z: w.z }));
    // Ghế kéo thêm lên bàn trong cuộc họp không làm bàn dài/phình ra (xem extraSeats.ts::tableFootprint)
    const footprint = tableFootprint(
      world.map((w) => ({ x: w.x, z: w.z, pulled: w.seat.pulled })),
      extra,
    );
    if (!footprint) return null;

    // Ghép người vào ghế theo NHÃN ghế, không phải theo id: BE lưu SeatingAssignment.vi_tri bằng
    // nhãn hiển thị ("Chủ trì", "A1"), còn seat.id là khoá nội bộ ("seat_chu_tri", "seat_a1").
    // Sơ đồ 2D cũng ghép theo nhãn (xem SeatingChartVisual.tsx::assignmentByLabel).
    const bySeatLabel = new Map(assignments.map((a) => [a.vi_tri, a]));

    const items = world.map((w, i) => {
      const spot = extra[i];
      const snapped = spot
        ? { x: spot.x, z: spot.z, rotationY: spot.rotationY }
        : scene.seatRotation
        ? { rotationY: scene.seatRotation({ x: w.x, z: w.z }, points) }
        : snapToTable({ x: w.x, z: w.z }, footprint);
      const assignment = bySeatLabel.get(w.seat.label) ?? null;
      const userId = assignment?.user_id ?? null;
      const present = userId != null && !!presentUserIds?.has(userId);
      const speaking = userId != null && userId === speakingUserId;
      const micOn = userId != null && !!micOnUserIds?.has(userId);
      const handRaised = userId != null && !!handRaisedUserIds?.has(userId);
      return {
        ...w,
        ...snapped,
        extra: !!spot,
        assignment,
        present,
        speaking,
        micOn,
        handRaised,
        docCount,
      } as PlacedSeat;
    });
    // Chỗ nào không đổi gì thì giữ NGUYÊN đối tượng cũ → SeatSlot (memo) khỏi dựng lại: đổi người nói / bật mic /
    // có người vào chỉ dựng lại đúng chỗ đó, không phải cả phòng (đo A1 19 người: khựng 50–70 ms mỗi lần đổi).
    const prev = prevItems.current;
    const shared = items.map((it) => {
      const old = prev.get(it.seat.id);
      return old && sameSeat(old, it) ? old : it;
    });
    prevItems.current = new Map(shared.map((it) => [it.seat.id, it]));
    // Mọi người có mặt quay đầu nhìn về phía người đang phát biểu (nhân vật đọc thẳng từ readingStore)
    const speaker = shared.find((it) => it.speaking && it.present);
    const speakerAt: [number, number] | null = speaker ? [speaker.x, speaker.z] : null;
    // Chỗ ngồi của từng người có mặt — không ai có lượt phát biểu thì cả phòng nhìn về người đang thực sự nói
    const seatOf = new Map<number, [number, number]>();
    for (const it of shared) {
      const uid = it.assignment?.user_id;
      if (uid != null && it.present) seatOf.set(uid, [it.x, it.z]);
    }
    return { footprint, items: shared, tableItems: shared.filter((it) => !it.extra), speakerAt, seatOf };
  }, [seats, assignments, presentUserIds, speakingUserId, micOnUserIds, handRaisedUserIds, docCount, scene]);
  useLayoutEffect(() => {
    setSceneSpeaker(placed?.speakerAt ?? null);
    setSceneSeats(placed?.seatOf ?? new Map());
  }, [placed]);
  useLayoutEffect(
    () => () => {
      setSceneSpeaker(null);
      setSceneSeats(new Map());
    },
    [],
  );

  // ---- Người MỚI có mặt thì đi từ cửa vào ghế thay vì hiện ra tại chỗ ----
  // Mốc so sánh lấy lúc dữ liệu đã đủ (sơ đồ ghế + danh sách điểm danh): ai có mặt từ trước khi mở
  // trang thì ngồi sẵn, chỉ người chuyển sang "có mặt" SAU đó (hoặc vừa được gán ghế khi đã có mặt)
  // mới đi bộ vào. Không có mốc này thì vừa mở trang cả phòng đã kéo nhau đi vào.
  // Người ĐANG NGỒI mà bị xếp sang ghế khác thì không ra cửa vào lại: đứng dậy tại ghế cũ, đi sang
  // ghế mới rồi ngồi xuống (`from` = ghế cũ).
  const entranceControl = useMemo(() => new EntranceControl(), []);
  const seenRef = useRef<{ present: Map<string, boolean>; seatOf: Map<number, SeatSpot>; sitting: PlacedSeat[] } | null>(null);
  const [arrivals, setArrivals] = useState<Arrival[]>([]);
  /** Người đang ngồi mà không còn chỗ nào (báo vắng → máy chủ trả ghế trước, danh sách có mặt tới sau): đứng dậy
   *  ở ghế đang ngồi, đi ra cửa. */
  const [leavers, setLeavers] = useState<PlacedSeat[]>([]);
  useEffect(() => {
    if (!placed || !presentUserIds || !scene.entrance) return;
    const prev = seenRef.current;
    const present = new Map<string, boolean>();
    const seatOf = new Map<number, SeatSpot>();
    const fresh: Arrival[] = [];
    for (const it of placed.items) {
      const uid = it.assignment?.user_id;
      const key = `${it.seat.id}|${uid ?? ""}`;
      present.set(key, it.present);
      if (it.present && uid != null) {
        seatOf.set(uid, { seatId: it.seat.id, x: it.x, z: it.z, rotationY: it.rotationY });
      }
      if (prev && it.present && !prev.present.get(key)) {
        const old = uid != null ? prev.seatOf.get(uid) : undefined;
        fresh.push({ seatId: it.seat.id, from: old && old.seatId !== it.seat.id ? old : undefined });
      }
    }
    const gone = (prev?.sitting ?? []).filter((it) => !seatOf.has(it.assignment!.user_id));
    seenRef.current = { present, seatOf, sitting: placed.items.filter((it) => it.present) };
    setLeavers((l) => {
      const stay = l.filter((it) => !seatOf.has(it.assignment!.user_id)); // vào lại thì thôi đi ra
      return gone.length || stay.length !== l.length ? [...stay, ...gone] : l;
    });
    if (fresh.length) {
      setArrivals((a) => [...a.filter((x) => !fresh.some((f) => f.seatId === x.seatId)), ...fresh]);
    }
  }, [placed, presentUserIds, scene.entrance]);
  const arrivingSeats = useMemo(() => new Set(arrivals.map((a) => a.seatId)), [arrivals]);
  const navKey = useMemo(
    () => (placed ? placed.items.map((i) => `${i.x.toFixed(2)},${i.z.toFixed(2)}`).join(";") : ""),
    [placed],
  );
  const navBounds = useMemo(
    () => ({
      minX: -scene.dims.width / 2,
      maxX: scene.dims.width / 2,
      minZ: -scene.dims.length / 2,
      maxZ: scene.dims.length / 2,
    }),
    [scene],
  );

  /**
   * Góc nhìn đặt sẵn. "Chỗ chủ trì" là góc nhìn THỨ NHẤT từ đúng ghế chủ trì nhìn vào phòng — lấy
   * toạ độ ghế thật rồi đẩy ra trước mặt một chút để không bị chính lưng ghế che, chỉ còn thấy micro.
   */
  const sceneViews = useMemo<Record<SceneViewKey, ViewDef>>(() => {
    const seatOfChair =
      placed?.items.find((i) => /chu_?tri|chủ trì/i.test(`${i.seat.id} ${i.seat.label}`)) ??
      placed?.items.reduce((a, b) => (b.z > a.z ? b : a));

    const chairEye: [number, number, number] = seatOfChair
      ? [
          seatOfChair.x - Math.sin(seatOfChair.rotationY) * 0.34,
          1.22, // tầm mắt người ngồi
          seatOfChair.z - Math.cos(seatOfChair.rotationY) * 0.34,
        ]
      : [0, 1.22, 4.2];

    return scene.views({
      footprint: placed?.footprint ?? { halfWidth: 1, frontArcZ: -1, backArcZ: 1 },
      items: placed?.items ?? [],
      chairEye,
    });
  }, [placed, scene]);
  const views = useMemo<Partial<Record<ViewKey, ViewDef>>>(
    () =>
      liveCamera
        ? {
            ...sceneViews,
            camera: {
              position: liveCamera.pose.position,
              target: liveCamera.pose.target,
              up: liveCamera.pose.up,
              fov: liveCamera.pose.fov,
              label: "Camera thật",
              locked: true,
            },
          }
        : sceneViews,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sceneViews, !!liveCamera, pose],
  );
  // Camera hết vé / cuộc họp kết thúc giữa chừng → quay về góc mặc định
  const wanted = forcedView ?? view;
  const activeView: ViewKey = views[wanted] ? wanted : "overview";

  // Tách thành 3 số rồi mới gói lại: `views` dựng lại mỗi khi dữ liệu realtime đổi, mảng mới mỗi lần
  // sẽ làm OrbitControls đặt lại điểm nhìn và xoá mất góc người dùng vừa kéo.
  const [tx, ty, tz] = views[activeView]!.target ?? scene.lookAt;
  const target = useMemo<[number, number, number]>(() => [tx, ty, tz], [tx, ty, tz]);

  // Người hiện trên màn TV kiểu Meet: người đang nói lên đầu, còn lại giữ thứ tự danh sách
  const tvList = useMemo<TvPerson[]>(() => {
    const base =
      tvPeople ??
      (placed?.items ?? [])
        .filter((it) => it.present && it.assignment)
        .map((it) => ({ userId: it.assignment!.user_id, name: it.assignment!.user?.ho_va_ten ?? it.seat.label, remote: false }));
    const list = base.map((p) => ({
      ...p,
      speaking: p.userId === speakingUserId,
      micOn: !!micOnUserIds?.has(p.userId),
    }));
    return [...list.filter((p) => p.speaking), ...list.filter((p) => !p.speaking)];
  }, [tvPeople, placed, speakingUserId, micOnUserIds]);

  // Chụp ảnh xem trước SAU khi màn hình đã lật lên, mỗi nhịp một góc — chụp cả loạt lúc bấm thì hoạt ảnh bị khựng
  const shotTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(shotTimer.current), []);
  const takeShots = useCallback(() => {
    const keys = Object.keys(sceneViews) as SceneViewKey[];
    const next = (i: number) => {
      const key = keys[i];
      if (!key) return;
      const shot = snapshotRef.current?.([{ key, def: sceneViews[key], fallbackTarget: scene.lookAt }]);
      setPicker((p) => p && { ...p, ...shot });
      shotTimer.current = window.setTimeout(() => next(i + 1), 40);
    };
    next(0);
  }, [sceneViews, scene]);
  // Bấm vào TV: đang chiếu màn hình chia sẻ → phóng to màn hình đó; đang chiếu camera thật → xem camera lớn (có nút quay lại 3D); không thì mở màn hình họp phóng to
  const onTvClick = useCallback(() => {
    if (share && onShareClick) onShareClick();
    else if (camState === "ok" && views.camera) setView("camera");
    else setPicker({});
  }, [share, onShareClick, camState, views]);
  const pickerTiles = useMemo<PickerTile[]>(() => {
    if (!picker) return [];
    const tiles: PickerTile[] = (Object.keys(sceneViews) as SceneViewKey[]).map((key) => ({
      key,
      label: sceneViews[key].label,
      image: picker[key],
    }));
    if (views.camera) {
      let image: string | undefined;
      const img = pickerStreamImg;
      if (img && img.naturalWidth > 0) {
        try {
          const c = document.createElement("canvas");
          c.width = 360;
          c.height = Math.round((360 * img.naturalHeight) / img.naturalWidth);
          c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
          image = c.toDataURL("image/jpeg", 0.8);
        } catch {
          image = undefined;
        }
      }
      // chưa có khung hình nào (camera tắt / mất mạng) → ô mờ, bấm vào chỉ ra cảnh 3D đứng ở chỗ camera, dễ hiểu nhầm
      tiles.push({ key: "camera", label: views.camera.label, image, live: true, offline: !image && camState !== "ok" });
    }
    return tiles;
  }, [picker, sceneViews, views, pickerStreamImg, camState]);

  if (!placed) {
    return (
      <div
        style={{
          padding: 24,
          textAlign: "center",
          height: compact ? "100%" : undefined,
          display: compact ? "grid" : undefined,
          placeItems: compact ? "center" : undefined,
        }}
      >
        <Text type="secondary" style={compact ? { color: "rgba(255,255,255,0.55)" } : undefined}>
          Sơ đồ chỗ ngồi cần ít nhất 2 ghế thì mới dựng được phòng 3D.
        </Text>
      </div>
    );
  }

  const { footprint, items, tableItems } = placed;
  const cam = views[activeView]!;
  const locked = !!cam.locked;
  const cameraMode = activeView === "camera" && !!liveCamera;

  return (
    <div style={compact ? { height: "100%" } : undefined}>
      {/* Thanh điều khiển gom vào một dải xám nhạt cho ăn nhập với các nút ở đầu thẻ, thay vì
          mấy nút rời rạc trôi nổi trên nền trắng. */}
      <div
        style={{
          display: compact ? "none" : "flex",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
          padding: "8px 12px",
          marginBottom: 10,
          background: "#fafafa",
          border: "1px solid #f0f0f0",
          borderRadius: 10,
        }}
      >
        {/* điện thoại: 5 góc nhìn không vừa một hàng → cuộn ngang trong dải này, không đẩy cả trang */}
        <div style={{ maxWidth: "100%", overflowX: "auto", scrollbarWidth: "none" }}>
          <Segmented
            size="small"
            value={activeView}
            onChange={(v) => setView(v as ViewKey)}
            options={(Object.keys(views) as ViewKey[]).map((key) => ({
              value: key,
              label:
                key === "camera" ? (
                  <span>
                    <VideoCameraOutlined style={{ color: "#ff4d4f" }} /> {views[key]!.label}
                  </span>
                ) : (
                  views[key]!.label
                ),
            }))}
          />
        </div>
        {cameraMode && (
          <Space size={6} style={{ minWidth: 220 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              3D
            </Text>
            <Slider
              style={{ width: 130, margin: 0 }}
              min={0}
              max={100}
              value={Math.round(liveMix * 100)}
              onChange={(v) => setLiveMix(v / 100)}
              tooltip={{ formatter: (v) => `Hình thật ${v}%` }}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              Hình thật
            </Text>
          </Space>
        )}
        <Button
          type="link"
          size="small"
          style={{ padding: 0 }}
          icon={showLabels ? <EyeInvisibleOutlined /> : <EyeOutlined />}
          onClick={() => setShowLabels((v) => !v)}
        >
          {showLabels ? "Ẩn tên ghế" : "Hiện tên ghế"}
        </Button>
        <Text type="secondary" style={{ fontSize: 12, marginLeft: "auto" }}>
          {locked
            ? "Góc nhìn này đã khoá — chọn góc khác để xoay tự do"
            : COARSE_POINTER
              ? "Vuốt để xoay · chụm hai ngón để phóng to · kéo hai ngón để tịnh tiến"
              : "Kéo chuột để xoay · lăn để phóng to · chuột phải để tịnh tiến"}
        </Text>
      </div>

      <div
        style={{
          height: compact ? "100%" : height,
          borderRadius: compact ? 0 : 12,
          overflow: "hidden",
          background: "#0e1116",
          position: "relative",
        }}
      >
        {/* Đang xem camera thật mà không có thanh góc nhìn (chế độ gọn: sân khấu "Trong cuộc họp",
            màn TV) → nút quay về phòng 3D, đặt đúng chỗ ô "Trực tiếp" để bấm qua lại cùng một chỗ. */}
        {cameraMode && compact && (
          <Button
            icon={<DeploymentUnitOutlined />}
            onClick={() => setView("overview")}
            style={{
              position: "absolute",
              right: 12,
              bottom: 12,
              zIndex: 2,
              background: "rgba(15,17,22,0.72)",
              borderColor: "rgba(255,255,255,0.25)",
              color: "#fff",
              backdropFilter: "blur(4px)",
            }}
          >
            Quay lại phòng 3D
          </Button>
        )}

        {/* Đang xem một góc khác (chọn từ TV) ở chế độ gọn → chip nhỏ để về lại toàn cảnh */}
        {compact && !cameraMode && activeView !== "overview" && !forcedView && (
          <button
            type="button"
            className="stage-pill"
            onClick={() => setView("overview")}
            style={{ position: "absolute", left: 12, top: 52, zIndex: 3 }}
          >
            <RollbackOutlined /> {cam.label} · Về toàn cảnh
          </button>
        )}
        {picker && (
          <TvMonitorOverlay
            title={tvTitle ?? scene.label}
            people={tvList}
            tiles={pickerTiles}
            current={activeView}
            onOpened={takeShots}
            onPick={setView}
            onClosed={() => {
              window.clearTimeout(shotTimer.current);
              setPicker(null);
            }}
          />
        )}
        <Canvas
          // "percentage" = PCFShadowMap; three r186 đã bỏ PCFSoftShadowMap (mặc định của R3F).
          shadows="percentage"
          dpr={qualityDpr ?? CANVAS_DPR}
          camera={{ position: [...cam.position] as [number, number, number], fov: 48 }}
        >
          {/* lớp phủ phía trên đang chạy hoạt ảnh cần mượt (kẹp tài liệu) → tạm thôi vẽ cảnh */}
          <RenderPauseGate />
          <Suspense fallback={null}>
            {/* các bộ phận giống nhau (người, ghế, micro) vẽ chung một lệnh — xem batching.tsx */}
            <InstanceBatchProvider>
            <color attach="background" args={["#0e1116"]} />
            <CameraRig
              x={cam.position[0]}
              y={cam.position[1]}
              z={cam.position[2]}
              locked={locked}
              upX={cam.up?.[0] ?? 0}
              upY={cam.up?.[1] ?? 1}
              upZ={cam.up?.[2] ?? 0}
              lookAt={target}
            />

            <FovRig fov={cam.fov ?? 48} fit={cameraMode && liveCamera ? lensFit : undefined} />
            {cameraMode && streamUrl && <LiveVideoPlane url={streamUrl} opacity={liveMix} fit={lensFit} />}
            <SnapshotTaker apiRef={snapshotRef} />
            {/* Màn TV của phòng: camera thật hoặc lưới người dự kiểu Meet. Chế độ căn camera: TV không bấm được. */}
            {scene.tvScreen && (
              <TvScreen
                spec={scene.tvScreen}
                streamUrl={streamUrl}
                title={tvTitle ?? scene.label}
                people={tvList}
                share={share}
                onClick={onScenePick ? undefined : onTvClick}
                onCameraState={setCamState}
              />
            )}
            {markers?.map((m) => (
              <group key={m.label} position={m.position}>
                <mesh renderOrder={950}>
                  <sphereGeometry args={[0.05, 14, 10]} />
                  <meshBasicMaterial color={m.color ?? "#ff4d4f"} depthTest={false} />
                </mesh>
                <SeatLabel text={m.label} color={m.color ?? "#ff4d4f"} position={[0, 0.16, 0]} height={0.13} onTop />
              </group>
            ))}

            {/* Chế độ căn camera: bấm đâu trên cảnh thì báo toạ độ điểm đó (bỏ qua kính/vật trong suốt) */}
            <group
              onClick={
                onScenePick
                  ? (e) => {
                      e.stopPropagation();
                      const hit = e.intersections.find((h) => {
                        const m = (h.object as THREE.Mesh).material as THREE.Material | undefined;
                        return !(m && m.transparent && m.opacity < 0.6);
                      });
                      if (hit) onScenePick([hit.point.x, hit.point.y, hit.point.z]);
                    }
                  : undefined
              }
            >
            <EntranceProvider control={entranceControl}>
            <scene.Lights />
            {/* đồ đứng yên: gộp hẳn các khối cùng vật liệu (đổi chỗ ngồi → bàn đổi hình → gộp lại) */}
            <MergeStatic depsKey={scene.key}>
              <scene.Shell />
            </MergeStatic>
            <MergeStatic depsKey={`${scene.key}|${navKey}`}>
              <scene.Table footprint={footprint} items={tableItems} />
              {scene.Decor && <scene.Decor footprint={footprint} items={items} />}
            </MergeStatic>

            {items.map((it) => (
              <SeatSlot
                key={it.seat.id}
                it={it}
                scene={scene}
                arriving={it.present && arrivingSeats.has(it.seat.id)}
                isMine={currentUserId != null && it.assignment?.user_id === currentUserId}
                hovered={hoveredSeatId === it.seat.id}
                interactive={interactive}
                showLabels={
                  showLabels && (!shotIds || (it.assignment != null && shotIds.includes(it.assignment.user_id)))
                }
                cameraMode={cameraMode}
                setHovered={setHoveredSeatId}
                pick={pickSeat}
              />
            ))}

            {scene.entrance && <NavGridWarmup bounds={navBounds} navKey={navKey} />}
            {scene.entrance &&
              (() => {
                // người vào từ cửa đi nối đuôi nhau; người đổi ghế thì đứng dậy đi luôn
                let queued = 0;
                return arrivals.map(({ seatId, from }) => {
                  const it = items.find((i) => i.seat.id === seatId && i.present);
                  if (!it) return null;
                  // ghế cũ có bàn viết thì đẩy bàn ra xong mới đứng dậy
                  const delay = from ? (tabletProgress(tabletKey(from.x, from.z)) ? 1.7 : 0.1) : 0.3 + queued++ * 1.6;
                  return (
                    <WalkingAttendee
                      key={`${seatId}|${it.assignment?.user_id ?? ""}|${from?.seatId ?? "door"}`}
                      item={it}
                      from={from}
                      entrance={scene.entrance!}
                      bounds={navBounds}
                      navKey={navKey}
                      delay={delay}
                      seed={String(it.assignment?.user_id ?? it.seat.id)}
                      onDone={() => setArrivals((a) => a.filter((x) => x.seatId !== seatId))}
                    />
                  );
                });
              })()}
            {scene.entrance &&
              leavers.map((it, i) => (
                <WalkingAttendee
                  key={`leave|${it.seat.id}|${it.assignment!.user_id}`}
                  item={it}
                  from={it}
                  leave
                  entrance={scene.entrance!}
                  bounds={navBounds}
                  navKey={navKey}
                  delay={(tabletProgress(tabletKey(it.x, it.z)) === undefined ? 0.1 : 1.7) + i * 1.6}
                  seed={String(it.assignment!.user_id)}
                  onDone={() => setLeavers((l) => l.filter((x) => x !== it))}
                />
              ))}
            </EntranceProvider>
            </group>

            <OrbitControls
              makeDefault
              enabled={!locked}
              target={target}
              // Không cho ngước quá cao hay chúi xuống dưới sàn
              minPolarAngle={Math.PI / 7}
              maxPolarAngle={Math.PI / 2.05}
              minDistance={1.6}
              maxDistance={scene.layoutArea.length}
              // Kéo ngang giữ nguyên mặt phẳng sàn, đỡ bị "trôi" lên trời khi rê chuột phải
              screenSpacePanning={false}
              enableDamping
            />
            {/* camera tự lia theo người nói — đặt TRƯỚC CameraBounds để máy vẫn bị kẹp trong phòng */}
            <ShotDirector
              enabled={autoDirector && compact && !locked && !cameraMode && !onScenePick && !picker}
              items={items}
              viewKey={activeView}
              screen={share ? scene.tvScreen : null}
              tv={scene.tvScreen}
              arrivals={entranceControl}
              door={scene.entrance}
              lookAt={scene.lookAt}
              onShot={setShotIds}
            />
            <CameraBounds enabled={!locked} scene={scene} />
            </InstanceBatchProvider>
            {/* máy vẽ không kịp thì tự hạ độ nét + nhịp vẽ bóng đổ (quality.tsx) */}
            <QualityGovernor />
          </Suspense>
        </Canvas>
      </div>

      <Space wrap size={16} style={{ marginTop: 10, display: compact ? "none" : undefined }}>
        <Legend color={scene.palette.seatPresent} label="Đã điểm danh" />
        <Legend color={scene.palette.seatAssigned} label="Đã nhận ghế, chưa điểm danh" />
        <Legend color={scene.palette.seatEmpty} label="Ghế trống" />
        <Legend color={scene.palette.seatSpeaking} label="Đang phát biểu" />
      </Space>
    </div>
  );
}

/**
 * Kẹp camera và điểm nhìn vào trong phòng sau mỗi khung hình.
 *
 * Chạy ở useFrame ưu tiên mặc định (0), tức SAU `controls.update()` của drei (ưu tiên -1). Mỗi lần
 * update, OrbitControls đọc lại vị trí camera thật để tính toạ độ cầu, nên kẹp xong là lần xoay kế
 * tiếp tự tính từ vị trí đã kẹp — không bị giật hay đánh nhau với controls.
 */
/** Hai bản ghi chỗ ngồi giống hệt nhau (so nông từng trường) → giữ đối tượng cũ cho SeatSlot (memo) khỏi dựng lại. */
function sameSeat(a: PlacedSeat, b: PlacedSeat) {
  const keys = Object.keys(a) as (keyof PlacedSeat)[];
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}

/**
 * Một chỗ ngồi: ghế + người + micro + biển tên (của riêng từng phòng), nhãn tên, vòng sáng, vùng bắt chuột. memo:
 * chỉ dựng lại khi chính chỗ này đổi — đổi người nói, bật mic, có người vào… không kéo theo cả phòng.
 */
const SeatSlot = memo(function SeatSlot({
  it,
  scene,
  arriving,
  isMine,
  hovered,
  interactive,
  showLabels,
  cameraMode,
  setHovered,
  pick,
}: {
  it: PlacedSeat;
  scene: RoomScene;
  /** Người này đang trên đường đi vào → ghế còn trống, ngồi xuống xong mới thay bằng người ngồi yên. */
  arriving: boolean;
  isMine: boolean;
  hovered: boolean;
  interactive: boolean;
  showLabels: boolean;
  cameraMode: boolean;
  setHovered: Dispatch<SetStateAction<string | null>>;
  pick: (it: PlacedSeat) => void;
}) {
  const seatColor = it.speaking
    ? scene.palette.seatSpeaking
    : it.present
      ? scene.palette.seatPresent
      : it.assignment
        ? scene.palette.seatAssigned
        : scene.palette.seatEmpty;
  return (
    <group>
      {/* Mic đang mở → biểu tượng sóng nhấp nhô trên đầu, thấy ngay ai đang nói */}
      {it.present && (it.micOn || it.speaking) && (
        <MicLevel position={[it.x, scene.overlayY.mic, it.z]} speaking={it.speaking} />
      )}

      {/* Vùng bắt chuột: một khối trong suốt bao quanh ghế. Bắt trên cả cụm ghế (gồm
          chục mesh nhỏ) thì chuột hay lọt khe; một khối liền thì bấm đâu cũng trúng. */}
      {interactive && (
        <mesh
          position={[it.x, 0.5, it.z]}
          // ẩn (khỏi tốn một lệnh vẽ mỗi ghế) — tia chuột của three vẫn bắt trúng khối ẩn
          visible={false}
          onPointerOver={(e) => {
            e.stopPropagation();
            setHovered(it.seat.id);
          }}
          onPointerOut={() => setHovered((v) => (v === it.seat.id ? null : v))}
          onClick={(e) => {
            e.stopPropagation();
            pick(it);
          }}
        >
          <cylinderGeometry args={[0.33, 0.33, 1.05, 12]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}

      {/* Vòng sáng dưới chân ghế: khi rê chuột, và khi đó là ghế của chính mình */}
      {(hovered || isMine) && (
        <mesh position={[it.x, 0.012, it.z]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.3, 0.37, 28]} />
          <meshBasicMaterial
            color={hovered ? "#ffffff" : scene.palette.seatPresent}
            transparent
            opacity={hovered ? 0.9 : 0.55}
          />
        </mesh>
      )}

      {/* Ghế + đồ trước mặt người ngồi là của RIÊNG từng phòng: A1 ghế gỗ + micro cổ
          ngỗng + biển tên; ISRC ghế lưới đen, không có micro bàn. Người đang trên đường
          đi vào thì ghế còn trống — ngồi xuống xong mới thay bằng người ngồi yên. */}
      <scene.Seat
        item={arriving ? { ...it, present: false } : it}
        seatColor={seatColor}
      />

      {showLabels && (!cameraMode || it.present) && (
        <SeatLabel
          // còn đang đi vào thì ghế chưa có tên
          text={(!arriving && it.assignment?.user?.ho_va_ten) || it.seat.label}
          color={arriving ? scene.palette.seatEmpty : seatColor}
          position={[it.x, scene.overlayY.label, it.z]}
          onTop={cameraMode}
        />
      )}
    </group>
  );
});

function CameraBounds({ enabled, scene }: { enabled: boolean; scene: RoomScene }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as { target?: THREE.Vector3 } | null;
  useFrame(() => {
    if (!enabled) return; // góc "Nhìn bao quát" đứng ngoài trần nên phải bỏ qua vùng giới hạn
    const { target, cameraMargin, cameraYMin, center = { x: 0, z: 0 }, walkArea } = scene.bounds;
    const t = controls?.target;
    if (t) {
      t.x = clamp(t.x, center.x - target.x, center.x + target.x);
      t.z = clamp(t.z, center.z - target.z, center.z + target.z);
      t.y = clamp(t.y, target.yMin, target.yMax);
    }

    const maxX = scene.dims.width / 2 - cameraMargin;
    const maxZ = scene.dims.length / 2 - cameraMargin;
    const box = scene.bounds.cameraBox ?? { minX: -maxX, maxX, minZ: -maxZ, maxZ };
    camera.position.x = clamp(camera.position.x, box.minX, box.maxX);
    camera.position.z = clamp(camera.position.z, box.minZ, box.maxZ);
    if (walkArea) {
      [camera.position.x, camera.position.z] = pushIntoWalkArea(
        walkArea,
        camera.position.x,
        camera.position.z,
        cameraMargin,
      );
    }
    camera.position.y = clamp(camera.position.y, cameraYMin, scene.dims.height - 0.35);
  });

  return null;
}

/** Dời camera khi bấm nút góc nhìn — dịch camera tại chỗ thay vì dựng lại cả Canvas (dựng lại sẽ
 * tạo context WebGL mới mỗi lần bấm, vừa tốn vừa dễ chạm trần số context của trình duyệt). */
/**
 * Dời camera khi ĐỔI GÓC NHÌN.
 *
 * Nhận toạ độ bằng 3 SỐ RỜI chứ không nhận cả mảng: mảng là object mới sau mỗi lần render, nên hễ
 * có dữ liệu realtime nào đổi (bật/tắt mic, ai đó điểm danh) là effect chạy lại và giật camera về
 * góc mặc định, xoá sạch góc nhìn người dùng vừa chỉnh. So bằng số thì chỉ chạy lại khi toạ độ
 * thật sự khác.
 */
function CameraRig({
  x,
  y,
  z,
  locked,
  upX,
  upY,
  upZ,
  lookAt,
}: {
  x: number;
  y: number;
  z: number;
  locked: boolean;
  /** Hướng "lên" của khung hình, mặc định (0,1,0). Góc nhìn từ trên xuống phải đổi: A1 dùng
   *  (1,0,0) cho chiều dài phòng nằm ngang, ISRC dùng (0,0,−1) cho bảng tên nằm phía trên. */
  upX: number;
  upY: number;
  upZ: number;
  lookAt: [number, number, number];
}) {
  const { camera } = useThree();
  useEffect(() => {
    // Luôn đặt lại `up`: OrbitControls dựng sẵn phép quay theo up = trục Y, nên rời góc nhìn khoá
    // là phải trả về (0,1,0) ngay, không thì mọi thao tác xoay sau đó đều lệch trục.
    camera.up.set(upX, upY, upZ);
    camera.position.set(x, y, z);
    // Khi controls bị khoá thì không còn ai gọi lookAt mỗi khung hình nữa, phải tự ngắm một lần.
    if (locked) camera.lookAt(...lookAt);
    camera.updateProjectionMatrix();
    // lookAt là mảng mới mỗi lần render nên tách ra 3 số, không thì effect chạy lại liên tục và
    // camera bị kéo về chỗ cũ ngay khi người dùng vừa xoay.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [x, y, z, locked, upX, upY, upZ, camera, lookAt[0], lookAt[1], lookAt[2]]);
  return null;
}

/** Vẽ một lần cho mỗi màu rồi dùng lại — 19 chỗ ngồi không cần 19 canvas giống hệt nhau. */
const micBadgeTextures = new Map<string, THREE.CanvasTexture | null>();
const micWaveTextures = new Map<string, THREE.CanvasTexture | null>();

/** Huy hiệu micro: ô vuông bo góc, bên trong là hình cái micro trắng. */
function getMicBadgeTexture(color: string): THREE.CanvasTexture | null {
  const cached = micBadgeTextures.get(color);
  if (cached !== undefined) return cached;

  const size = 192;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    micBadgeTextures.set(color, null);
    return null;
  }

  const pad = 26;
  const box = size - pad * 2;

  // quầng sáng mờ quanh huy hiệu
  ctx.shadowColor = color;
  ctx.shadowBlur = 24;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(pad, pad, box, box, 34);
  ctx.fill();
  ctx.shadowBlur = 0;

  // hình cái micro
  const cx = size / 2;
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#ffffff";
  ctx.lineCap = "round";

  // thân micro (viên nhộng)
  ctx.beginPath();
  ctx.roundRect(cx - 15, 56, 30, 54, 15);
  ctx.fill();
  // vành ôm
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(cx, 100, 27, 0, Math.PI);
  ctx.stroke();
  // chân + đế
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(cx, 127);
  ctx.lineTo(cx, 142);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 17, 142);
  ctx.lineTo(cx + 17, 142);
  ctx.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  micBadgeTextures.set(color, texture);
  return texture;
}

/** Hai chùm sóng âm toả ra hai bên huy hiệu. */
function getMicWaveTexture(color: string): THREE.CanvasTexture | null {
  const cached = micWaveTextures.get(color);
  if (cached !== undefined) return cached;

  const w = 384;
  const h = 192;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    micWaveTextures.set(color, null);
    return null;
  }

  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  const cy = h / 2;
  [0, 1, 2].forEach((i) => {
    const r = 40 + i * 26;
    ctx.lineWidth = 12 - i * 2;
    ctx.globalAlpha = 1 - i * 0.25;
    // chùm bên phải
    ctx.beginPath();
    ctx.arc(w / 2 + 36, cy, r, -Math.PI * 0.3, Math.PI * 0.3);
    ctx.stroke();
    // chùm bên trái
    ctx.beginPath();
    ctx.arc(w / 2 - 36, cy, r, Math.PI * 0.7, Math.PI * 1.3);
    ctx.stroke();
  });
  ctx.globalAlpha = 1;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  micWaveTextures.set(color, texture);
  return texture;
}

/**
 * Huy hiệu micro nổi phía TRÊN nhãn tên: ô vuông bo góc có hình micro, hai bên là chùm sóng âm
 * phập phồng — kiểu chỉ báo "đang nói" quen thuộc trong game.
 *
 * Dựng bằng SPRITE (luôn quay mặt về camera) nên xoay cảnh kiểu gì cũng đọc được. Bản trước dựng
 * bằng khối 3D thật thì nhìn nghiêng là méo, lại còn che mất tên người ngồi.
 *
 * Hiệu ứng phập phồng làm bằng cách đổi TỈ LỆ và ĐỘ MỜ của sprite mỗi khung hình — không vẽ lại
 * canvas, nên gần như không tốn gì.
 */
function MicLevel({ position, speaking }: { position: [number, number, number]; speaking?: boolean }) {
  const color = speaking ? "#AD171C" : "#2fbf5f";
  const badge = getMicBadgeTexture(color);
  const wave = getMicWaveTexture(color);
  const waveRef = useRef<THREE.Sprite>(null);
  const badgeRef = useRef<THREE.Sprite>(null);

  useFrame((state) => {
    const pulse = (Math.sin(state.clock.elapsedTime * 5.5) + 1) / 2; // 0..1
    if (waveRef.current) {
      const k = 1 + pulse * 0.26;
      waveRef.current.scale.set(0.58 * k, 0.29 * k, 1);
      (waveRef.current.material as THREE.SpriteMaterial).opacity = 0.3 + pulse * 0.6;
    }
    if (badgeRef.current) {
      const k = 1 + pulse * 0.07;
      badgeRef.current.scale.set(0.19 * k, 0.19 * k, 1);
    }
  });

  return (
    <group position={position}>
      <sprite ref={waveRef} scale={[0.58, 0.29, 1]}>
        <spriteMaterial map={wave ?? undefined} transparent depthWrite={false} opacity={0.75} />
      </sprite>
      <sprite ref={badgeRef} scale={[0.19, 0.19, 1]} position={[0, 0, 0.001]}>
        <spriteMaterial map={badge ?? undefined} transparent depthWrite={false} />
      </sprite>
    </group>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <Space size={6}>
      <span style={{ width: 14, height: 14, borderRadius: 3, background: color, display: "inline-block" }} />
      <Text type="secondary" style={{ fontSize: 12 }}>
        {label}
      </Text>
    </Space>
  );
}

/** Dùng khi nhúng trong tab — bọc sẵn trạng thái chờ tải WebGL. */
export function Room3DFallback() {
  return (
    <div style={{ height: 320, display: "grid", placeItems: "center" }}>
      <Spin />
    </div>
  );
}
