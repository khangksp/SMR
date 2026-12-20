/**
 * Công cụ (chỉ chạy lúc phát triển, không nằm trong bản build): dựng avatar bằng code
 * (`ProceduralAttendee`, tư thế ngồi) rồi xuất ra GLB THÔ để Blender tối ưu tiếp
 * (tools/avatar/optimize_attendee.py). Mở: npm run dev → http://localhost:5173/tools/avatar/export-attendee.html
 * Xong thì bấm "Tải GLB thô" (hoặc script đọc window.__glbBase64).
 */
import { Canvas } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";

import { ProceduralAttendee } from "../../src/features/room3d/Attendee";

declare global {
  interface Window {
    __glbBase64?: string;
    __glbError?: string;
  }
}

function toBase64(buf: ArrayBuffer) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function Exporter() {
  const holder = useRef<THREE.Group>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      const body = holder.current?.getObjectByName("Body");
      const status = document.getElementById("status")!;
      if (!body) {
        window.__glbError = "Không thấy nút Body";
        status.textContent = window.__glbError;
        return;
      }
      let tris = 0;
      let meshes = 0;
      body.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        meshes += 1;
        const g = m.geometry;
        tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
      });
      new GLTFExporter().parse(
        body,
        (res) => {
          const buf = res as ArrayBuffer;
          window.__glbBase64 = toBase64(buf);
          status.textContent = `Xong: ${meshes} khối, ${Math.round(tris)} tam giác, ${(buf.byteLength / 1024).toFixed(0)} KB`;
          const a = document.createElement("a");
          a.href = URL.createObjectURL(new Blob([buf], { type: "model/gltf-binary" }));
          a.download = "attendee_raw.glb";
          a.textContent = " — Tải GLB thô";
          status.appendChild(a);
        },
        (err) => {
          window.__glbError = String(err);
          status.textContent = `Lỗi: ${err}`;
        },
        { binary: true, onlyVisible: true },
      );
    }, 600);
    return () => clearTimeout(t);
  }, []);
  return (
    <group ref={holder}>
      <ProceduralAttendee position={[0, 0, 0]} rotationY={0} seed="export" />
    </group>
  );
}

createRoot(document.getElementById("root")!).render(
  <Canvas camera={{ position: [0, 1.1, -2.2], fov: 40 }}>
    <ambientLight intensity={0.8} />
    <directionalLight position={[2, 3, -2]} intensity={1.5} />
    <Exporter />
  </Canvas>,
);
