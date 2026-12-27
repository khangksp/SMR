import { useEffect, useMemo, useState } from "react";
import { App, Badge, Button, Empty, Progress, Segmented, Skeleton } from "antd";
import { ArrowLeftOutlined } from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useSearchParams } from "react-router-dom";

import { ApiClientError } from "@/api/client";
import { DeadlineModal, TaskBoard, TaskModal } from "@/features/meetings/TasksTab";
import { useSocketEvent } from "@/hooks/useSocketEvent";
import { taskService } from "@/services/taskService";
import type { MeetingTask, TrangThaiCongViec } from "@/types";

type Scope = "mine" | "managed";
const MINE_KEY = ["my-tasks"];
const MANAGED_KEY = ["managed-tasks"];

const isDone = (t: MeetingTask) => t.trang_thai === "HOAN_THANH";

/** Gom việc theo cuộc họp: cuộc còn việc lên trước, rồi tới cuộc họp gần đây nhất. */
function byMeeting(tasks: MeetingTask[]) {
  const groups = new Map<number, MeetingTask[]>();
  for (const t of tasks) groups.set(t.meeting_id, [...(groups.get(t.meeting_id) ?? []), t]);
  return [...groups.entries()]
    .map(([id, list]) => ({
      id,
      title: list[0].meeting_tieu_de ?? "Cuộc họp",
      at: list[0].meeting_bat_dau,
      total: list.length,
      left: list.filter((t) => !isDone(t)).length,
      late: list.filter((t) => t.qua_han).length,
    }))
    .sort(
      (a, b) =>
        Number(b.left > 0) - Number(a.left > 0) || dayjs(b.at ?? 0).valueOf() - dayjs(a.at ?? 0).valueOf() || b.id - a.id,
    );
}

/**
 * Trang Công việc — gom việc của mọi cuộc họp vào một chỗ, khỏi phải tìm lại từng cuộc họp:
 * - "Việc của tôi": việc mình là R (thực hiện) / A (chịu trách nhiệm) — đổi trạng thái, gửi minh chứng.
 * - "Tôi theo dõi" (chỉ hiện với ai làm Chủ trì / Thư ký): mọi việc của các cuộc họp mình quản lý —
 *   theo dõi tiến độ, gia hạn / sửa hạn (trừ việc chính mình là R/A).
 * Ngoài cùng là danh sách cuộc họp (kèm số việc còn phải làm), bấm vào mới hiện bảng việc của cuộc họp đó
 *   (?scope=mine|managed&meeting=<id>: tải lại trang, bấm lùi vẫn đúng chỗ).
 * ?task=<id> mở luôn popup việc đó.
 */
