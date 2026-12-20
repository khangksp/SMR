import { Select, Spin } from "antd";

import { useUserOptions } from "@/hooks/useUserOptions";

/** Ô tìm người theo tên hoặc email; tài khoản khách không được chọn. */
export function UserPicker({
  value,
  currentLabel,
  placeholder,
  loading,
  allowClear,
  onChange,
}: {
  value?: number | null;
  currentLabel?: string;
  placeholder: string;
  loading?: boolean;
  allowClear?: boolean;
  onChange: (userId: number | null) => void;
}) {
  const { options, users, isFetching, onSearch } = useUserOptions();
  const guestIds = new Set(users.filter((u) => u.is_guest).map((u) => u.id));
  const list = options.filter((o) => !guestIds.has(o.value));
  const withCurrent =
    value && currentLabel && !list.some((o) => o.value === value) ? [{ value, label: currentLabel }, ...list] : list;
  return (
    <Select<number | null>
      showSearch
      allowClear={allowClear}
      filterOption={false}
      style={{ width: "100%", maxWidth: 420 }}
      value={value ?? undefined}
      placeholder={placeholder}
      loading={loading}
      options={withCurrent}
      onSearch={onSearch}
      notFoundContent={isFetching ? <Spin size="small" /> : "Gõ tên hoặc email để tìm"}
      onChange={(v) => onChange(v ?? null)}
    />
  );
}
