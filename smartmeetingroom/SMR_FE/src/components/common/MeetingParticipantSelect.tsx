import { Select } from "antd";

import { useMeetingParticipants } from "@/hooks/useMeetingParticipants";

interface MeetingParticipantSelectProps {
  meetingId: number;
  value?: number;
  onChange?: (value: number) => void;
  placeholder?: string;
  disabled?: boolean;
  /** Loại 1 user_id ra khỏi danh sách chọn (vd chính mình khi uỷ quyền). */
  excludeUserId?: number;
}

/** Select chỉ liệt kê người ĐANG tham dự cuộc họp này — dùng ở mọi nơi cần chọn 1 người "trong
 * cuộc họp" (gán chỗ ngồi, người trình bày...) thay vì UserSelect tìm trên
 * TOÀN BỘ user hệ thống, tránh chọn nhầm người không liên quan tới cuộc họp. */
export function MeetingParticipantSelect({
  meetingId,
  value,
  onChange,
  placeholder,
  disabled,
  excludeUserId,
}: MeetingParticipantSelectProps) {
  const { data: participants, isLoading } = useMeetingParticipants(meetingId);

  const options = (participants ?? [])
    .filter((p) => p.user_id !== excludeUserId)
    .map((p) => ({
      value: p.user_id,
      label: p.user ? `${p.user.ho_va_ten} (${p.user.email})` : `User #${p.user_id}`,
    }));

  return (
    <Select
      showSearch
      allowClear
      loading={isLoading}
      value={value}
      onChange={onChange}
      options={options}
      optionFilterProp="label"
      placeholder={placeholder ?? "Chọn người tham dự..."}
      disabled={disabled}
      notFoundContent={isLoading ? undefined : "Chưa có người tham dự phù hợp"}
    />
  );
}
