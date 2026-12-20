import { useEffect, useMemo, useState } from "react";
import { Alert, App, DatePicker, Input, Modal, Segmented, Space, Tag, Typography } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import dayjs, { type Dayjs } from "dayjs";

import { ApiClientError } from "@/api/client";
import { useNow } from "@/hooks/useNow";
import { meetingService } from "@/services/meetingService";
import type { Meeting } from "@/types";
import { formatRemaining } from "@/utils/documentDeadline";

const { Text } = Typography;

const FMT = "HH:mm DD/MM";

/** "Chốt xong trước giờ họp bao lâu" — người dùng nghĩ theo cách này dễ hơn là tự canh hai mốc giờ. */
const LEADS = [
  { minutes: 5, label: "5 phút" },
  { minutes: 15, label: "15 phút" },
  { minutes: 30, label: "30 phút" },
  { minutes: 60, label: "1 giờ" },
  { minutes: 180, label: "3 giờ" },
  { minutes: 1440, label: "1 ngày" },
  { minutes: 4320, label: "3 ngày" },
];

/** Hạn nộp nằm ở 60% quãng từ bây giờ tới hạn duyệt: Thư ký được phần dài hơn, Chủ trì phần còn lại. */
const SUBMIT_SHARE = 0.6;
/** Cần ít nhất chừng này phút từ bây giờ tới hạn duyệt thì mới chia được hai hạn có nghĩa. */
const MIN_WINDOW = 4;

const REASONS = ["Họp đột xuất", "Chờ số liệu bổ sung", "Thư ký cần thêm thời gian", "Chủ trì chưa kịp duyệt"];

type Mode = "quick" | "custom" | "remove";

function planFromLead(start: Dayjs, now: Dayjs, leadMinutes: number) {
  const duyet = start.subtract(leadMinutes, "minute").second(0).millisecond(0);
  const window = duyet.diff(now, "minute");
  if (window < MIN_WINDOW) return null;
  const nop = now.add(Math.max(1, Math.floor(window * SUBMIT_SHARE)), "minute").second(0).millisecond(0);
  return { nop, duyet };
}

/** Chọn sẵn một mốc hợp lý theo thời gian còn lại tới giờ họp. */
function defaultLead(start: Dayjs, now: Dayjs, valid: number[]) {
  const left = start.diff(now, "minute");
  const want = left > 2 * 1440 ? 1440 : left > 180 ? 30 : 5;
  return valid.includes(want) ? want : valid[valid.length - 1];
}

/** Dải thời gian bằng lời: bây giờ → hạn nộp → hạn duyệt → giờ họp, độ dài mỗi đoạn tỉ lệ thật. */
function Timeline({ now, nop, duyet, start }: { now: Dayjs; nop: Dayjs; duyet: Dayjs; start: Dayjs }) {
  const total = Math.max(1, start.diff(now, "minute"));
  const parts = [
    { key: "nop", label: "Thư ký nộp tài liệu", to: nop, from: now, color: "#1677ff" },
    { key: "duyet", label: "Chủ trì duyệt, chốt", to: duyet, from: nop, color: "#AD171C" },
    { key: "cho", label: "Chờ tới giờ họp", to: start, from: duyet, color: "#bfbfbf" },
  ];
  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ display: "flex", height: 8, borderRadius: 4, overflow: "hidden", gap: 2 }}>
        {parts.map((p) => (
          <div
            key={p.key}
            style={{
              flex: `${Math.max(0.08, p.to.diff(p.from, "minute") / total)} 0 0`,
              background: p.color,
            }}
          />
        ))}
      </div>
      <Space orientation="vertical" size={2} style={{ marginTop: 8, width: "100%" }}>
        {parts.map((p) => (
          <div key={p.key} style={{ display: "flex", gap: 8, alignItems: "baseline", fontSize: 13 }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: p.color, flex: "none" }} />
            <Text style={{ fontSize: 13 }}>
              {p.label}: <b>{p.to.diff(p.from, "minute") < 1 ? "dưới 1 phút" : formatRemaining(p.to, p.from)}</b>
            </Text>
            <Text type="secondary" style={{ fontSize: 12, marginLeft: "auto" }}>
              tới {p.to.format(FMT)}
            </Text>
          </div>
        ))}
      </Space>
    </div>
  );
}

