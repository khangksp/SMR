import { AudioOutlined, CloudUploadOutlined } from "@ant-design/icons";
import { Alert, Button } from "antd";

import { useAuth } from "@/hooks/useAuth";
import { useSpeakingQueue } from "@/hooks/useSpeakingQueue";
import { useSpeakingTurnRecorder } from "@/hooks/useSpeakingTurnRecorder";

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

/**
 * Dải báo ghi âm lượt phát biểu, gắn ở đầu trang chi tiết cuộc họp đang diễn ra — ở TAB NÀO cũng
 * ghi (người phát biểu có thể đang mở tab Tài liệu để đọc). Không ghi thì không hiện gì.
 * Luôn gắn sẵn, chỉ tắt bằng `enabled`: gỡ ra lúc họp vừa kết thúc thì mất đoạn người ta đang nói dở.
 */
export function SpeakingTurnRecorderBar({ meetingId, enabled }: { meetingId: number; enabled: boolean }) {
  const { user } = useAuth();
  const { data: queue } = useSpeakingQueue(meetingId);
  const { phase, message, seconds, retry } = useSpeakingTurnRecorder({ meetingId, queue, userId: user?.id, enabled });
  // Được duyệt nhưng chưa tới lượt (Chủ trì duyệt nhiều người): nói rõ phải đợi ai
  const waiting = queue?.find((r) => r.user_id === user?.id && r.trang_thai === "DA_CHAP_NHAN" && r.dang_phat_bieu === false);

  if (enabled && waiting && phase === "idle") {
    return (
      <Alert
        type="info"
        showIcon
        icon={<AudioOutlined />}
        style={{ marginBottom: 12, position: "sticky", top: 0, zIndex: 5 }}
        message={`Bạn đã được đồng ý cho phát biểu — bạn nói sau ${waiting.cho_nguoi ?? "người đang phát biểu"}${waiting.luot ? ` (lượt ${waiting.luot})` : ""}.`}
        description="Người đó nói xong là tới lượt bạn. Lúc đó mic và chia sẻ màn hình mới mở, máy tự ghi âm lượt của bạn."
      />
    );
  }

  if (phase === "recording") {
    return (
      <Alert
        type={message ? "warning" : "error"}
        showIcon
        icon={<AudioOutlined />}
        style={{ marginBottom: 12, position: "sticky", top: 0, zIndex: 5 }}
        message={`Đang ghi âm lượt phát biểu của bạn · ${mmss(seconds)}`}
        description={message ?? "Hết lượt thì tự dừng và tải lên để AI chép lời."}
      />
    );
  }
  if (phase === "uploading") {
    return (
      <Alert
        type="success"
        showIcon
        icon={<CloudUploadOutlined />}
        style={{ marginBottom: 12 }}
        message="Đang gửi bản ghi lượt phát biểu…"
      />
    );
  }
  if (phase === "error" && message) {
    return (
      <Alert
        type="error"
        showIcon
        closable={!retry}
        style={{ marginBottom: 12 }}
        message={message}
        action={retry && <Button size="small" onClick={retry}>Gửi lại</Button>}
      />
    );
  }
  return null;
}
