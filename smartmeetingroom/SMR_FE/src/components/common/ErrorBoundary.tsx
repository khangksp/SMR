import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button, Result, Typography } from "antd";

interface Props {
  children: ReactNode;
  /** Đổi giá trị này (vd đường dẫn trang) thì tự thử vẽ lại — chuyển trang khác là hết màn báo lỗi. */
  resetKey?: string;
  /** Toàn màn hình (bọc ngoài cùng) hay chỉ phần nội dung (header, menu vẫn dùng được). */
  fullPage?: boolean;
}

interface State {
  error: Error | null;
}

/** Lỗi nạp phần mã chia nhỏ (vd phòng 3D) khi máy chủ vừa cập nhật bản web mới (tên file có mã băm đổi) — tải lại trang là hết. */
export function isStaleChunkError(error: unknown) {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return /dynamically imported module|Importing a module script failed/i.test(msg);
}

/**
 * Bắt lỗi khi vẽ giao diện: không có lớp này thì chỉ một lỗi nhỏ ở một trang là React gỡ CẢ cây → trang trắng.
 * Hiện thông báo + nút tải lại thay vì để trắng; chuyển sang trang khác (resetKey đổi) thì tự thử lại.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[ErrorBoundary] Lỗi khi hiển thị trang:", error, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const stale = isStaleChunkError(error);
    return (
      <div style={this.props.fullPage ? { minHeight: "100vh", display: "grid", placeItems: "center" } : undefined}>
        <Result
          status="warning"
          title={stale ? "Hệ thống vừa được cập nhật" : "Trang này gặp lỗi khi hiển thị"}
          subTitle={
            stale
              ? "Tải lại trang để dùng bản mới nhất."
              : "Bạn có thể tải lại trang hoặc chuyển sang mục khác. Nếu lỗi lặp lại, hãy báo quản trị viên kèm nội dung bên dưới."
          }
          extra={[
            <Button key="reload" type="primary" onClick={() => window.location.reload()}>
              Tải lại trang
            </Button>,
            <Button key="home" onClick={() => window.location.assign("/")}>
              Về trang chủ
            </Button>,
          ]}
        >
          {!stale && (
            <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 0 }} copyable>
              {error.message}
            </Typography.Paragraph>
          )}
        </Result>
      </div>
    );
  }
}
