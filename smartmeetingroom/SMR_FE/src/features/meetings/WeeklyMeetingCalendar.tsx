import { EnvironmentOutlined, LeftOutlined, RightOutlined } from "@ant-design/icons";
import { Button, Tag } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { useMemo, useState } from "react";

import { BRAND_COLORS } from "@/constants/brand";
import { MEETING_STATUS_COLOR, MEETING_STATUS_LABEL } from "@/constants/meetingStatus";
import type { Meeting } from "@/types";

const WEEKDAY_LABELS = [
  "Chủ Nhật",
  "Thứ Hai",
  "Thứ Ba",
  "Thứ Tư",
  "Thứ Năm",
  "Thứ Sáu",
  "Thứ Bảy",
];

function startOfWeek(date: Dayjs) {
  const mondayOffset = (date.day() + 6) % 7;
  return date.subtract(mondayOffset, "day").startOf("day");
}

interface WeeklyMeetingCalendarProps {
  meetings: Meeting[];
  onSelect: (meetingId: number) => void;
}

export function WeeklyMeetingCalendar({ meetings, onSelect }: WeeklyMeetingCalendarProps) {
  const [weekStart, setWeekStart] = useState(() => startOfWeek(dayjs()));

  const days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => weekStart.add(i, "day")),
    [weekStart],
  );

  const meetingsByDay = useMemo(() => {
    const map = new Map<string, Meeting[]>();
    for (const meeting of meetings) {
      const key = dayjs(meeting.thoi_gian_bat_dau).format("YYYY-MM-DD");
      const list = map.get(key) ?? [];
      list.push(meeting);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => dayjs(a.thoi_gian_bat_dau).valueOf() - dayjs(b.thoi_gian_bat_dau).valueOf());
    }
    return map;
  }, [meetings]);

  return (
    <div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          marginBottom: 20,
          flexWrap: "wrap",
        }}
      >
        <Button icon={<LeftOutlined />} onClick={() => setWeekStart((w) => w.subtract(1, "week"))}>
          Tuần trước
        </Button>
        <span style={{ fontWeight: 500 }}>
          Tuần {weekStart.format("DD/MM/YYYY")} - {weekStart.add(6, "day").format("DD/MM/YYYY")}
        </span>
        <Button onClick={() => setWeekStart((w) => w.add(1, "week"))}>
          Tuần sau <RightOutlined />
        </Button>
        <Button onClick={() => setWeekStart(startOfWeek(dayjs()))}>Tuần hiện tại</Button>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {days.map((day) => {
          const key = day.format("YYYY-MM-DD");
          const dayMeetings = meetingsByDay.get(key) ?? [];
          const isToday = day.isSame(dayjs(), "day");

          return (
            <div key={key} style={{ display: "flex", gap: 16, alignItems: "stretch" }}>
              <div
                style={{
                  flex: "0 0 96px",
                  width: 96,
                  borderRadius: 10,
                  background: isToday ? BRAND_COLORS.primary : "#F3F4F6",
                  color: isToday ? "#fff" : "rgba(0, 0, 0, 0.85)",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "10px 4px",
                  textAlign: "center",
                }}
              >
                <div style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.2 }}>
                  {day.format("DD")}
                </div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>{WEEKDAY_LABELS[day.day()]}</div>
                <div
                  style={{
                    fontSize: 10,
                    letterSpacing: 0.5,
                    textTransform: "uppercase",
                    opacity: isToday ? 0.85 : 0.55,
                    marginTop: 2,
                  }}
                >
                  Tháng {day.format("MM, YYYY")}
                </div>
              </div>

              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
                {dayMeetings.length === 0 ? (
                  <div
                    style={{
                      flex: 1,
                      border: "1px dashed #E5E7EB",
                      borderRadius: 8,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: "rgba(0, 0, 0, 0.35)",
                      fontSize: 13,
                      minHeight: 56,
                    }}
                  >
                    Không có lịch nào trong ngày này
                  </div>
                ) : (
                  dayMeetings.map((meeting) => (
                    <div
                      key={meeting.id}
                      onClick={() => onSelect(meeting.id)}
                      style={{
                        cursor: "pointer",
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 16,
                        border: "1px solid #F1F5F9",
                        borderLeft: `4px solid ${BRAND_COLORS.primary}`,
                        borderRadius: 8,
                        background: "#fff",
                        boxShadow: "0 1px 2px 0 rgba(0, 0, 0, 0.05)",
                        padding: "12px 16px",
                      }}
                    >
                      <div style={{ minWidth: 100 }}>
                        <div
                          style={{
                            fontSize: 11,
                            color: "rgba(0, 0, 0, 0.45)",
                            textTransform: "uppercase",
                            letterSpacing: 0.5,
                          }}
                        >
                          Thời gian
                        </div>
                        <div style={{ fontWeight: 600 }}>
                          {dayjs(meeting.thoi_gian_bat_dau).format("HH:mm")}
                          {meeting.thoi_gian_ket_thuc &&
                            ` - ${dayjs(meeting.thoi_gian_ket_thuc).format("HH:mm")}`}
                        </div>
                      </div>

                      <div style={{ flex: 1, minWidth: 200 }}>
                        <div style={{ fontWeight: 600 }}>{meeting.tieu_de}</div>
                        <Tag
                          color={MEETING_STATUS_COLOR[meeting.trang_thai]}
                          style={{ marginTop: 6, marginRight: 0 }}
                        >
                          {MEETING_STATUS_LABEL[meeting.trang_thai]}
                        </Tag>
                      </div>

                      {meeting.dia_diem && (
                        <div style={{ minWidth: 140 }}>
                          <div
                            style={{
                              fontSize: 11,
                              color: "rgba(0, 0, 0, 0.45)",
                              textTransform: "uppercase",
                              letterSpacing: 0.5,
                            }}
                          >
                            Địa điểm
                          </div>
                          <div>
                            <EnvironmentOutlined style={{ marginRight: 4, color: BRAND_COLORS.primary }} />
                            {meeting.dia_diem}
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
