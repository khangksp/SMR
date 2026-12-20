import { useEffect, useMemo, useState } from "react";
import { App, Empty, Progress, Segmented, Skeleton } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";

import { ApiClientError } from "@/api/client";
import { DeadlineModal, TaskBoard, TaskModal } from "@/features/meetings/TasksTab";
import { useSocketEvent } from "@/hooks/useSocketEvent";
import { taskService } from "@/services/taskService";
import type { MeetingTask, TrangThaiCongViec } from "@/types";

type Scope = "mine" | "managed";
const MINE_KEY = ["my-tasks"];
const MANAGED_KEY = ["managed-tasks"];

/**
 * Trang Công việc — gom việc của mọi cuộc họp vào một chỗ, khỏi phải tìm lại từng cuộc họp:
 * - "Việc của tôi": việc mình là R (thực hiện) / A (chịu trách nhiệm) — đổi trạng thái, gửi minh chứng.
 * - "Tôi theo dõi" (chỉ hiện với ai làm Chủ trì / Thư ký): mọi việc của các cuộc họp mình quản lý —
 *   theo dõi tiến độ, gia hạn / sửa hạn (trừ việc chính mình là R/A).
 * ?task=<id> mở luôn popup việc đó.
 */
export function TasksPage() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const mine = useQuery({ queryKey: MINE_KEY, queryFn: () => taskService.mine() });
  const managed = useQuery({ queryKey: MANAGED_KEY, queryFn: () => taskService.managed() });
  const [scope, setScope] = useState<Scope | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [deadlineFor, setDeadlineFor] = useState<MeetingTask | null>(null);

  const myTasks = useMemo(() => mine.data ?? [], [mine.data]);
  const watchTasks = useMemo(() => managed.data ?? [], [managed.data]);
  // Chưa chọn: có việc của mình thì mở "Việc của tôi", không thì "Tôi theo dõi"
  const active: Scope = scope ?? (myTasks.length || !watchTasks.length ? "mine" : "managed");
  const shown = active === "managed" ? watchTasks : myTasks;
  const all = [...myTasks, ...watchTasks];
  const open = all.find((t) => t.id === openId) ?? null;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: MINE_KEY });
    qc.invalidateQueries({ queryKey: MANAGED_KEY });
  };
  useSocketEvent("tasks_updated", refresh);

  const [searchParams, setSearchParams] = useSearchParams();
  const wantTask = Number(searchParams.get("task")) || null;
  useEffect(() => {
    if (!wantTask || !mine.data || !managed.data) return;
    const inMine = mine.data.some((t) => t.id === wantTask);
    if (inMine || managed.data.some((t) => t.id === wantTask)) {
      setScope(inMine ? "mine" : "managed");
      setOpenId(wantTask);
    }
    const next = new URLSearchParams(searchParams);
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

  const done = shown.filter((t) => t.trang_thai === "HOAN_THANH").length;
  const late = shown.filter((t) => t.qua_han).length;
  const pct = shown.length ? Math.round((done / shown.length) * 100) : 0;

  return (
    <div className="tk">
      <div className="tkp-head">
        <Progress type="circle" percent={pct} size={64} strokeColor="#059669" format={() => `${done}/${shown.length}`} />
        <div className="tkp-head__text">
          <h2 className="tkp-head__title">Công việc</h2>
          <div className="tkp-head__sub">
            {active === "managed"
              ? "Việc của các cuộc họp bạn làm Chủ trì / Thư ký — theo dõi tiến độ, gia hạn ngay tại đây."
              : "Việc bạn được giao thực hiện (R) hoặc chịu trách nhiệm (A)."}{" "}
            {done} hoàn thành · {shown.length - done} đang chờ
            {late > 0 && <span className="tk-late"> · {late} quá hạn</span>}
          </div>
        </div>
        {watchTasks.length > 0 && (
          <Segmented
            value={active}
            onChange={(v) => setScope(v as Scope)}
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
      ) : (
        <TaskBoard
          tasks={shown}
          showMeeting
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
