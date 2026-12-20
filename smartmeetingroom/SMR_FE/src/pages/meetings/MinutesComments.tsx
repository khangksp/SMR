import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CheckOutlined, DeleteOutlined, RollbackOutlined } from "@ant-design/icons";
import { Button, Input, Tooltip } from "antd";
import dayjs from "dayjs";

import type { MinutesComment } from "@/types";

/**
 * Ghi chú như Word: một cột bên phải tờ biên bản, mỗi ghi chú nằm ngang đúng đoạn được ghi chú, không che chữ.
 * Ghi chú chồng nhau thì đẩy xuống dưới. Bấm ghi chú thì đoạn tương ứng sáng lên (và ngược lại).
 */

export interface CommentDraft {
  blockId: string;
  quote: string | null;
}

interface Props {
  comments: MinutesComment[];
  draft: CommentDraft | null;
  activeId: number | null;
  showDone: boolean;
  canWrite: boolean;
  myUserId: number | null;
  /** Đổi mỗi khi tờ biên bản đổi bố cục (gõ, thêm đoạn...) để đo lại vị trí. */
  layoutKey: unknown;
  onActivate: (c: MinutesComment | null) => void;
  onSubmitDraft: (text: string) => Promise<unknown>;
  onCancelDraft: () => void;
  onReply: (c: MinutesComment, text: string) => Promise<unknown>;
  onResolve: (c: MinutesComment, done: boolean) => void;
  onDelete: (c: MinutesComment) => void;
}

const GAP = 8;

function initials(name: string | null) {
  const parts = (name ?? "?").trim().split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0].slice(0, 2)).toUpperCase();
}

function when(iso: string) {
  const d = dayjs(iso);
  return d.isSame(dayjs(), "day") ? d.format("HH:mm") : d.format("HH:mm DD/MM");
}

export function blockEl(blockId: string) {
  return document.querySelector<HTMLElement>(`.me-paper .me-block[data-bid="${CSS.escape(blockId)}"]`);
}

function Composer({
  placeholder,
  okText,
  autoFocus,
  onOk,
  onCancel,
}: {
  placeholder: string;
  okText: string;
  autoFocus?: boolean;
  onOk: (text: string) => Promise<unknown>;
  onCancel?: () => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await onOk(text.trim());
      setText("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="me-cmt__compose" onClick={(e) => e.stopPropagation()}>
      <Input.TextArea
        autoFocus={autoFocus}
        autoSize={{ minRows: 2, maxRows: 8 }}
        value={text}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            send();
          } else if (e.key === "Escape" && onCancel) onCancel();
        }}
        maxLength={4000}
      />
      <div className="me-cmt__actions">
        {onCancel && (
          <Button size="small" type="text" onClick={onCancel}>
            Huỷ
          </Button>
        )}
        <Tooltip title="Ctrl+Enter">
          <Button size="small" type="primary" disabled={!text.trim()} loading={busy} onClick={send}>
            {okText}
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}