/**
 * Chủ trì gia hạn (hoặc đặt / bỏ) hạn tài liệu — bắt buộc ghi lý do, mỗi lần đều lưu lịch sử.
 *
 * Ba cách: chọn nhanh "chốt xong trước giờ họp bao lâu" (hệ thống tự chia hạn nộp), tự chọn hai mốc
 * giờ, hoặc bỏ hẳn hạn khi họp đột xuất — trường hợp giờ họp đã tới thì chỉ còn cách này, không thể
 * đặt hạn mới nằm trước giờ họp được nữa.
 */
export function ExtendDeadlineModal({
  open,
  meeting,
  onClose,
}: {
  open: boolean;
  meeting: Meeting;
  onClose: () => void;
}) {
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();
  const now = useNow(15_000);
  const start = dayjs(meeting.thoi_gian_bat_dau);
  const hasDeadlines = !!(meeting.han_nop_tai_lieu || meeting.han_duyet_tai_lieu);

  const validLeads = useMemo(
    () => LEADS.filter((l) => planFromLead(start, now, l.minutes)).map((l) => l.minutes),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [meeting.thoi_gian_bat_dau, now.valueOf()],
  );
  const noRoom = validLeads.length === 0;

  const [mode, setMode] = useState<Mode>("quick");
  const [lead, setLead] = useState<number | null>(null);
  const [customNop, setCustomNop] = useState<Dayjs | null>(null);
  const [customDuyet, setCustomDuyet] = useState<Dayjs | null>(null);
  const [lyDo, setLyDo] = useState("");
  const [triedSubmit, setTriedSubmit] = useState(false);

  // Mỗi lần mở: chọn sẵn cách hợp lý nhất cho tình huống hiện tại.
  useEffect(() => {
    if (!open) return;
    const t = dayjs();
    const valid = LEADS.filter((l) => planFromLead(start, t, l.minutes)).map((l) => l.minutes);
    setTriedSubmit(false);
    setLyDo("");
    if (valid.length === 0) {
      setMode(hasDeadlines ? "remove" : "custom");
      setLead(null);
      setCustomNop(null);
      setCustomDuyet(null);
      return;
    }
    const l = defaultLead(start, t, valid);
    const plan = planFromLead(start, t, l);
    setMode("quick");
    setLead(l);
    setCustomNop(plan?.nop ?? null);
    setCustomDuyet(plan?.duyet ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const quickPlan = lead != null ? planFromLead(start, now, lead) : null;
  const plan =
    mode === "quick"
      ? quickPlan
      : mode === "custom" && customNop && customDuyet
        ? { nop: customNop, duyet: customDuyet }
        : null;

  const planError = (() => {
    if (mode === "remove") return null;
    if (mode === "quick") return quickPlan ? null : "Chọn một mốc ở trên.";
    if (!customNop || !customDuyet) return "Chọn cả hạn nộp lẫn hạn duyệt.";
    if (!customDuyet.isAfter(now)) return "Hạn duyệt phải ở sau thời điểm hiện tại.";
    if (customDuyet.isBefore(customNop)) return "Hạn duyệt phải sau hạn nộp.";
    if (customDuyet.isAfter(start)) return "Hạn duyệt phải trước giờ họp.";
    return null;
  })();
  const reasonError = lyDo.trim() ? null : "Nhập lý do (bấm một gợi ý cho nhanh).";

  const mutation = useMutation({
    mutationFn: () =>
      meetingService.extendDocumentDeadlines(
        meeting.id,
        mode === "remove"
          ? { bo_han: true, ly_do: lyDo.trim() }
          : {
              han_nop_tai_lieu: plan!.nop.toISOString(),
              han_duyet_tai_lieu: plan!.duyet.toISOString(),
              ly_do: lyDo.trim(),
            },
      ),
    onSuccess: () => {
      messageApi.success(mode === "remove" ? "Đã bỏ giới hạn thời gian tài liệu." : "Đã gia hạn tài liệu.");
      queryClient.invalidateQueries({ queryKey: ["meeting", meeting.id] });
      queryClient.invalidateQueries({ queryKey: ["documentDeadlines", meeting.id] });
      onClose();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Gia hạn thất bại.");
    },
  });

  const submit = () => {
    setTriedSubmit(true);
    if (planError || reasonError) return;
    mutation.mutate();
  };

  const startLeft = start.diff(now, "minute");

  return (
    <Modal
      open={open}
      title={hasDeadlines ? "Gia hạn tài liệu" : "Đặt hạn tài liệu"}
      okText={mode === "remove" ? "Bỏ hạn" : hasDeadlines ? "Gia hạn" : "Đặt hạn"}
      okButtonProps={mode === "remove" ? { danger: true } : undefined}
      cancelText="Đóng"
      confirmLoading={mutation.isPending}
      onOk={submit}
      onCancel={onClose}
      destroyOnHidden
    >
      <Text type="secondary">
        Giờ họp <Text strong>{start.format("HH:mm DD/MM/YYYY")}</Text>
        {startLeft > 0 ? ` · còn ${formatRemaining(start, now)}` : " · đã tới giờ họp"}.
      </Text>

      {noRoom && (
        <Alert
          style={{ marginTop: 12 }}
          type="warning"
          showIcon
          message="Không còn đủ thời gian để đặt hạn mới trước giờ họp"
          description={
            hasDeadlines
              ? "Chọn \"Bỏ hạn\" để Thư ký nộp và Chủ trì chốt tài liệu ngay, hoặc nhờ Thư ký dời giờ họp (Chỉnh sửa) rồi gia hạn lại."
              : "Nhờ Thư ký dời giờ họp (Chỉnh sửa) nếu muốn đặt hạn."
          }
        />
      )}

      <Segmented
        block
        style={{ marginTop: 14 }}
        value={mode}
        onChange={(v) => setMode(v as Mode)}
        options={[
          { label: "Chọn nhanh", value: "quick", disabled: noRoom },
          { label: "Tự chọn giờ", value: "custom", disabled: noRoom },
          ...(hasDeadlines ? [{ label: "Bỏ hạn", value: "remove" as const }] : []),
        ]}
      />

      {mode === "quick" && !noRoom && (
        <div style={{ marginTop: 14 }}>
          <Text strong>Tài liệu phải chốt xong trước giờ họp:</Text>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
            {LEADS.filter((l) => validLeads.includes(l.minutes)).map((l) => (
              <Tag.CheckableTag
                key={l.minutes}
                checked={lead === l.minutes}
                onChange={() => setLead(l.minutes)}
                style={{ fontSize: 13, padding: "3px 12px", border: "1px solid #d9d9d9" }}
              >
                {l.label}
              </Tag.CheckableTag>
            ))}
          </div>
          {quickPlan && <Timeline now={now} nop={quickPlan.nop} duyet={quickPlan.duyet} start={start} />}
        </div>
      )}

      {mode === "custom" && !noRoom && (
        <div style={{ marginTop: 14, display: "grid", gap: 10 }}>
          <div>
            <Text strong>Hạn nộp tài liệu</Text>
            <DatePicker
              showTime
              needConfirm={false}
              format="HH:mm DD/MM/YYYY"
              style={{ width: "100%", marginTop: 4 }}
              value={customNop}
              onChange={(v) => setCustomNop(v)}
            />
          </div>
          <div>
            <Text strong>Hạn duyệt, chốt tài liệu</Text>
            <DatePicker
              showTime
              needConfirm={false}
              format="HH:mm DD/MM/YYYY"
              style={{ width: "100%", marginTop: 4 }}
              value={customDuyet}
              onChange={(v) => setCustomDuyet(v)}
            />
          </div>
          {plan && !planError && <Timeline now={now} nop={plan.nop} duyet={plan.duyet} start={start} />}
        </div>
      )}

      {mode === "remove" && (
        <Alert
          style={{ marginTop: 14 }}
          type="info"
          showIcon
          message="Không giới hạn thời gian tài liệu"
          description="Thư ký nộp, Chủ trì duyệt lúc nào cũng được. Cuộc họp vẫn chỉ bắt đầu được khi mọi tài liệu đã chốt."
        />
      )}

      {triedSubmit && planError && (
        <Text type="danger" style={{ display: "block", marginTop: 8 }}>
          {planError}
        </Text>
      )}

      <div style={{ marginTop: 16 }}>
        <Text strong>Lý do</Text>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, margin: "6px 0 8px" }}>
          {REASONS.map((r) => (
            <Tag.CheckableTag
              key={r}
              checked={lyDo.trim() === r}
              onChange={() => setLyDo(r)}
              style={{ fontSize: 12.5, border: "1px solid #d9d9d9" }}
            >
              {r}
            </Tag.CheckableTag>
          ))}
        </div>
        <Input.TextArea
          rows={2}
          maxLength={500}
          value={lyDo}
          onChange={(e) => setLyDo(e.target.value)}
          placeholder="Hoặc gõ lý do khác"
          status={triedSubmit && reasonError ? "error" : undefined}
        />
        {triedSubmit && reasonError && (
          <Text type="danger" style={{ fontSize: 13 }}>
            {reasonError}
          </Text>
        )}
      </div>
    </Modal>
  );
}