export function TasksPage() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const mine = useQuery({ queryKey: MINE_KEY, queryFn: () => taskService.mine() });
  const managed = useQuery({ queryKey: MANAGED_KEY, queryFn: () => taskService.managed() });
  const [openId, setOpenId] = useState<number | null>(null);
  const [deadlineFor, setDeadlineFor] = useState<MeetingTask | null>(null);

  const myTasks = useMemo(() => mine.data ?? [], [mine.data]);
  const watchTasks = useMemo(() => managed.data ?? [], [managed.data]);
  const [searchParams, setSearchParams] = useSearchParams();
  const scope = searchParams.get("scope") as Scope | null;
  const wantMeeting = Number(searchParams.get("meeting")) || null;
  // Chưa chọn: có việc của mình (trong cuộc họp đang mở) thì mở "Việc của tôi", không thì "Tôi theo dõi"
  const hasMine = wantMeeting ? myTasks.some((t) => t.meeting_id === wantMeeting) : myTasks.length > 0;
  const active: Scope = scope ?? (hasMine || !watchTasks.length ? "mine" : "managed");
  const inScope = active === "managed" ? watchTasks : myTasks;
  const meetings = useMemo(() => byMeeting(inScope), [inScope]);
  const meeting = meetings.find((m) => m.id === wantMeeting) ?? null;
  const shown = meeting ? inScope.filter((t) => t.meeting_id === meeting.id) : inScope;
  const all = [...myTasks, ...watchTasks];
  const open = all.find((t) => t.id === openId) ?? null;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: MINE_KEY });
    qc.invalidateQueries({ queryKey: MANAGED_KEY });
  };
  useSocketEvent("tasks_updated", refresh);

  const wantTask = Number(searchParams.get("task")) || null;
  useEffect(() => {
    if (!wantTask || !mine.data || !managed.data) return;
    const inMine = mine.data.some((t) => t.id === wantTask);
    const task = [...mine.data, ...managed.data].find((t) => t.id === wantTask);
    const next = new URLSearchParams(searchParams);
    if (task) {
      next.set("scope", inMine ? "mine" : "managed");
      setOpenId(wantTask);
      next.set("meeting", String(task.meeting_id));
    }
    next.delete("task");
    setSearchParams(next, { replace: true });
  }, [wantTask, mine.data, managed.data, searchParams, setSearchParams]);

  const mutation = useMutation({
    mutationFn: ({ id, s }: { id: number; s: TrangThaiCongViec }) => taskService.updateStatus(id, s),
    onMutate: async ({ id, s }) => {
      // Đổi ngay trên màn hình, lỗi thì tải lại
      const patch = (old?: MeetingTask[]) => old?.map((t) => (t.id === id ? { ...t, trang_thai: s } : t));
      qc.setQueryData<MeetingTask[]>(MINE_KEY, patch);
      qc.setQueryData<MeetingTask[]>(MANAGED_KEY, patch);
    },
    onSuccess: (_, v) => {
      if (v.s === "HOAN_THANH") message.success("Đã hoàn thành việc.");
    },
    onSettled: refresh,
    onError: (err) => message.error(err instanceof ApiClientError ? err.message : "Không cập nhật được."),
  });
  const setStatus = (t: MeetingTask, s: TrangThaiCongViec) => s !== t.trang_thai && mutation.mutate({ id: t.id, s });

  if (mine.isLoading || managed.isLoading) return <Skeleton active />;

  const done = shown.filter(isDone).length;
  const late = shown.filter((t) => t.qua_han).length;
  const pct = shown.length ? Math.round((done / shown.length) * 100) : 0;

  return (
    <div className="tk">
      <div className="tkp-head">
        {meeting && (
          <Button icon={<ArrowLeftOutlined />} onClick={() => setSearchParams({ scope: active })}>
            Các cuộc họp
          </Button>
        )}
        <Progress type="circle" percent={pct} size={64} strokeColor="#059669" format={() => `${done}/${shown.length}`} />
        <div className="tkp-head__text">
          <h2 className="tkp-head__title">{meeting ? meeting.title : "Công việc"}</h2>
          <div className="tkp-head__sub">
            {meeting
              ? meeting.at && `Họp ngày ${dayjs(meeting.at).format("DD/MM/YYYY")}.`
              : active === "managed"
                ? "Việc của các cuộc họp bạn làm Chủ trì / Thư ký — theo dõi tiến độ, gia hạn ngay tại đây."
                : "Việc bạn được giao thực hiện (R) hoặc chịu trách nhiệm (A)."}{" "}
            {done} hoàn thành · {shown.length - done} đang chờ
            {late > 0 && <span className="tk-late"> · {late} quá hạn</span>}
          </div>
        </div>
        {watchTasks.length > 0 && (
          <Segmented
            value={active}
            onChange={(v) => setSearchParams({ scope: v })}
            options={[
              { value: "mine", label: `Việc của tôi (${myTasks.length})` },
              { value: "managed", label: `Tôi theo dõi (${watchTasks.length})` },
            ]}
          />
        )}
      </div>

      {!shown.length ? (
        <Empty
          description={
            active === "managed"
              ? "Các cuộc họp bạn quản lý chưa có công việc nào."
              : "Bạn chưa được giao việc nào. Việc được tạo khi Chủ trì duyệt biên bản có giao người."
          }
        />
      ) : !meeting ? (
        <div className="tkp-meets">
          {meetings.map((m) => (
            <Badge key={m.id} count={m.left} color="#dc2626" styles={{ root: { width: "100%" } }} title={`${m.left} việc cần giải quyết`}>
              <button
                type="button"
                className={`tkp-meet${m.left ? "" : " is-done"}`}
                onClick={() => setSearchParams({ scope: active, meeting: String(m.id) })}
              >
                <span className="tkp-meet__title">{m.title}</span>
                {m.at && <span className="tkp-meet__sub">Họp ngày {dayjs(m.at).format("DD/MM/YYYY, HH:mm")}</span>}
                <span className="tkp-meet__sub">
                  {m.left ? `${m.left} việc cần giải quyết` : "Đã xong hết"}
                  {m.late > 0 && <span className="tk-late"> · {m.late} quá hạn</span>}
                </span>
                <Progress
                  percent={Math.round(((m.total - m.left) / m.total) * 100)}
                  size="small"
                  strokeColor="#059669"
                  format={() => `${m.total - m.left}/${m.total}`}
                />
              </button>
            </Badge>
          ))}
        </div>
      ) : (
        <TaskBoard
          tasks={shown}
          showPeople={active === "managed"}
          onOpen={(t) => setOpenId(t.id)}
          onStatus={setStatus}
          onDeadline={(t) => setDeadlineFor(t)}
        />
      )}

      <TaskModal task={open} onClose={() => setOpenId(null)} onStatus={setStatus} onChanged={refresh} showMeeting />
      {deadlineFor && <DeadlineModal task={deadlineFor} onClose={() => setDeadlineFor(null)} onSaved={refresh} />}
    </div>
  );
}
