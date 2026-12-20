import { App } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { adminService } from "@/services/adminService";

export const BAN_DURATIONS = [
  { value: 1, label: "1 giờ" },
  { value: 24, label: "1 ngày" },
  { value: 168, label: "7 ngày" },
  { value: 720, label: "30 ngày" },
];

/** Gọi sau khi chặn / gỡ chặn: làm mới mọi bảng có trạng thái IP (Hoạt động, Đang chặn, Nhật ký hệ thống). */
export function useIpBlockActions() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin", "security"] });
  const onError = (err: unknown) =>
    message.error(err instanceof ApiClientError ? err.message : "Không thực hiện được, vui lòng thử lại.");
  const ban = useMutation({
    mutationFn: adminService.banIp,
    onSuccess: (r) => {
      message.success(`Đã chặn ${r.ip}`);
      refresh();
    },
    onError,
  });
  const unban = useMutation({
    mutationFn: (ip: string) => adminService.unbanIp(ip),
    onSuccess: (r) => {
      message.success(`Đã gỡ chặn ${r.ip}`);
      refresh();
    },
    onError,
  });
  return { ban, unban };
}
