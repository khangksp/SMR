import { useEffect, useMemo, useState, type DragEvent, type ReactNode } from "react";
import {
  CalendarOutlined,
  CameraOutlined,
  CheckCircleFilled,
  ClockCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  FileTextOutlined,
  MinusCircleOutlined,
  PictureOutlined,
} from "@ant-design/icons";
import { App, Button, DatePicker, Empty, Image, Input, Modal, Progress, Segmented, Skeleton, Spin, Tag, Tooltip, Typography, Upload } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useNavigate, useSearchParams } from "react-router-dom";

import { ApiClientError } from "@/api/client";
import { ROUTES } from "@/constants/routes";
import { useMyMeetingRoles } from "@/hooks/useMyMeetingRoles";
import { useSocketEvent } from "@/hooks/useSocketEvent";
import { taskService } from "@/services/taskService";
import { VaiTro, type MeetingTask, type TaskEvidence, type TrangThaiCongViec, type VaiTroRaci } from "@/types";

const { Text } = Typography;

const STATUS: Record<TrangThaiCongViec, { label: string; color: string; icon: ReactNode }> = {
  CHUA_LAM: { label: "Chưa làm", color: "#64748b", icon: <MinusCircleOutlined /> },
  DANG_LAM: { label: "Đang làm", color: "#2563eb", icon: <ClockCircleOutlined /> },
  HOAN_THANH: { label: "Hoàn thành", color: "#059669", icon: <CheckCircleFilled /> },
};
const ORDER: TrangThaiCongViec[] = ["CHUA_LAM", "DANG_LAM", "HOAN_THANH"];
const RACI_COLOR: Record<VaiTroRaci, string> = { R: "red", A: "volcano", C: "blue", I: "default" };
const RACI_LABEL: Record<VaiTroRaci, string> = { R: "Thực hiện", A: "Chịu trách nhiệm", C: "Tham vấn", I: "Được thông báo" };
const DRAG_MIME = "application/x-smr-task";

/** Hạn so với hôm nay: chữ và màu (quá hạn đỏ, sắp tới hạn cam). */
function deadline(t: MeetingTask) {
  if (!t.thoi_han) return { text: "Chưa đặt hạn", tone: "none" as const };
  const days = dayjs(t.thoi_han).startOf("day").diff(dayjs().startOf("day"), "day");
  const date = dayjs(t.thoi_han).format("DD/MM/YYYY");
  if (t.trang_thai === "HOAN_THANH") return { text: `Hạn ${date}`, tone: "done" as const };
  if (days < 0) return { text: `Quá hạn ${-days} ngày`, tone: "late" as const, date };
  if (days === 0) return { text: "Hạn hôm nay", tone: "soon" as const, date };
  if (days <= 3) return { text: `Còn ${days} ngày`, tone: "soon" as const, date };
  return { text: `Còn ${days} ngày`, tone: "ok" as const, date };
}

function grouped(list: MeetingTask["assignees"]) {
  const out: { user_id: number; ho_va_ten: string | null; roles: VaiTroRaci[] }[] = [];
  list.forEach((a) => {
    let g = out.find((x) => x.user_id === a.user_id);
    if (!g) out.push((g = { user_id: a.user_id, ho_va_ten: a.ho_va_ten, roles: [] }));
    if (!g.roles.includes(a.vai_tro)) g.roles.push(a.vai_tro);
  });
  out.forEach((g) => g.roles.sort((x, y) => "RACI".indexOf(x) - "RACI".indexOf(y)));
  return out;
}

