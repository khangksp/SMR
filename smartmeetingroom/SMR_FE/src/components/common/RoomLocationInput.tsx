import { AutoComplete, Space, Tag, Typography } from "antd";
import { useQuery } from "@tanstack/react-query";
import dayjs, { type Dayjs } from "dayjs";

import { useRooms } from "@/hooks/useRooms";
import { ROOM_STATUS_COLOR, ROOM_STATUS_LABEL } from "@/constants/roomStatus";
import { roomService, type RoomBusy } from "@/services/roomService";
import { TrangThaiPhong } from "@/types";

const { Text } = Typography;

interface RoomLocationInputProps {
  value?: string;
  onChange?: (value: string) => void;
  /** Gọi kèm mỗi khi giá trị hiện tại khớp CHÍNH XÁC tên 1 phòng quản lý — undefined nếu là địa
   * điểm gõ tay tự do. Meeting.room_id dùng để tự nạp sẵn sơ đồ chỗ ngồi của phòng đó. */
  onRoomIdChange?: (roomId: number | undefined) => void;
  placeholder?: string;
  /** Khung giờ của cuộc họp đang tạo/sửa — có giờ bắt đầu thì mỗi phòng hiện Trống/Bận trong khung đó. */
  start?: Dayjs | null;
  end?: Dayjs | null;
  /** Đang sửa cuộc họp này thì không tính chính nó là "chiếm phòng". */
  excludeMeetingId?: number;
}

function busyText(b: RoomBusy) {
  const s = dayjs(b.thoi_gian_bat_dau);
  const e = dayjs(b.thoi_gian_ket_thuc);
  const day = s.isSame(dayjs(), "day") ? "" : ` ${s.format("DD/MM")}`;
  return `“${b.tieu_de}” ${s.format("HH:mm")}–${e.format("HH:mm")}${day}`;
}

/** Gợi ý địa điểm từ danh sách "Quản lý phòng" (xem roomService.ts) nhưng vẫn cho gõ tay tự do —
 * `dia_diem` của Meeting là text tự do ở backend. Khi giá trị khớp đúng tên 1 phòng, kèm báo
 * room_id qua onRoomIdChange để liên kết cuộc họp với phòng đó (vd tự nạp sẵn sơ đồ chỗ ngồi).
 * Đã chọn giờ thì xổ danh sách ra là thấy ngay phòng nào đang bận,
 * khỏi phải bấm Tạo mới bị báo trùng phòng. */
export function RoomLocationInput({
  value,
  onChange,
  onRoomIdChange,
  placeholder,
  start,
  end,
  excludeMeetingId,
}: RoomLocationInputProps) {
  const { data: rooms } = useRooms();
  const startIso = start?.isValid() ? start.toISOString() : undefined;
  const endIso = end?.isValid() && start && end.isAfter(start) ? end.toISOString() : undefined;
  const { data: availability } = useQuery({
    queryKey: ["room-availability", startIso, endIso, excludeMeetingId],
    queryFn: () => roomService.availability(startIso!, endIso, excludeMeetingId),
    enabled: !!startIso,
    staleTime: 30_000,
  });
  const busy = availability?.busy ?? {};

  const emitChange = (nextValue: string) => {
    onChange?.(nextValue);
    const matched = (rooms ?? []).find((room) => room.ten_phong === nextValue);
    onRoomIdChange?.(matched?.id);
  };

  const selected = (rooms ?? []).find((room) => room.ten_phong === value);
  const selectedBusy = selected ? busy[String(selected.id)] : undefined;

  return (
    <>
      <AutoComplete
        value={value}
        onChange={emitChange}
        onSelect={emitChange}
        allowClear
        placeholder={placeholder ?? "Chọn phòng họp có sẵn hoặc nhập địa điểm khác..."}
        options={(rooms ?? []).map((room) => {
          const b = busy[String(room.id)];
          return {
            value: room.ten_phong,
            label: (
              <div style={{ display: "grid", gap: 2, padding: "2px 0" }}>
                <Space style={{ width: "100%", justifyContent: "space-between" }}>
                  <span>{room.ten_phong}</span>
                  <Space size={8}>
                    <Text type="secondary">{room.suc_chua} người</Text>
                    {room.trang_thai !== TrangThaiPhong.SAN_SANG ? (
                      <Tag color={ROOM_STATUS_COLOR[room.trang_thai]} style={{ marginInlineEnd: 0 }}>
                        {ROOM_STATUS_LABEL[room.trang_thai]}
                      </Tag>
                    ) : startIso ? (
                      <Tag color={b ? "red" : "green"} style={{ marginInlineEnd: 0 }}>
                        {b ? "Bận" : "Trống"}
                      </Tag>
                    ) : (
                      <Tag color={ROOM_STATUS_COLOR[room.trang_thai]} style={{ marginInlineEnd: 0 }}>
                        {ROOM_STATUS_LABEL[room.trang_thai]}
                      </Tag>
                    )}
                  </Space>
                </Space>
                {b && (
                  <Text type="danger" style={{ fontSize: 12, whiteSpace: "normal" }}>
                    Đang có cuộc họp {busyText(b)}
                  </Text>
                )}
              </div>
            ),
          };
        })}
        filterOption={(inputValue, option) =>
          ((option?.value as string | undefined) ?? "").toLowerCase().includes(inputValue.toLowerCase())
        }
      />
      {selectedBusy && (
        <Text type="danger" style={{ display: "block", fontSize: 12.5, marginTop: 4 }}>
          {selected?.ten_phong} đã có cuộc họp {busyText(selectedBusy)}. Chọn phòng hoặc giờ khác.
        </Text>
      )}
      {!startIso && (rooms ?? []).length > 0 && (
        <Text type="secondary" style={{ display: "block", fontSize: 12, marginTop: 4 }}>
          Chọn giờ bắt đầu để xem phòng nào còn trống.
        </Text>
      )}
    </>
  );
}
