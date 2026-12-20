import { Component, lazy, type ErrorInfo, type ReactNode } from "react";
import { Button, Result } from "antd";

const load = () => import("@/features/room3d/MeetingRoom3D").then((m) => ({ default: m.MeetingRoom3D }));

/** Three.js nặng ~1 MB nên chỉ tải khi cần (dùng chung cho tab Sơ đồ chỗ ngồi và sân khấu Trong cuộc họp). */
export const MeetingRoom3D = lazy(load);

/** Tải trước phần 3D lúc trình duyệt rảnh — bấm sang tab 3D là có ngay, không chờ tải ~1 MB. */
export function prefetchRoom3D() {
  const run = () => void load().catch(() => {});
  if ("requestIdleCallback" in window) window.requestIdleCallback(run, { timeout: 4000 });
  else setTimeout(run, 2000);
}

function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/**
 * Bắt lỗi khi dựng phòng 3D (tải phần 3D bị rớt mạng, máy/trình duyệt chưa bật tăng tốc đồ hoạ WebGL...)
 * để hiện thông báo + nút thử lại, thay vì cả khung trắng xoá.
 */
export class Room3DBoundary extends Component<{ children: ReactNode; dark?: boolean }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn("[3D] Không dựng được phòng 3D:", error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const webgl = hasWebGL();
    return (
      <Result
        status="warning"
        style={this.props.dark ? { color: "#fff" } : undefined}
        title={webgl ? "Chưa tải được phòng 3D" : "Trình duyệt chưa bật tăng tốc đồ hoạ (WebGL)"}
        subTitle={
          webgl
            ? "Có thể do mạng chậm khi tải lần đầu. Bấm Tải lại để thử lần nữa."
            : "Mở Chrome → Cài đặt → Hệ thống → bật “Sử dụng tính năng tăng tốc đồ hoạ”, rồi khởi động lại Chrome."
        }
        extra={
          <Button type="primary" onClick={() => window.location.reload()}>
            Tải lại
          </Button>
        }
      />
    );
  }
}