export function CommentRail({
  comments,
  draft,
  activeId,
  showDone,
  canWrite,
  myUserId,
  layoutKey,
  onActivate,
  onSubmitDraft,
  onCancelDraft,
  onReply,
  onResolve,
  onDelete,
}: Props) {
  const railRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef(new Map<string, HTMLDivElement>());
  const [tops, setTops] = useState<Record<string, number>>({});
  const [tick, setTick] = useState(0);

  const shown = comments.filter((c) => showDone || !c.da_xu_ly);
  // Ghi chú đang soạn xếp cùng các ghi chú khác theo vị trí đoạn
  type Item = { key: string; blockId: string; c?: MinutesComment };
  const items: Item[] = [...shown.map((c) => ({ key: `c${c.id}`, blockId: c.block_id, c }))];
  if (draft) items.push({ key: "draft", blockId: draft.blockId });

  // Đo lại khi tờ biên bản đổi kích thước (gõ thêm dòng, đổi cỡ cửa sổ)
  useEffect(() => {
    const paper = document.querySelector(".me-paper");
    if (!paper) return;
    const ro = new ResizeObserver(() => setTick((t) => t + 1));
    ro.observe(paper);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const base = rail.getBoundingClientRect().top;
    const anchors = items.map((it) => {
      const el = blockEl(it.blockId);
      return { it, at: el ? el.getBoundingClientRect().top - base : 0, lost: !el };
    });
    // Ghi chú đang chọn đứng đúng ngang đoạn của nó, các ghi chú khác dạt lên / xuống như Word
    anchors.sort((a, b) => a.at - b.at || (a.it.c?.id ?? 1e9) - (b.it.c?.id ?? 1e9));
    const next: Record<string, number> = {};
    const height = (k: string) => itemRefs.current.get(k)?.offsetHeight ?? 60;
    const pin = anchors.findIndex((a) => a.it.key === (activeId != null ? `c${activeId}` : draft ? "draft" : ""));
    if (pin >= 0) {
      next[anchors[pin].it.key] = anchors[pin].at;
      for (let i = pin + 1; i < anchors.length; i++) {
        const prev = anchors[i - 1].it.key;
        next[anchors[i].it.key] = Math.max(anchors[i].at, next[prev] + height(prev) + GAP);
      }
      for (let i = pin - 1; i >= 0; i--) {
        const below = anchors[i + 1].it.key;
        next[anchors[i].it.key] = Math.min(anchors[i].at, next[below] - height(anchors[i].it.key) - GAP);
      }
    } else {
      let bottom = -Infinity;
      for (const a of anchors) {
        const top = Math.max(a.at, bottom + GAP);
        next[a.it.key] = top;
        bottom = top + height(a.it.key);
      }
    }
    // Không để ghi chú trồi lên trên đầu cột
    const minTop = Math.min(0, ...Object.values(next));
    if (minTop < 0) Object.keys(next).forEach((k) => (next[k] -= minTop));
    const same = Object.keys(next).length === Object.keys(tops).length && Object.keys(next).every((k) => Math.abs((tops[k] ?? -1) - next[k]) < 1);
    if (!same) setTops(next);
  });

  const total = items.length ? Math.max(...items.map((it) => (tops[it.key] ?? 0) + (itemRefs.current.get(it.key)?.offsetHeight ?? 60))) : 0;

  return (
    <div className="me-rail" ref={railRef} style={{ minHeight: total + 20 }} data-tick={tick} data-layout={String(layoutKey ?? "")}>
      {items.map((it) => {
        const ref = (el: HTMLDivElement | null) => {
          if (el) itemRefs.current.set(it.key, el);
          else itemRefs.current.delete(it.key);
        };
        const style = { top: tops[it.key] ?? 0 };
        if (!it.c) {
          return (
            <div key={it.key} ref={ref} className="me-cmt is-active is-draft" style={style}>
              {draft?.quote && <div className="me-cmt__quote">“{draft.quote}”</div>}
              <Composer placeholder="Nhập ghi chú cho Thư ký…" okText="Ghi chú" autoFocus onOk={onSubmitDraft} onCancel={onCancelDraft} />
            </div>
          );
        }
        const c = it.c;
        const active = activeId === c.id;
        const lost = !blockEl(c.block_id);
        return (
          <div
            key={it.key}
            ref={ref}
            className={`me-cmt${active ? " is-active" : ""}${c.da_xu_ly ? " is-done" : ""}`}
            style={style}
            onClick={() => onActivate(active ? null : c)}
          >
            <div className="me-cmt__head">
              <span className="me-cmt__ava">{initials(c.ho_va_ten)}</span>
              <span className="me-cmt__who">
                <b>{c.ho_va_ten ?? "Không rõ"}</b>
                <small>{when(c.created_at)}</small>
              </span>
              {canWrite && (
                <span className="me-cmt__tools" onClick={(e) => e.stopPropagation()}>
                  <Tooltip title={c.da_xu_ly ? "Mở lại" : "Đánh dấu đã sửa"}>
                    <Button
                      size="small"
                      type="text"
                      icon={c.da_xu_ly ? <RollbackOutlined /> : <CheckOutlined />}
                      onClick={() => onResolve(c, !c.da_xu_ly)}
                    />
                  </Tooltip>
                  {c.user_id === myUserId && (
                    <Tooltip title="Xoá ghi chú">
                      <Button size="small" type="text" icon={<DeleteOutlined />} onClick={() => onDelete(c)} />
                    </Tooltip>
                  )}
                </span>
              )}
            </div>
            {lost && <div className="me-cmt__lost">Đoạn này đã bị xoá khỏi biên bản</div>}
            {c.trich_dan && <div className="me-cmt__quote">“{c.trich_dan}”</div>}
            <div className="me-cmt__text">{c.noi_dung}</div>
            {c.da_xu_ly && <div className="me-cmt__done">Đã sửa</div>}
            {c.tra_loi.map((r) => (
              <div key={r.id} className="me-cmt__reply">
                <span className="me-cmt__ava me-cmt__ava--sm">{initials(r.ho_va_ten)}</span>
                <div>
                  <b>{r.ho_va_ten}</b> <small>{when(r.created_at)}</small>
                  <div className="me-cmt__text">{r.noi_dung}</div>
                </div>
              </div>
            ))}
            {active && canWrite && (
              <Composer placeholder="Trả lời…" okText="Trả lời" onOk={(t) => onReply(c, t)} />
            )}
          </div>
        );
      })}
    </div>
  );
}
