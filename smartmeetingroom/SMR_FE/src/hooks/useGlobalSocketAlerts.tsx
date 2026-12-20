import { App, Button } from "antd";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";

import { ROUTES } from "@/constants/routes";
import { useSocketEvent } from "@/hooks/useSocketEvent";
import type { SupportRequest } from "@/types";
import { chime } from "@/utils/chime";

/**
 * Lắng nghe các sự kiện Socket.IO gửi tới ROOM CÁ NHÂN của user (BE join `user_<id>` ngay lúc
 * connect — không cần join_meeting) và báo ngay dù đang ở trang nào. Đặt 1 lần ở AppLayout.
 *
 * - support_request_created: Chủ trì/Thư ký/Hỗ trợ điều hành nhận toast khi có người cần hỗ trợ.
 * - speaking_turn: sắp tới lượt / tới lượt mình phát biểu mà đang ở trang khác → nhắc vào phòng họp.
 * - notification_created: làm mới chuông thông báo thay vì chờ refetchInterval 60s.
 */
export function useGlobalSocketAlerts() {
  const { notification } = App.useApp();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  useSocketEvent<SupportRequest>("support_request_created", (req) => {
    queryClient.invalidateQueries({ queryKey: ["support-requests", req.meeting_id] });
    const key = `support-request-${req.id}`;
    notification.warning({
      key,
      title: "Yêu cầu hỗ trợ mới",
      description: (
        <>
          <strong>{req.user?.ho_va_ten ?? `User #${req.user_id}`}</strong>: {req.noi_dung}
          {req.dia_diem && <div>Địa điểm: {req.dia_diem}</div>}
        </>
      ),
      duration: 0,
      placement: "topRight",
      actions: (
        <Button
          type="primary"
          size="small"
          onClick={() => {
            notification.destroy(key);
            navigate(ROUTES.MEETING_DETAIL(req.meeting_id, "support"));
          }}
        >
          Xem & xử lý
        </Button>
      ),
    });
  });

  useSocketEvent<{ meeting_id: number; tieu_de?: string; kind: "now" | "next"; cho_nguoi?: string | null }>(
    "speaking_turn",
    (d) => {
      const page = ROUTES.MEETING_DETAIL(d.meeting_id, "in-meeting");
      if (pathname === page.split("?")[0]) return; // đang ở trang cuộc họp: TurnNotice lo
      chime(d.kind);
      const key = `speaking-turn-${d.meeting_id}`;
      notification.warning({
        key,
        title: d.kind === "now" ? "Tới lượt bạn phát biểu" : "Sắp tới lượt bạn phát biểu",
        description: `${d.kind === "now" ? "Vào phòng họp để bật mic." : `${d.cho_nguoi ?? "Người trước"} nói xong là tới bạn.`}${d.tieu_de ? ` Cuộc họp: ${d.tieu_de}` : ""}`,
        duration: 60,
        placement: "topRight",
        actions: (
          <Button
            type="primary"
            size="small"
            onClick={() => {
              notification.destroy(key);
              navigate(page);
            }}
          >
            Vào phòng họp
          </Button>
        ),
      });
    },
  );

  useSocketEvent<{ meeting_id?: number; loai?: string }>("notification_created", (data) => {
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
    // Thư mời họp: hiện toast có nút mở thẳng cuộc họp (tab Tổng quan có Chấp nhận/Từ chối) — người
    // được mời không phải vào chuông tìm.
    if (data?.loai === "THU_MOI" && data.meeting_id) {
      const key = `invite-${data.meeting_id}`;
      notification.info({
        key,
        title: "Bạn có thư mời họp mới",
        description: "Mở cuộc họp để xem thông tin và phản hồi lời mời.",
        duration: 12,
        placement: "topRight",
        actions: (
          <Button
            type="primary"
            size="small"
            onClick={() => {
              notification.destroy(key);
              navigate(`/meetings/${data.meeting_id}`);
            }}
          >
            Mở cuộc họp
          </Button>
        ),
      });
    }
    // Có người xin ý kiến mình (lấy ý kiến ngoài cuộc họp): toast mở thẳng nội dung đó.
    const pollId = (data as { poll_id?: number } | undefined)?.poll_id;
    if (data?.loai === "LAY_Y_KIEN" && pollId) {
      const key = `poll-${pollId}`;
      notification.info({
        key,
        title: "Có nội dung xin ý kiến của bạn",
        description: "Mở để xem và gửi ý kiến trước hạn chót.",
        duration: 12,
        placement: "topRight",
        actions: (
          <Button
            type="primary"
            size="small"
            onClick={() => {
              notification.destroy(key);
              navigate(`/opinion-polls/${pollId}`);
            }}
          >
            Mở
          </Button>
        ),
      });
    }
  });

  // Cuộc họp lên lịch / bắt đầu / kết thúc / huỷ → danh sách, dashboard, trang chi tiết đổi ngay
  // (tab "Trong cuộc họp"/"Điểm danh" hiện lên mà không cần F5).
  useSocketEvent<{ meeting_id: number }>("meeting_status_changed", (data) => {
    queryClient.invalidateQueries({ queryKey: ["meetings"] });
    queryClient.invalidateQueries({ queryKey: ["meeting", data.meeting_id] });
  });
}
