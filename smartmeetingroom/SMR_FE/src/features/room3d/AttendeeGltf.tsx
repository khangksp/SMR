import { useGLTF } from "@react-three/drei";
import { Component, type ReactNode, Suspense, useLayoutEffect, useMemo } from "react";
import * as THREE from "three";

import {
  type AttendeeProps,
  ProceduralAttendee,
  DeskDocs,
  type RigRefs,
  makeOutfit,
  roleMaterials,
  useAttendeeActs,
} from "./Attendee";
import { useInstanceBatcher } from "./batching";

/**
 * Người dự họp nạp từ file glTF (`public/models/attendee.glb`) — bản tối ưu bằng Blender của chính avatar
 * dựng bằng code (ProceduralAttendee): cùng dáng, cùng khung xương, nhưng mỗi người ~33 khối / ~8.600 tam
 * giác thay vì ~62 khối / ~27.000 tam giác (xem tools/avatar/). Vật liệu gắn lại theo TÊN khối khi chạy nên
 * vest/cà vạt vẫn đổi theo từng người, vest vẫn sáng lên khi phát biểu, dáng ngồi/đứng/đi vẫn dùng applyMotion.
 *
 * Nạp lỗi (thiếu file, mạng hỏng…) thì tự quay về bản dựng bằng code — một lần lỗi là cả phiên dùng bản code.
 */
export const ATTENDEE_MODEL_URL = "/models/attendee.glb";
/** Đặt false để quay về hẳn bản dựng bằng code. */
const USE_GLTF = true;

let gltfBroken = false;

class GltfFallback extends Component<{ fallback: ReactNode; children: ReactNode }, { broken: boolean }> {
  state = { broken: gltfBroken };
  static getDerivedStateFromError() {
    gltfBroken = true;
    return { broken: true };
  }
  componentDidCatch(error: unknown) {
    console.warn("[Attendee] Không nạp được mô hình glTF, dùng bản dựng bằng code:", error);
  }
  render() {
    return this.state.broken ? this.props.fallback : this.props.children;
  }
}

/** Khối được đổ bóng (như bản dựng bằng code: đầu, tóc, đùi, áo vest). */
const SHADOW_ROLES = new Set(["skin", "hair", "pants", "jacket"]);

/** Tên nút trong file → vai trò: GLTFLoader bỏ dấu chấm của tên Blender ("skin.001" → "skin001"). */
const roleOf = (name: string) => name.replace(/\d+$/, "");

function GltfAttendee(props: AttendeeProps) {
  const { position, rotationY, speaking, seed = "" } = props;
  const { scene } = useGLTF(ATTENDEE_MODEL_URL, false, false);
  const outfit = useMemo(() => makeOutfit(seed), [seed]);

  // Mỗi người một bản sao cây nút (hình học vẫn dùng chung) + tham chiếu tới các khớp xương
  const { root, rig, meshes } = useMemo(() => {
    const copy = scene.clone(true);
    const refs: RigRefs = { body: null, thigh: [], shin: [], upper: [], fore: [] };
    const list: THREE.Mesh[] = [];
    copy.traverse((n) => {
      const m = n as THREE.Mesh;
      if (m.isMesh) {
        list.push(m);
        m.castShadow = SHADOW_ROLES.has(roleOf(m.name));
        return;
      }
      if (n.name === "Body") refs.body = n as THREE.Group;
      if (n.name === "Spine") refs.spine = n;
      if (n.name === "Neck") refs.neck = n;
      if (n.name === "Eyes") refs.eyes = n;
      const match = /^(Thigh|Shin|Upper|Fore)_([RL])$/.exec(n.name);
      if (match) {
        // RIG[0] là bên phải người đó (s = +1), RIG[1] bên trái — đúng thứ tự trong Attendee.tsx
        const i = match[2] === "R" ? 0 : 1;
        const key = match[1] === "Thigh" ? "thigh" : match[1] === "Shin" ? "shin" : match[1] === "Upper" ? "upper" : "fore";
        refs[key][i] = n as THREE.Group;
      }
    });
    return { root: copy, rig: refs, meshes: list };
  }, [scene]);

  // Vật liệu thật theo vai trò (đổi theo bộ đồ của người này / đang phát biểu)
  useMemo(() => {
    const M = roleMaterials(outfit, !!speaking);
    meshes.forEach((m) => {
      const mat = M[roleOf(m.name)];
      if (mat) m.material = mat;
    });
  }, [meshes, outfit, speaking]);

  // Cùng bộ phận + cùng vật liệu của mọi người trong phòng → một lệnh vẽ (xem batching.tsx). Khối gốc ẩn đi nhưng
  // khớp xương vẫn cử động như cũ; vật liệu đổi (bộ đồ khác) thì lô tự chia lại.
  const batcher = useInstanceBatcher();
  useLayoutEffect(() => batcher?.add(meshes), [batcher, meshes]);

  const act = useAttendeeActs(() => rig, props);

  return (
    // Hình học dùng chung giữa mọi người — dispose={null} để React không huỷ khi một người rời phòng.
    <group position={position} rotation={[0, rotationY, 0]} dispose={null} userData={{ noNav: true }}>
      <primitive object={root} dispose={null} />
      {/* sấp giấy trên bàn + tập đang cầm đọc — không nằm trong file glTF, dựng bằng code */}
      {props.desk && (props.docCount ?? 0) > 0 && <DeskDocs act={act} count={props.docCount ?? 0} desk={props.desk} />}
    </group>
  );
}

/** Người dự họp: bản glTF, chưa nạp xong / nạp lỗi thì hiện bản dựng bằng code. */
export function Attendee(props: AttendeeProps) {
  const fallback = <ProceduralAttendee {...props} />;
  if (!USE_GLTF || gltfBroken) return fallback;
  return (
    <GltfFallback fallback={fallback}>
      <Suspense fallback={fallback}>
        <GltfAttendee {...props} />
      </Suspense>
    </GltfFallback>
  );
}

if (USE_GLTF) useGLTF.preload(ATTENDEE_MODEL_URL, false, false);
