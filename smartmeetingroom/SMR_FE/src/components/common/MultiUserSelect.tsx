import { useRef, useState } from "react";
import { App, Select, Spin } from "antd";
import { useMutation } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { useUserOptions } from "@/hooks/useUserOptions";
import { userService } from "@/services/userService";
import type { User } from "@/types";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Value của option "user có sẵn" luôn mang tiền tố này để phân biệt với email gõ tay (raw string)
// trong cùng 1 mảng value — mode="tags" trộn chung 2 loại giá trị nên cần cách phân biệt chắc chắn.
const USER_PREFIX = "u:";

interface MultiUserSelectProps {
  placeholder?: string;
  /** Loại tài khoản khách khỏi gợi ý VÀ khỏi kết quả mời email mới — dùng cho các danh sách khách
   * không được xuất hiện (vd Đơn vị tham vấn). */
  excludeGuests?: boolean;
  /** Cho gõ hẳn email chưa từng đăng nhập để mời (mặc định bật) — xem BE
   * services/user.py::find_or_create_by_email. */
  allowInvite?: boolean;
  /** Gọi NGAY mỗi khi chọn xong 1 người có sẵn, hoặc mời xong 1 email mới — không cần bấm thêm nút
   * xác nhận nào, chọn xong là có trong danh sách luôn. Chọn được nhiều người liên tiếp không cần
   * mở lại ô. */
  onAdd: (users: User[]) => void;
}

export function MultiUserSelect({
  placeholder,
  excludeGuests,
  allowInvite = true,
  onAdd,
}: MultiUserSelectProps) {
  const { message: messageApi } = App.useApp();
  const { options, users, isFetching, onSearch } = useUserOptions();
  const [value, setValue] = useState<string[]>([]);
  // Nếu người dùng bấm x xoá tag email đang chờ mời TRƯỚC KHI API trả lời, phải nhớ để bỏ qua kết
  // quả khi nó về sau — không thì người đó vẫn bị thêm dù đã bị xoá khỏi ô.
  const cancelledRef = useRef<Set<string>>(new Set());

  const guestIds = new Set(users.filter((u) => u.is_guest).map((u) => u.id));
  const selectOptions = options
    .filter((o) => !excludeGuests || !guestIds.has(o.value))
    .map((o) => ({ value: `${USER_PREFIX}${o.value}`, label: o.label }));

  const inviteMutation = useMutation({
    mutationFn: (email: string) => userService.invite(email),
    onSuccess: (user, email) => {
      setValue((prev) => prev.filter((v) => v !== email));
      if (cancelledRef.current.delete(email)) return;
      if (excludeGuests && user.is_guest) {
        messageApi.warning(`Không thể thêm tài khoản khách ở đây: ${user.email}`);
        return;
      }
      onAdd([user]);
    },
    onError: (err, email) => {
      setValue((prev) => prev.filter((v) => v !== email));
      cancelledRef.current.delete(email);
      messageApi.error(err instanceof ApiClientError ? err.message : `Mời ${email} thất bại.`);
    },
  });

  const handleChange = (next: string[]) => {
    if (next.length <= value.length) {
      // Bấm x xoá 1 tag — nếu tag đó là email đang chờ mời thì đánh dấu huỷ.
      value.filter((v) => !next.includes(v)).forEach((v) => cancelledRef.current.add(v));
      setValue(next);
      return;
    }

    const addedTag = next[next.length - 1];

    if (addedTag.startsWith(USER_PREFIX)) {
      const user = users.find((u) => u.id === Number(addedTag.slice(USER_PREFIX.length)));
      if (user) {
        if (excludeGuests && user.is_guest) {
          messageApi.warning(`Không thể thêm tài khoản khách ở đây: ${user.email}`);
        } else {
          onAdd([user]);
        }
      }
      // Resolve ngay, không giữ lại trong ô — chỉ email đang chờ mời mới hiện tạm thời.
      setValue(value);
      return;
    }

    const email = addedTag.trim().toLowerCase();
    if (!allowInvite || !EMAIL_RE.test(email)) {
      messageApi.warning(`"${addedTag}" không phải email hợp lệ, đã bỏ qua.`);
      setValue(value);
      return;
    }

    setValue(next);
    inviteMutation.mutate(email);
  };

  return (
    <Select
      mode="tags"
      style={{ width: "100%" }}
      value={value}
      onChange={handleChange}
      onSearch={onSearch}
      // KHÔNG tách theo dấu cách — tìm theo tên nhiều từ (vd "Nguyen Van A") cần gõ dấu cách mà
      // không bị chốt thành tag ngay lập tức. Dấu phẩy/chấm phẩy dùng khi dán 1 danh sách email.
      tokenSeparators={[",", ";"]}
      filterOption={false}
      notFoundContent={isFetching ? <Spin size="small" /> : null}
      options={selectOptions}
      placeholder={
        placeholder ??
        (allowInvite
          ? "Tìm tên/email để chọn, hoặc gõ hẳn email mới để mời — chọn nhiều liên tiếp được..."
          : "Tìm và chọn nhiều người...")
      }
    />
  );
}