/** Ảnh minh chứng: lấy kèm token thành blob URL. */
function EvidenceThumb({ ev, canDelete, onDelete }: { ev: TaskEvidence; canDelete: boolean; onDelete: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    let alive = true;
    taskService
      .evidenceUrl(ev.url)
      .then((u) => {
        url = u;
        if (alive) setSrc(u);
        else URL.revokeObjectURL(u);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [ev.url]);
  return (
    <div className="tk-ev">
      {src ? <Image src={src} width={96} height={96} style={{ objectFit: "cover" }} /> : <Spin size="small" />}
      <div className="tk-ev__who" title={`${ev.ho_va_ten ?? ""} · ${dayjs(ev.created_at).format("HH:mm DD/MM")}`}>
        {ev.ho_va_ten ?? ""}
      </div>
      {canDelete && (
        <Tooltip title="Xoá ảnh">
          <button type="button" className="tk-ev__del" onClick={onDelete}>
            <DeleteOutlined />
          </button>
        </Tooltip>
      )}
    </div>
  );
}

/** Popup chi tiết một việc: trạng thái, gia hạn (Chủ trì/Thư ký), người được giao, ảnh minh chứng.
 * Dùng chung cho tab Công việc của cuộc họp và trang Công việc. `onChanged`: nạp lại danh sách sau khi sửa. */
export function TaskModal({
  task,
  onClose,
  onStatus,
  onChanged,
  showMeeting = false,
}: {
  task: MeetingTask | null;
  onClose: () => void;
  onStatus: (t: MeetingTask, s: TrangThaiCongViec) => void;
  onChanged: () => void;
  showMeeting?: boolean;
}) {
  const { message, modal } = App.useApp();
  const navigate = useNavigate();
  const [uploading, setUploading] = useState(false);
  const [editDeadline, setEditDeadline] = useState(false);
  const refresh = onChanged;
  if (!task) return null;
  const dl = deadline(task);
  const can = Boolean(task.co_the_cap_nhat);
  const evidence = task.minh_chung ?? [];

  const upload = async (files: File[]) => {
    setUploading(true);
    try {
      await taskService.addEvidence(task.id, files);
      message.success(files.length > 1 ? `Đã gửi ${files.length} ảnh minh chứng.` : "Đã gửi ảnh minh chứng.");
      refresh();
    } catch (err) {
      message.error(err instanceof ApiClientError ? err.message : "Không gửi được ảnh.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <Modal open onCancel={onClose} footer={null} width={640} className="tk-modal" title={null} centered>
      <div className="tk-modal__top">
        <Tag color={STATUS[task.trang_thai].color} icon={STATUS[task.trang_thai].icon}>
          {STATUS[task.trang_thai].label}
        </Tag>
        {(task.vai_tro_cua_toi ?? []).map((r) => (
          <Tag key={r} color={RACI_COLOR[r]}>
            Bạn: {r} · {RACI_LABEL[r]}
          </Tag>
        ))}
      </div>
      <h3 className="tk-modal__title">{task.ten_cong_viec}</h3>
      {showMeeting && task.meeting_tieu_de && (
        <a
          className="tk-modal__meeting"
          onClick={() => {
            onClose();
            navigate(ROUTES.MEETING_DETAIL(task.meeting_id, "tasks"));
          }}
        >
          <CalendarOutlined /> {task.meeting_tieu_de}
        </a>
      )}
      <div className="tk-dlrow">
        <div className={`tk-dl tk-dl--${dl.tone}`}>
          <CalendarOutlined /> {dl.text}
          {"date" in dl && dl.date ? ` · ${dl.date}` : ""}
        </div>
        {task.co_the_sua_han ? (
          <Button size="small" type="link" icon={<EditOutlined />} onClick={() => setEditDeadline(true)}>
            {task.thoi_han ? "Gia hạn / sửa hạn" : "Đặt hạn"}
          </Button>
        ) : null /* không có quyền sửa hạn thì không hiện nút */}
      </div>
      {editDeadline && <DeadlineModal task={task} onClose={() => setEditDeadline(false)} onSaved={refresh} />}

      <div className="tk-sec">Nội dung trong biên bản</div>
      <div className="tk-body">{task.noi_dung}</div>

      <div className="tk-sec">Người được giao</div>
      <div className="tk-people">
        {grouped(task.assignees).map((g) => (
          <span key={g.user_id} className="tk-person">
            {g.roles.map((r) => (
              <Tooltip key={r} title={RACI_LABEL[r]}>
                <Tag color={RACI_COLOR[r]} style={{ marginInlineEnd: 2 }}>
                  {r}
                </Tag>
              </Tooltip>
            ))}
            {g.ho_va_ten}
          </span>
        ))}
      </div>

      {can && (
        <>
          <div className="tk-sec">Trạng thái</div>
          <Segmented
            block
            value={task.trang_thai}
            onChange={(v) => onStatus(task, v as TrangThaiCongViec)}
            options={ORDER.map((s) => ({ value: s, label: STATUS[s].label, icon: STATUS[s].icon }))}
          />
        </>
      )}

      <div className="tk-sec">
        Ảnh minh chứng {evidence.length > 0 && <Text type="secondary">({evidence.length})</Text>}
      </div>
      <div className="tk-evs">
        <Image.PreviewGroup>
          {evidence.map((ev) => (
            <EvidenceThumb
              key={ev.id}
              ev={ev}
              canDelete={can}
              onDelete={() =>
                modal.confirm({
                  title: "Xoá ảnh minh chứng này?",
                  okText: "Xoá",
                  okButtonProps: { danger: true },
                  cancelText: "Đóng",
                  onOk: () => taskService.deleteEvidence(task.id, ev.id).then(refresh),
                })
              }
            />
          ))}
        </Image.PreviewGroup>
        {can && (
          <Upload
            accept="image/*"
            multiple
            showUploadList={false}
            beforeUpload={(file, list) => {
              // Upload gọi beforeUpload cho từng ảnh; gửi cả lô một lần ở ảnh cuối
              if (file === list[list.length - 1]) upload(list as unknown as File[]);
              return false;
            }}
          >
            <button type="button" className="tk-ev tk-ev--add" disabled={uploading}>
              {uploading ? <Spin size="small" /> : <CameraOutlined />}
              <span>{uploading ? "Đang gửi" : "Thêm ảnh"}</span>
            </button>
          </Upload>
        )}
        {!can && !evidence.length && (
          <Text type="secondary">
            <PictureOutlined /> Chưa có ảnh minh chứng.
          </Text>
        )}
      </div>

      <div className="tk-modal__foot">
        <Button
          type="link"
          icon={<FileTextOutlined />}
          onClick={() => {
            onClose();
            navigate(`${ROUTES.MEETING_DETAIL(task.meeting_id, "minutes")}&blk=${encodeURIComponent(task.block_id)}`);
          }}
        >
          Xem đoạn này trong biên bản
        </Button>
      </div>
    </Modal>
  );
}

/**
 * Bảng 3 cột Chưa làm / Đang làm / Hoàn thành. Kéo thẻ sang cột khác (việc mình là R/A) để đổi trạng thái,
 * bấm thẻ để mở chi tiết. `showPeople`: hiện người thực hiện thay vì vai của mình (chế độ theo dõi).
 * `showMeeting`: hiện tên cuộc họp trên thẻ (trang Công việc gom nhiều cuộc họp). `onDeadline`: nút gia hạn
 * nhanh trên thẻ cho việc mình được sửa hạn.
 */
export function TaskBoard({
  tasks,
  showPeople = false,
  showMeeting = false,
  onOpen,
  onStatus,
  onDeadline,
}: {
  tasks: MeetingTask[];
  showPeople?: boolean;
  showMeeting?: boolean;
  onOpen: (t: MeetingTask) => void;
  onStatus: (t: MeetingTask, s: TrangThaiCongViec) => void;
  onDeadline?: (t: MeetingTask) => void;
}) {
  const [dragOver, setDragOver] = useState<TrangThaiCongViec | null>(null);
  const onDrop = (s: TrangThaiCongViec) => (e: DragEvent) => {
    setDragOver(null);
    const id = Number(e.dataTransfer.getData(DRAG_MIME));
    const t = tasks.find((x) => x.id === id);
    if (t?.co_the_cap_nhat) onStatus(t, s);
  };
  return (
    <div className="tk-board">
      {ORDER.map((s) => {
        const col = tasks.filter((t) => t.trang_thai === s);
        return (
          <div
            key={s}
            className={`tk-col tk-col--${s}${dragOver === s ? " is-over" : ""}`}
            onDragOver={(e) => {
              if (!Array.from(e.dataTransfer.types).includes(DRAG_MIME)) return;
              e.preventDefault();
              setDragOver(s);
            }}
            onDragLeave={() => setDragOver(null)}
            onDrop={onDrop(s)}
          >
            <div className="tk-col__head" style={{ color: STATUS[s].color }}>
              {STATUS[s].icon} {STATUS[s].label} <span className="tk-col__n">{col.length}</span>
            </div>
            {col.map((t) => {
              const dl = deadline(t);
              const ra = grouped(t.assignees).filter((g) => g.roles.some((r) => r === "R" || r === "A"));
              return (
                <div
                  key={t.id}
                  className={`tk-card${t.qua_han ? " is-late" : ""}`}
                  draggable={Boolean(t.co_the_cap_nhat)}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(DRAG_MIME, String(t.id));
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onClick={() => onOpen(t)}
                >
                  <div className="tk-card__title">{t.ten_cong_viec}</div>
                  {showMeeting && t.meeting_tieu_de && <div className="tk-card__meeting">{t.meeting_tieu_de}</div>}
                  <div className={`tk-dl tk-dl--${dl.tone}`}>
                    <CalendarOutlined /> {dl.text}
                    {"date" in dl && dl.date ? ` · ${dl.date}` : ""}
                  </div>
                  <div className="tk-card__foot">
                    {showPeople ? (
                      <span className="tk-card__people">
                        {ra.map((g) => (
                          <span key={g.user_id}>
                            <b>{g.roles.filter((r) => r === "R" || r === "A").join("")}</b> {g.ho_va_ten}
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span>
                        {(t.vai_tro_cua_toi ?? []).map((r) => (
                          <Tag key={r} color={RACI_COLOR[r]} style={{ marginInlineEnd: 4 }}>
                            {r}
                          </Tag>
                        ))}
                      </span>
                    )}
                    {onDeadline && t.co_the_sua_han && (
                      <Tooltip title={t.thoi_han ? "Gia hạn / sửa hạn" : "Đặt hạn"}>
                        <Button
                          size="small"
                          type="text"
                          icon={<EditOutlined />}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeadline(t);
                          }}
                        />
                      </Tooltip>
                    )}
                    {(t.minh_chung?.length ?? 0) > 0 && (
                      <Tooltip title="Ảnh minh chứng">
                        <span className="tk-card__ev">
                          <PictureOutlined /> {t.minh_chung?.length}
                        </span>
                      </Tooltip>
                    )}
                  </div>
                </div>
              );
            })}
            {!col.length && <div className="tk-col__empty">{s === "HOAN_THANH" ? "Chưa xong việc nào" : "Trống"}</div>}
          </div>
        );
      })}
    </div>
  );
}

/** Việc giao trong biên bản đã duyệt. Mỗi người chỉ thấy việc của mình; Chủ trì, Thư ký xem thêm cả cuộc họp
 * để đôn đốc. Kéo thẻ sang cột khác (hoặc mở thẻ) để đổi trạng thái. */
/**
 * Chủ trì / Thư ký đặt, gia hạn hoặc bỏ thời hạn một việc. BE chặn khi chính họ là R/A của việc, chặn hạn
 * trước hôm nay; đổi hạn thì R/A nhận thông báo (kèm lý do) và việc được nhắc hạn lại từ đầu.
 */
export function DeadlineModal({ task, onClose, onSaved }: { task: MeetingTask; onClose: () => void; onSaved: () => void }) {
  const { message } = App.useApp();
  const [value, setValue] = useState(task.thoi_han ? dayjs(task.thoi_han) : null);
  const [reason, setReason] = useState("");
  const save = useMutation({
    mutationFn: (thoiHan: string | null) => taskService.updateDeadline(task.id, thoiHan, reason.trim() || undefined),
    onSuccess: (_, thoiHan) => {
      message.success(thoiHan ? "Đã cập nhật thời hạn — người thực hiện đã được báo." : "Đã bỏ thời hạn của việc.");
      onSaved();
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiClientError ? err.message : "Không đổi được thời hạn."),
  });
  const unchanged = (value ? value.format("YYYY-MM-DD") : null) === (task.thoi_han ?? null);
  return (
    <Modal
      open
      title="Thời hạn công việc"
      onCancel={onClose}
      width={420}
      footer={[
        task.thoi_han ? (
          <Button key="clear" danger disabled={save.isPending} onClick={() => save.mutate(null)}>
            Bỏ hạn
          </Button>
        ) : null,
        <Button key="cancel" onClick={onClose}>
          Huỷ
        </Button>,
        <Button
          key="ok"
          type="primary"
          loading={save.isPending}
          disabled={!value || unchanged}
          onClick={() => value && save.mutate(value.format("YYYY-MM-DD"))}
        >
          Lưu
        </Button>,
      ]}
    >
      <div style={{ marginBottom: 6, fontWeight: 600 }}>{task.ten_cong_viec}</div>
      <div style={{ marginBottom: 12, color: "#64748b", fontSize: 13 }}>
        Hạn hiện tại: {task.thoi_han ? dayjs(task.thoi_han).format("DD/MM/YYYY") : "chưa đặt"}
      </div>
      <DatePicker
        style={{ width: "100%" }}
        format="DD/MM/YYYY"
        value={value}
        onChange={(d) => setValue(d)}
        allowClear={false}
        placeholder="Chọn hạn mới"
        disabledDate={(d) => d.isBefore(dayjs().startOf("day"))}
      />
      <Input.TextArea
        style={{ marginTop: 12 }}
        rows={2}
        maxLength={300}
        showCount
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Lý do (không bắt buộc) — gửi kèm thông báo cho người thực hiện"
      />
    </Modal>
  );
}

export function TasksTab({ meetingId }: { meetingId: number }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const key = ["meeting-tasks", meetingId];
  const { hasRole } = useMyMeetingRoles(meetingId);
  const isManager = hasRole(VaiTro.CHU_TRI, VaiTro.THU_KY);
  const [scope, setScope] = useState<"mine" | "all">("mine");
  const [openId, setOpenId] = useState<number | null>(null);
  const { data, isLoading } = useQuery({ queryKey: key, queryFn: () => taskService.listByMeeting(meetingId) });
  // ?task=<id> (bấm thông báo việc) → mở luôn popup việc đó, rồi bỏ tham số khỏi địa chỉ
  const [searchParams, setSearchParams] = useSearchParams();
  const wantTask = Number(searchParams.get("task")) || null;
  useEffect(() => {
    if (!wantTask || !data) return;
    const t = data.find((x) => x.id === wantTask);
    if (t) {
      setOpenId(t.id);
      // việc của người khác (Chủ trì/Thư ký xem) chỉ nằm ở chế độ "Cả cuộc họp"
      if (!(t.vai_tro_cua_toi ?? []).length) setScope("all");
    }
    const next = new URLSearchParams(searchParams);
    next.delete("task");
    setSearchParams(next, { replace: true });
  }, [wantTask, data, searchParams, setSearchParams]);
  useSocketEvent<{ meeting_id: number }>("tasks_updated", (e) => {
    if (e?.meeting_id === meetingId) qc.invalidateQueries({ queryKey: key });
  });
  const mutation = useMutation({
    mutationFn: ({ id, s }: { id: number; s: TrangThaiCongViec }) => taskService.updateStatus(id, s),
    onMutate: async ({ id, s }) => {
      // Đổi ngay trên màn hình, lỗi thì tải lại
      qc.setQueryData<MeetingTask[]>(key, (old) => old?.map((t) => (t.id === id ? { ...t, trang_thai: s } : t)));
    },
    onSuccess: (_, v) => {
      if (v.s === "HOAN_THANH") message.success("Đã hoàn thành việc.");
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
    onError: (err) => message.error(err instanceof ApiClientError ? err.message : "Không cập nhật được."),
  });

  const tasks = useMemo(() => data ?? [], [data]);
  const mine = useMemo(() => tasks.filter((t) => (t.vai_tro_cua_toi ?? []).length > 0), [tasks]);
  const shown = isManager && scope === "all" ? tasks : mine;
  const open = tasks.find((t) => t.id === openId) ?? null;

  if (isLoading) return <Skeleton active />;
  if (!tasks.length)
    return <Empty description="Chưa có công việc. Các đoạn biên bản có giao người sẽ thành công việc khi Chủ trì duyệt biên bản." />;

  const done = shown.filter((t) => t.trang_thai === "HOAN_THANH").length;
  const late = shown.filter((t) => t.qua_han).length;
  const pct = shown.length ? Math.round((done / shown.length) * 100) : 0;
  const setStatus = (t: MeetingTask, s: TrangThaiCongViec) => s !== t.trang_thai && mutation.mutate({ id: t.id, s });

  return (
    <div className="tk">
      <div className="tk-head">
        <Progress type="circle" percent={pct} size={64} strokeColor="#059669" format={() => `${done}/${shown.length}`} />
        <div className="tk-head__text">
          <div className="tk-head__title">{scope === "all" && isManager ? "Tiến độ cả cuộc họp" : "Việc của bạn"}</div>
          <div className="tk-head__sub">
            {done} hoàn thành · {shown.length - done} đang chờ
            {late > 0 && <span className="tk-late"> · {late} quá hạn</span>}
          </div>
        </div>
        {isManager && (
          <Segmented
            className="tk-scope"
            value={scope}
            onChange={(v) => setScope(v as "mine" | "all")}
            options={[
              { value: "mine", label: `Việc của tôi (${mine.length})` },
              { value: "all", label: `Cả cuộc họp (${tasks.length})` },
            ]}
          />
        )}
      </div>

      {!shown.length ? (
        <Empty
          description={
            <span>
              Bạn không được giao việc nào trong cuộc họp này.
              {isManager && (
                <>
                  {" "}
                  <a onClick={() => setScope("all")}>Xem cả cuộc họp</a>
                </>
              )}
            </span>
          }
        />
      ) : (
        <TaskBoard
          tasks={shown}
          showPeople={scope === "all" && isManager}
          onOpen={(t) => setOpenId(t.id)}
          onStatus={setStatus}
        />
      )}
      <TaskModal
        task={open}
        onClose={() => setOpenId(null)}
        onStatus={setStatus}
        onChanged={() => qc.invalidateQueries({ queryKey: key })}
      />
    </div>
  );
}
