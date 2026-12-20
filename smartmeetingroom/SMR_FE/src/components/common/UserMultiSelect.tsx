import { Select, Spin } from "antd";

import { useUserOptions } from "@/hooks/useUserOptions";

interface UserMultiSelectProps {
  /** Form.Item truyền xuống — gắn vào ô để bấm nhãn là focus đúng ô. */
  id?: string;
  value?: number[];
  onChange?: (value: number[]) => void;
  placeholder?: string;
  disabled?: boolean;
  /** Ẩn tài khoản khách khỏi danh sách chọn — dùng cho các vai trò khách không được giữ (vd Đơn vị
   * tham vấn). Khách vẫn hợp lệ để chọn làm Thành viên nên mặc định KHÔNG lọc. */
  excludeGuests?: boolean;
}

export function UserMultiSelect({ id, value, onChange, placeholder, disabled, excludeGuests }: UserMultiSelectProps) {
  const { options, users, isFetching, onSearch } = useUserOptions();
  const guestIds = new Set(users.filter((u) => u.is_guest).map((u) => u.id));
  const visibleOptions = excludeGuests ? options.filter((o) => !guestIds.has(o.value)) : options;

  return (
    <Select
      id={id}
      mode="multiple"
      showSearch
      allowClear
      value={value}
      onChange={onChange}
      onSearch={onSearch}
      filterOption={false}
      notFoundContent={isFetching ? <Spin size="small" /> : "Không tìm thấy người dùng"}
      options={visibleOptions}
      placeholder={placeholder ?? "Tìm theo tên hoặc email..."}
      disabled={disabled}
    />
  );
}
