import { useState } from "react";
import { App, Select, Spin } from "antd";
import { useMutation, useQuery } from "@tanstack/react-query";

import { donViService } from "@/services/donViService";
import { userService } from "@/services/userService";
import type { User } from "@/types";

interface AddByDonViSelectProps {
  /** Gọi ngay với TOÀN BỘ người thuộc đơn vị vừa chọn — không cần bước xác nhận nào thêm. */
  onAdd: (users: User[]) => void;
}

/** Chọn 1 đơn vị → tự thêm hết người thuộc đơn vị đó ngay lập tức, thay vì phải tìm và chọn từng
 * người trong đơn vị 1 lần lượt. */
export function AddByDonViSelect({ onAdd }: AddByDonViSelectProps) {
  const { message: messageApi } = App.useApp();
  const [pickedDonViId, setPickedDonViId] = useState<number | undefined>();

  const { data: donViList, isFetching: isDonViFetching } = useQuery({
    queryKey: ["don-vi"],
    queryFn: () => donViService.list(),
  });

  const addByDonViMutation = useMutation({
    mutationFn: (donViId: number) => userService.listByDonVi(donViId),
    onSuccess: (fetched, donViId) => {
      const tenDonVi = donViList?.find((d) => d.id === donViId)?.ten_don_vi ?? "đơn vị đã chọn";
      if (fetched.length === 0) {
        messageApi.info(`${tenDonVi} chưa có ai gắn vào đơn vị này.`);
        return;
      }
      onAdd(fetched);
      messageApi.success(`Đã thêm người thuộc ${tenDonVi}.`);
    },
  });

  return (
    <Select
      style={{ width: "100%" }}
      value={pickedDonViId}
      onChange={(donViId) => {
        addByDonViMutation.mutate(donViId);
        setPickedDonViId(undefined);
      }}
      loading={addByDonViMutation.isPending}
      placeholder="Hoặc thêm cả 1 đơn vị..."
      notFoundContent={isDonViFetching ? <Spin size="small" /> : "Chưa có đơn vị"}
      options={(donViList ?? []).map((d) => ({ value: d.id, label: d.ten_don_vi }))}
    />
  );
}
