import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  AudioOutlined,
  CloseOutlined,
  DesktopOutlined,
  HourglassOutlined,
  LockOutlined,
  LoginOutlined,
  NotificationOutlined,
} from "@ant-design/icons";
import { Button } from "antd";

import { useSpeakingFloor } from "@/hooks/useSpeakingFloor";
import { chime } from "@/utils/chime";

import { CAN_CAPTURE_SCREEN } from "./stageActions";

/** Đã bấm đóng / đã kêu chuông (nhớ theo lượt, đổi thẻ hay đổi trang rồi quay lại không hiện lại lần nữa). */
const closed = new Set<string>();
const rung = new Set<string>();

/** Khung toàn màn hình chỉ vẽ phần tử BÊN TRONG nó → popup phải nằm trong đó, không thì không thấy. */
function useOverlayRoot() {
  const [root, setRoot] = useState<Element>(() => document.fullscreenElement ?? document.body);
  useEffect(() => {
    const onChange = () => setRoot(document.fullscreenElement ?? document.body);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  return root;
}

/**
 * Popup báo lượt phát biểu cho CHÍNH người đó, hiện trên mọi thẻ của trang cuộc họp (cả khi đang toàn màn hình hay
 * đang đọc kẹp tài liệu):
 *  - người trước đang nói, mình kế tiếp → "Sắp tới lượt bạn" để chuẩn bị;
 *  - tới lượt → "Tới lượt bạn phát biểu" kèm nút Bật mic / Chia sẻ màn hình;
 *  - hết lượt → báo ngắn là mic và chia sẻ đã khoá lại.
 */
export function TurnNotice({
  meetingId,
  onMic,
  onShare,
  onEnter,
}: {
  meetingId: number;
  onMic?: () => void;
  onShare?: () => void;
  /** Chưa ở trong phòng họp trực tuyến (đang xem thẻ khác) → nút đưa vào phòng. */
  onEnter?: () => void;
}) {
  const { mine, myTurn, isNext, isModerator, live, myMuted, session } = useSpeakingFloor(meetingId);
  const root = useOverlayRoot();
  const [, refresh] = useState(0);

  const kind = myTurn ? "now" : isNext ? "next" : null;
  const key = kind && mine ? `${mine.id}:${kind}` : null;
  // Đã bật mic hoặc đã chia sẻ rồi thì khỏi nhắc nữa
  const acted = kind === "now" && (!myMuted || (session != null && session.user_id === mine?.user_id));
  const open = !!key && !closed.has(key) && !acted;
  const shareBusy = session != null && session.user_id !== mine?.user_id; // người khác (thường là Chủ trì) đang chia sẻ
  const close = () => {
    if (key) closed.add(key);
    refresh((n) => n + 1);
  };

  useEffect(() => {
    if (!open || !key || !kind || rung.has(key)) return;
    rung.add(key);
    chime(kind);
  }, [open, key, kind]);

  // Đang xem cửa sổ khác: nhắc trên tên thẻ trình duyệt
  useEffect(() => {
    if (!open) return;
    const old = document.title;
    document.title = kind === "now" ? "🔔 Tới lượt bạn phát biểu" : "🔔 Sắp tới lượt bạn";
    return () => {
      document.title = old;
    };
  }, [open, kind]);

  // Vừa hết lượt: nút mic / chia sẻ biến mất thì phải nói vì sao
  const [ended, setEnded] = useState(false);
  const hadTurn = useRef(false);
  useEffect(() => {
    const lost = hadTurn.current && !myTurn;
    hadTurn.current = myTurn;
    if (!lost || isModerator || !live) return;
    setEnded(true);
    const t = window.setTimeout(() => setEnded(false), 5000);
    return () => window.clearTimeout(t);
  }, [myTurn, isModerator, live]);

  if (ended && !open) {
    return createPortal(
      <div className="turn-notice" role="status">
        <div className="turn-card turn-card--over">
          <LockOutlined /> Lượt phát biểu của bạn đã kết thúc. Mic và chia sẻ màn hình đã khoá lại.
        </div>
      </div>,
      root,
    );
  }
  if (!open) return null;

  const act = (fn: () => void) => () => {
    close();
    fn();
  };

  if (kind === "next") {
    return createPortal(
      <div className="turn-notice" role="alert">
        <div className="turn-card turn-card--next">
          <Badge icon={<HourglassOutlined />} />
          <div className="turn-body">
            <div className="turn-title">Sắp tới lượt bạn phát biểu</div>
            <div className="turn-text">
              <b>{mine?.cho_nguoi ?? "Người trước"}</b> đang phát biểu. Người này nói xong là tới bạn. Chuẩn bị nội dung, micro
              {CAN_CAPTURE_SCREEN ? " và màn hình cần chia sẻ" : ""} nhé.
            </div>
          </div>
          <Button type="primary" onClick={close}>
            Đã rõ
          </Button>
        </div>
      </div>,
      root,
    );
  }

  return createPortal(
    <div className="turn-notice turn-notice--center" role="alertdialog" aria-label="Tới lượt bạn phát biểu" onClick={close}>
      <div className="turn-card turn-card--now" onClick={(e) => e.stopPropagation()}>
        <Button type="text" className="turn-close" aria-label="Đóng" icon={<CloseOutlined />} onClick={close} />
        <Badge icon={<NotificationOutlined />} />
        <div className="turn-title">Tới lượt bạn phát biểu</div>
        <div className="turn-text">
          {onMic
            ? `Nút mic${onShare ? " và chia sẻ màn hình" : ""} đã mở cho bạn. Nói xong thì bấm “Nói xong” để nhường lượt cho người sau.`
            : "Vào phòng họp để bật mic và chia sẻ màn hình."}
        </div>
        <div className="turn-actions">
          {onMic && (
            <Button type="primary" size="large" icon={<AudioOutlined />} onClick={act(onMic)}>
              Bật mic
            </Button>
          )}
          {onShare && (
            <Button size="large" icon={<DesktopOutlined />} disabled={shareBusy} onClick={act(onShare)}>
              {shareBusy ? "Có người đang chia sẻ" : "Chia sẻ màn hình"}
            </Button>
          )}
          {!onMic && onEnter && (
            // không đóng popup: vào tới phòng thì nút Bật mic / Chia sẻ hiện ngay trong popup này
            <Button type="primary" size="large" icon={<LoginOutlined />} onClick={onEnter}>
              Vào phòng họp
            </Button>
          )}
        </div>
      </div>
    </div>,
    root,
  );
}

function Badge({ icon }: { icon: ReactNode }) {
  return <div className="turn-badge">{icon}</div>;
}
