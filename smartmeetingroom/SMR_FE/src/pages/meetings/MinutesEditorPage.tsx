import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  AlignCenterOutlined,
  AlignLeftOutlined,
  AlignRightOutlined,
  ArrowDownOutlined,
  ArrowLeftOutlined,
  ArrowUpOutlined,
  BgColorsOutlined,
  BoldOutlined,
  CaretDownOutlined,
  CheckOutlined,
  ClearOutlined,
  CommentOutlined,
  CloseOutlined,
  DeleteColumnOutlined,
  DeleteOutlined,
  DeleteRowOutlined,
  DownloadOutlined,
  FilePdfOutlined,
  FileWordOutlined,
  FontColorsOutlined,
  HighlightOutlined,
  HolderOutlined,
  InsertRowAboveOutlined,
  InsertRowBelowOutlined,
  InsertRowLeftOutlined,
  InsertRowRightOutlined,
  ItalicOutlined,
  MoreOutlined,
  PlusOutlined,
  RobotOutlined,
  RollbackOutlined,
  SaveOutlined,
  SendOutlined,
  TableOutlined,
  UnderlineOutlined,
  UnorderedListOutlined,
  UserAddOutlined,
  UserOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import {
  Alert,
  App,
  Button,
  Card,
  Checkbox,
  DatePicker,
  Dropdown,
  Empty,
  Input,
  Modal,
  Popover,
  Result,
  Select,
  Skeleton,
  Space,
  Tag,
  Tooltip,
  Typography,
  type RefSelectProps,
} from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Link, useParams } from "react-router-dom";

import { ApiClientError } from "@/api/client";
import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/hooks/useAuth";
import { useMeetingRoom } from "@/hooks/useMeetingRoom";
import { useOpinions } from "@/hooks/useOpinions";
import { useSocketEvent } from "@/hooks/useSocketEvent";
import { meetingMinutesService } from "@/services/meetingMinutesService";
import { suggestTaskName, taskProblem, withTaskFields } from "@/utils/taskText";
import { CommentRail, blockEl, type CommentDraft } from "./MinutesComments";
import { tableColWidths } from "./minutesLayout";
import type {
  CanLe,
  KieuDauDong,
  LoaiDoan,
  MinutesBlock,
  MinutesComment,
  MinutesEditorData,
  MinutesMeta,
  MinutesMetaText,
  MinutesAssignee,
  MinutesPerson,
  Opinion,
  ThutLe,
  VaiTroRaci,
} from "@/types";

const { Text, Title, Paragraph } = Typography;

const RACI: { value: VaiTroRaci; label: string; color: string }[] = [
  { value: "R", label: "Thực hiện", color: "red" },
  { value: "A", label: "Chịu trách nhiệm", color: "volcano" },
  { value: "C", label: "Tham vấn", color: "blue" },
  { value: "I", label: "Được thông báo", color: "default" },
];
const RACI_BY = Object.fromEntries(RACI.map((r) => [r.value, r]));
/** Kiểu đoạn trên thanh công cụ (giống ô Styles của Word). Bảng đổi qua menu ⋯ của đoạn. */
const STYLES: { loai: Exclude<LoaiDoan, "bang">; label: string; keys: string }[] = [
  { loai: "tieu_de", label: "Đề mục", keys: "Ctrl+Alt+1" },
  { loai: "noi_dung", label: "Đoạn văn", keys: "Ctrl+Alt+2" },
  { loai: "ky_thuat", label: "Ghi chú nhỏ", keys: "Ctrl+Alt+3" },
];
const COLORS = [
  { v: "#000000", label: "Đen" },
  { v: "#c00000", label: "Đỏ đậm" },
  { v: "#e03131", label: "Đỏ" },
  { v: "#e8590c", label: "Cam" },
  { v: "#2f9e44", label: "Xanh lá" },
  { v: "#1971c2", label: "Xanh dương" },
  { v: "#1f4e79", label: "Xanh đậm" },
  { v: "#7048e8", label: "Tím" },
];
const HIGHLIGHTS = [
  { v: "#fff3a3", label: "Vàng" },
  { v: "#c3fae8", label: "Xanh lá nhạt" },
  { v: "#d0ebff", label: "Xanh dương nhạt" },
  { v: "#ffd8e8", label: "Hồng" },
];
/** Màu nền ô bảng hay dùng trong văn bản hành chính (nhạt để chữ đen vẫn rõ). */
const SHADES = [
  { v: "#f2f2f2", label: "Xám nhạt" },
  { v: "#d9d9d9", label: "Xám" },
  { v: "#deeaf6", label: "Xanh dương nhạt" },
  { v: "#e2efd9", label: "Xanh lá nhạt" },
  { v: "#fff2cc", label: "Vàng nhạt" },
  { v: "#fbe4d5", label: "Cam nhạt" },
  { v: "#f4cccc", label: "Đỏ nhạt" },
  { v: "#e4dfec", label: "Tím nhạt" },
];
const SHORTCUTS: [string, string][] = [
  ["Ctrl+S", "Lưu"],
  ["Ctrl+Z", "Hoàn tác"],
  ["Ctrl+Y", "Làm lại"],
  ["Ctrl+B", "In đậm"],
  ["Ctrl+I", "In nghiêng"],
  ["Ctrl+U", "Gạch chân"],
  ["Ctrl+Space", "Xoá định dạng"],
  ["Ctrl+L / E / R / J", "Căn trái / giữa / phải / đều"],
  ["Ctrl+Shift+L", "Gạch đầu dòng"],
  ["Ctrl+A", "Chọn cả biên bản"],
  ["Ctrl+bấm / Ctrl+kéo", "Chọn thêm các đoạn rời nhau (Esc để bỏ)"],
  ["Ctrl+Alt+1 / 2 / 3", "Đề mục / Đoạn văn / Ghi chú nhỏ"],
  ["Alt+Shift+↑ / ↓", "Chuyển đoạn lên / xuống"],
  ["Enter", "Tách đoạn"],
  ["Shift+Enter", "Xuống dòng trong đoạn"],
  ["Backspace ở đầu đoạn", "Gộp với đoạn trên"],
];
/** Ba phông chữ hay dùng nhất trong văn bản (Times New Roman là mặc định của mẫu biên bản). */
const FONTS = ["Times New Roman", "Arial", "Calibri"];
const LIST_MARKS: Record<KieuDauDong, string> = { dash: "-", dot: "•", plus: "+" };
const LIST_LABELS: Record<KieuDauDong, string> = { dash: "Gạch ngang", dot: "Chấm tròn", plus: "Dấu cộng" };
/** 1 cm trên màn hình (96 dpi). */
const CM = 37.8;
const DEFAULT_INDENT: Record<LoaiDoan, ThutLe> = {
  noi_dung: { left: 0.75, first: 0 },
  tieu_de: { left: 0, first: 0 },
  ky_thuat: { left: 0, first: 0 },
  bang: { left: 0, first: 0 },
};
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
function fontLabel(raw: string) {
  const first = (raw || "").split(",")[0].replace(/["']/g, "").trim();
  return FONTS.find((f) => f.toLowerCase() === first.toLowerCase()) ?? (first || FONTS[0]);
}
const PERSON_MIME = "application/x-smr-person";
const BLOCK_MIME = "application/x-smr-block";

function errText(err: unknown, fallback: string) {
  return err instanceof ApiClientError ? err.message : fallback;
}

// ------------------------------------------------------------------ chữ có định dạng
const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const textToHtml = (t: string) => escapeHtml(t).replace(/\n/g, "<br>");
const blockHtml = (b: MinutesBlock) => b.html ?? textToHtml(b.text);
/** Chữ thuần của một đoạn HTML (DOMParser không chạy script, không tải ảnh). */
function htmlToText(html: string) {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, "\n"), "text/html");
  return (doc.body.textContent ?? "").replace(/ /g, " ");
}
function fragHtml(range: Range) {
  const d = document.createElement("div");
  d.appendChild(range.cloneContents());
  return d.innerHTML;
}
/** Phần trước và sau con trỏ của ô đang gõ, giữ nguyên định dạng. */
function splitAtCaret(el: HTMLElement) {
  const sel = window.getSelection();
  if (!sel?.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!el.contains(r.startContainer)) return null;
  const head = document.createRange();
  head.selectNodeContents(el);
  head.setEnd(r.startContainer, r.startOffset);
  const tail = document.createRange();
  tail.selectNodeContents(el);
  tail.setStart(r.endContainer, r.endOffset);
  return { head: fragHtml(head), tail: fragHtml(tail), collapsed: r.collapsed };
}
/** Vị trí trong ô ứng với ký tự thứ `pos` của chữ thuần (xuống dòng tính 1). */
function pointAt(el: HTMLElement, pos: number): { node: Node; offset: number } {
  let left = pos;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let node = walker.nextNode();
  while (node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const len = node.textContent?.length ?? 0;
      if (left <= len) return { node, offset: left };
      left -= len;
    } else if ((node as Element).tagName === "BR") {
      if (left === 0) {
        const parent = node.parentNode as Node;
        return { node: parent, offset: Array.prototype.indexOf.call(parent.childNodes, node) };
      }
      left -= 1;
    }
    node = walker.nextNode();
  }
  return { node: el, offset: el.childNodes.length };
}
function textLenBefore(el: HTMLElement, node: Node, offset: number) {
  const r = document.createRange();
  r.selectNodeContents(el);
  r.setEnd(node, offset);
  return htmlToText(fragHtml(r)).length;
}
/** Nhớ vùng đang chọn theo vị trí chữ, để dựng lại sau khi định dạng (trình duyệt thay các nút chữ khi định dạng). */
function rememberSelection() {
  const sel = window.getSelection();
  if (!sel?.rangeCount) return () => undefined;
  const r = sel.getRangeAt(0).cloneRange();
  const hostOf = (n: Node) =>
    (n.nodeType === Node.ELEMENT_NODE ? (n as Element) : n.parentElement)?.closest<HTMLElement>(".me-paper .me-rich") ?? null;
  const a = hostOf(r.startContainer);
  const z = hostOf(r.endContainer);
  const sp = a ? textLenBefore(a, r.startContainer, r.startOffset) : 0;
  const ep = z ? textLenBefore(z, r.endContainer, r.endOffset) : 0;
  const aId = a?.id;
  const zId = z?.id;
  return () => {
    const s = window.getSelection();
    if (!s) return;
    const A = aId ? document.getElementById(aId) : null;
    const Z = zId ? document.getElementById(zId) : null;
    const p1 = A ? pointAt(A, sp) : { node: r.startContainer, offset: r.startOffset };
    const p2 = Z ? pointAt(Z, ep) : { node: r.endContainer, offset: r.endOffset };
    try {
      s.setBaseAndExtent(p1.node, p1.offset, p2.node, p2.offset);
    } catch {
      /* vùng chọn cũ không còn: bỏ qua */
    }
  };
}

/** Đặt con trỏ tại vị trí thứ `pos` tính theo chữ thuần (xuống dòng tính 1). */
function placeCaret(el: HTMLElement, pos: number) {
  // Không để trình duyệt tự cuộn (nó không biết thanh công cụ, thước dính ở trên): chỉ cuộn khi đoạn bị
  // khuất, và cuộn theo scroll-margin để đoạn nằm ngay dưới thanh công cụ.
  el.focus({ preventScroll: true });
  const box = el.getBoundingClientRect();
  const top = (document.querySelector(".me-ruler") ?? document.querySelector(".me-tb"))?.getBoundingClientRect().bottom ?? 0;
  if (box.top < top || box.top > window.innerHeight - 40) el.scrollIntoView({ block: box.top < top ? "start" : "nearest" });
  const sel = window.getSelection();
  if (!sel) return;
  const r = document.createRange();
  let left = pos;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let node = walker.nextNode();
  while (node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const len = node.textContent?.length ?? 0;
      if (left <= len) {
        r.setStart(node, left);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
        return;
      }
      left -= len;
    } else if ((node as Element).tagName === "BR") {
      if (left === 0) {
        r.setStartBefore(node);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
        return;
      }
      left -= 1;
    }
    node = walker.nextNode();
  }
  r.selectNodeContents(el);
  r.collapse(false);
  sel.removeAllRanges();
  sel.addRange(r);
}
function caretPos(el: HTMLElement) {
  const parts = splitAtCaret(el);
  return parts ? htmlToText(parts.head).length : 0;
}

/** Các đoạn chọn rời nhau bằng Ctrl+bấm / Ctrl+kéo (như Word). Trình duyệt chỉ cho một vùng bôi đen liền
 * nên trang tự giữ danh sách này (theo thứ tự trên trang); khác rỗng thì các thao tác định dạng, xoá, chép,
 * giao việc áp cho đúng các đoạn này. */
let pickedIds: string[] = [];
function pickedHosts() {
  return pickedIds
    .map((id) => document.getElementById(`blk-${id}`))
    .filter((el): el is HTMLElement => Boolean(el))
    .map((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return { el, range };
    });
}

/** Các ô gõ trên tờ biên bản nằm trong vùng đang chọn (Ctrl+A hoặc kéo chuột qua nhiều đoạn), kèm phần được chọn của từng ô. */
function hostsInSelection() {
  if (pickedIds.length) {
    const ph = pickedHosts();
    if (ph.length) return ph;
  }
  return nativeHosts();
}
/** Như trên nhưng chỉ xét vùng bôi đen của trình duyệt (không tính các đoạn chọn bằng Ctrl). */
function nativeHosts() {
  const sel = window.getSelection();
  const paper = document.querySelector(".me-paper");
  if (!sel?.rangeCount || !paper || sel.isCollapsed) return [];
  const r = sel.getRangeAt(0);
  return Array.from(paper.querySelectorAll<HTMLElement>(".me-rich"))
    .filter((el) => r.intersectsNode(el))
    .map((el) => {
      const sub = document.createRange();
      sub.selectNodeContents(el);
      if (el.contains(r.startContainer)) sub.setStart(r.startContainer, r.startOffset);
      if (el.contains(r.endContainer)) sub.setEnd(r.endContainer, r.endOffset);
      return { el, range: sub };
    });
}
/** Ô bảng được chọn: các ô đang tô chọn (kéo chuột qua ô), hoặc các ô nằm trong vùng bôi đen qua nhiều đoạn. */
function cellTargets(): HTMLElement[] {
  const marked = Array.from(document.querySelectorAll<HTMLElement>(".me-paper .is-csel .me-cell"));
  if (marked.length) return marked.filter((c) => c.isContentEditable);
  const sel = window.getSelection();
  if (!sel?.rangeCount || sel.isCollapsed) return [];
  const r = sel.getRangeAt(0);
  const f = document.activeElement?.closest?.(".me-cell");
  if (f && f.contains(r.startContainer) && f.contains(r.endContainer)) return [];
  return Array.from(document.querySelectorAll<HTMLElement>(".me-paper .me-cell")).filter(
    (c) => c.isContentEditable && r.intersectsNode(c),
  );
}

/** Ô đang gõ, nếu vùng chọn chỉ nằm trong ô đó. Chọn qua nhiều đoạn thì trả về null (trình duyệt có thể
 * vẫn coi đoạn đầu là ô đang gõ, nhưng định dạng phải áp cho cả vùng). */
function soloHost(): HTMLElement | null {
  const f = document.activeElement?.closest?.(".me-rich, .me-cell") as HTMLElement | null;
  if (!f || !f.isContentEditable || cellTargets().length) return null;
  return hostsInSelection().length > 1 ? null : f;
}
const ALIGNS: { v: CanLe; label: string; keys: string; icon: ReactNode }[] = [
  { v: "left", label: "Căn trái", keys: "Ctrl+L", icon: <AlignLeftOutlined /> },
  { v: "center", label: "Căn giữa", keys: "Ctrl+E", icon: <AlignCenterOutlined /> },
  { v: "right", label: "Căn phải", keys: "Ctrl+R", icon: <AlignRightOutlined /> },
  {
    v: "justify",
    label: "Căn đều hai bên",
    keys: "Ctrl+J",
    icon: (
      <svg viewBox="0 0 16 16" width="1em" height="1em" fill="currentColor" aria-hidden>
        <rect x="1" y="2" width="14" height="1.6" rx=".5" />
        <rect x="1" y="5.5" width="14" height="1.6" rx=".5" />
        <rect x="1" y="9" width="14" height="1.6" rx=".5" />
        <rect x="1" y="12.5" width="14" height="1.6" rx=".5" />
      </svg>
    ),
  },
];
const ALIGN_KEYS: Record<string, CanLe> = { KeyL: "left", KeyE: "center", KeyR: "right", KeyJ: "justify" };

/** Mũi tên ở mép một đoạn: sang đoạn trên/dưới (giữ vị trí ngang khi lên/xuống dòng). */
function moveAcross(host: HTMLElement, key: string) {
  const sel = window.getSelection();
  if (!sel?.rangeCount || !sel.isCollapsed) return false;
  const all = Array.from(document.querySelectorAll<HTMLElement>(".me-paper .me-rich"));
  const idx = all.indexOf(host);
  if (idx < 0) return false;
  const parts = splitAtCaret(host);
  if (!parts) return false;
  const prev = all[idx - 1];
  const next = all[idx + 1];
  if (key === "ArrowLeft") {
    if (htmlToText(parts.head) !== "" || !prev) return false;
    placeCaret(prev, htmlToText(prev.innerHTML).length);
    return true;
  }
  if (key === "ArrowRight") {
    if (htmlToText(parts.tail) !== "" || !next) return false;
    placeCaret(next, 0);
    return true;
  }
  if (key !== "ArrowUp" && key !== "ArrowDown") return false;
  const target = key === "ArrowUp" ? prev : next;
  if (!target) return false;
  const lh = parseFloat(getComputedStyle(host).lineHeight) || 24;
  const hr = host.getBoundingClientRect();
  const rect = sel.getRangeAt(0).getClientRects()[0];
  const atEdge = !rect || (key === "ArrowUp" ? rect.top - hr.top < lh * 0.9 : hr.bottom - rect.bottom < lh * 0.9);
  if (!atEdge) return false;
  target.scrollIntoView({ block: "nearest" });
  const tr = target.getBoundingClientRect();
  const x = rect ? rect.left : tr.left + 4;
  const y = key === "ArrowUp" ? tr.bottom - lh / 2 : tr.top + lh / 2;
  const doc = document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null };
  const r = doc.caretRangeFromPoint?.(x, y);
  if (r && target.contains(r.startContainer)) {
    target.focus({ preventScroll: true });
    sel.removeAllRanges();
    sel.addRange(r);
  } else placeCaret(target, key === "ArrowUp" ? htmlToText(target.innerHTML).length : 0);
  return true;
}

/** Ô soạn có định dạng (đậm, nghiêng, màu...) như một đoạn trong Word. */
function RichText({
  id,
  html,
  align,
  list,
  indent,
  editable,
  className,
  placeholder,
  onChange,
  onKeyDown,
  onFocus,
  onBlur,
}: {
  id: string;
  html: string;
  align?: CanLe | null;
  list?: KieuDauDong | null;
  indent?: ThutLe | null;
  editable: boolean;
  className?: string;
  placeholder?: string;
  onChange: (html: string, text: string, isFormat: boolean) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
  onFocus?: () => void;
  onBlur?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Chỉ ghi lại DOM khi nội dung đổi từ bên ngoài (hoàn tác, tách, gộp...), không phải lúc đang gõ.
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && el.innerHTML !== html) el.innerHTML = html;
  }, [html, editable]);
  const style: CSSProperties & Record<string, string> = {};
  if (align) style.textAlign = align;
  if (indent) {
    style["--ind-left"] = `${indent.left}cm`;
    style["--ind-first"] = `${indent.first}cm`;
  }
  const cls = `${className ?? ""}${list ? " me-list" : ""}`;
  const mark = list ? LIST_MARKS[list] : undefined;
  if (!editable) {
    return (
      <div
        id={id}
        className={`me-plain ${cls}`}
        style={style}
        data-mark={mark}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }
  return (
    <div
      id={id}
      ref={ref}
      className={`me-rich ${cls}`}
      style={style}
      data-mark={mark}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      role="textbox"
      aria-multiline
      data-placeholder={placeholder}
      onInput={(e) => {
        const el = e.currentTarget;
        if (el.textContent === "" && el.innerHTML !== "") el.innerHTML = ""; // xoá hết chữ: hiện lại gợi ý
        const type = (e.nativeEvent as InputEvent).inputType ?? "";
        onChange(el.innerHTML, htmlToText(el.innerHTML), type.startsWith("format"));
      }}
      onPaste={(e) => {
        // Dán từ Word, web... chỉ lấy chữ để biên bản không dính kiểu chữ lạ
        e.preventDefault();
        document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
      }}
      onDrop={(e) => {
        const types = Array.from(e.dataTransfer.types);
        if (!types.includes(PERSON_MIME) && !types.includes(BLOCK_MIME)) e.preventDefault();
      }}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      onBlur={onBlur}
    />
  );
}

// ------------------------------------------------------------------ bảng: chữ lưu dạng markdown, định dạng từng ô lưu riêng
function parseTable(text: string): string[][] {
  const rows = text
    .split("\n")
    .filter((l) => l.trim().startsWith("|") && !/^\|\s*:?-{2,}/.test(l.trim()))
    .map((l) =>
      l
        .trim()
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((c) => c.trim()),
    );
  const width = Math.max(1, ...rows.map((r) => r.length));
  return rows.map((r) => [...r, ...Array(width - r.length).fill("")]);
}

function serializeTable(rows: string[][]): string {
  const clean = (c: string) => c.replace(/\|/g, "/").replace(/\n/g, " ").trim();
  const [head, ...body] = rows;
  const width = head.length;
  return [
    `| ${head.map(clean).join(" | ")} |`,
    `|${"---|".repeat(width)}`,
    ...body.map((r) => `| ${r.map(clean).join(" | ")} |`),
  ].join("\n");
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** Một ô bảng: chữ thuần (t), định dạng (h, null = chữ thường), căn lề (a). */
type GridCell = { t: string; h: string | null; a: CanLe | null; g: string | null };
const blankCell = (): GridCell => ({ t: "", h: null, a: null, g: null });
const cellText = (html: string) => htmlToText(html).replace(/\s+/g, " ").trim();
const isAutoStt = (head: string) => /^(stt|tt)$/i.test(head);

function readGrid(b: MinutesBlock): GridCell[][] {
  return parseTable(b.text).map((r, ri) =>
    r.map((t, ci) => ({
      t,
      h: b.cells_html?.[ri]?.[ci] ?? null,
      a: b.cell_align?.[ri]?.[ci] ?? null,
      g: b.cell_bg?.[ri]?.[ci] ?? null,
    })),
  );
}

/** Lưới ô → các trường của đoạn bảng (cột Stt tự đánh số lại). */
function writeGrid(grid: GridCell[][]): Pick<MinutesBlock, "text" | "cells_html" | "cell_align" | "cell_bg"> {
  const g = isAutoStt(grid[0]?.[0]?.t ?? "")
    ? grid.map((r, i) => (i === 0 ? r : [{ t: String(i), h: null, a: r[0]?.a ?? null, g: r[0]?.g ?? null }, ...r.slice(1)]))
    : grid;
  const html = g.map((r) => r.map((c) => (c.h && /<[a-z]/i.test(c.h) ? c.h : null)));
  const align = g.map((r) => r.map((c) => c.a));
  const bg = g.map((r) => r.map((c) => c.g));
  return {
    text: serializeTable(g.map((r) => r.map((c) => c.t))),
    cells_html: html.some((r) => r.some(Boolean)) ? html : null,
    cell_align: align.some((r) => r.some(Boolean)) ? align : null,
    cell_bg: bg.some((r) => r.some(Boolean)) ? bg : null,
  };
}

/** Sửa một số ô của đoạn bảng (dùng trong cập nhật theo trạng thái mới nhất, sửa nhiều ô một lúc không đè nhau). */
function patchCells(b: MinutesBlock, coords: [number, number][], fn: (c: GridCell) => GridCell): MinutesBlock {
  const g = readGrid(b);
  let changed = false;
  coords.forEach(([r, c]) => {
    if (g[r]?.[c]) {
      g[r][c] = fn(g[r][c]);
      changed = true;
    }
  });
  return changed ? { ...b, ...writeGrid(g) } : b;
}

/** Ô bảng gõ được và định dạng được như đoạn văn (không vẽ lại khi đang gõ để con trỏ đứng yên). */
function CellText({
  id,
  html,
  align,
  locked,
  label,
  onInput,
  onFocus,
  onBlur,
  onKeyDown,
}: {
  id: string;
  html: string;
  align: CanLe | null;
  locked: boolean;
  label: string;
  onInput: (html: string, isFormat: boolean) => void;
  onFocus: () => void;
  onBlur: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && el.innerHTML !== html) el.innerHTML = html;
  }, [html, locked]);
  const style = align ? { textAlign: align } : undefined;
  if (locked) return <div id={id} className="me-cell me-cell--locked" style={style} dangerouslySetInnerHTML={{ __html: html }} />;
  return (
    <div
      id={id}
      ref={ref}
      className="me-cell"
      style={style}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      role="textbox"
      aria-label={label}
      onInput={(e) => {
        const el = e.currentTarget;
        if (el.textContent === "" && el.innerHTML !== "") el.innerHTML = "";
        const type = (e.nativeEvent as InputEvent).inputType ?? "";
        onInput(el.innerHTML, type.startsWith("format"));
      }}
      onPaste={(e) => {
        e.preventDefault();
        document.execCommand("insertText", false, e.clipboardData.getData("text/plain").replace(/\s+/g, " "));
      }}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      onBlur={onBlur}
    />
  );
}

type CellRect = { r0: number; c0: number; r1: number; c1: number };

function TableBlock({
  block,
  editable,
  people,
  onChange,
  onCell,
  onCellFocus,
  notify,
}: {
  block: MinutesBlock;
  editable: boolean;
  people: MinutesPerson[];
  onChange: (patch: Partial<MinutesBlock>) => void;
  /** Gõ hoặc định dạng trong một ô. */
  onCell: (r: number, c: number, html: string, isFormat: boolean) => void;
  onCellFocus: (on: boolean) => void;
  notify: (kind: "success" | "info", msg: string) => void;
}) {
  const grid = readGrid(block);
  const rows = grid.map((r) => r.map((c) => c.t));
  const autoStt = isAutoStt(rows[0]?.[0] ?? "");
  const setGrid = (next: GridCell[][]) => onChange(writeGrid(next));
  const [over, setOver] = useState(false);
  // Bôi đen nhiều ô: nhấn chuột ở một ô rồi kéo sang ô khác (như Word)
  const [csel, setCsel] = useState<CellRect | null>(null);
  const anchor = useRef<{ r: number; c: number } | null>(null);
  const dragging = useRef(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const colW = tableColWidths(rows);
  const dims = `${grid.length}x${grid[0]?.length ?? 0}`;
  useEffect(() => setCsel(null), [dims]);
  const inSel = (r: number, c: number) =>
    !!csel &&
    r >= Math.min(csel.r0, csel.r1) &&
    r <= Math.max(csel.r0, csel.r1) &&
    c >= Math.min(csel.c0, csel.c1) &&
    c <= Math.max(csel.c0, csel.c1);

  useEffect(() => {
    const up = () => {
      dragging.current = false;
    };
    // Nhấn chuột ra ngoài bảng (trừ thanh công cụ, bảng màu...) thì bỏ chọn ô
    const down = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t || wrapRef.current?.contains(t) || t.closest(".me-tb, .ant-popover, .ant-dropdown")) return;
      setCsel(null);
    };
    window.addEventListener("mouseup", up);
    document.addEventListener("mousedown", down, true);
    return () => {
      window.removeEventListener("mouseup", up);
      document.removeEventListener("mousedown", down, true);
    };
  }, []);

  const head = rows[0].map(fold);
  const nameCol = head.findIndex((h) => /ho.*ten/.test(h));
  const unitCol = head.findIndex((h) => /don vi|chuc vu/.test(h));
  const noteCol = head.findIndex((h) => /ghi chu/.test(h));
  const acceptsPeople = editable && nameCol >= 0;
  const blankRow = (): GridCell[] => rows[0].map(blankCell);

  const addPerson = (userId: number) => {
    const p = people.find((x) => x.user_id === userId);
    if (!p) return;
    if (rows.slice(1).some((r) => fold(r[nameCol] ?? "") === fold(p.ho_va_ten))) {
      notify("info", `${p.ho_va_ten} đã có trong bảng.`);
      return;
    }
    const row = blankRow();
    row[nameCol] = { ...blankCell(), t: p.ho_va_ten };
    if (unitCol >= 0) row[unitCol] = { ...blankCell(), t: p.don_vi };
    if (noteCol >= 0 && p.hinh_thuc_tham_du === "TRUC_TUYEN") row[noteCol] = { ...blankCell(), t: "Dự trực tuyến" };
    // Thay dòng trống cuối bảng nếu có, không thì thêm dòng mới
    const blank = rows.findIndex((r, i) => i > 0 && r.every((c, ci) => (autoStt && ci === 0) || !c.trim()));
    setGrid(blank > 0 ? grid.map((r, i) => (i === blank ? row : r)) : [...grid, row]);
    notify("success", `Đã thêm ${p.ho_va_ten} vào bảng.`);
  };

  const cellId = (r: number, c: number) => `cell-${block.id}-${r}-${c}`;
  const focusCell = (r: number, c: number) => {
    const el = document.getElementById(cellId(r, c));
    if (el?.isContentEditable) placeCaret(el, htmlToText(el.innerHTML).length);
  };

  return (
    <div
      ref={wrapRef}
      className={`me-table-wrap${over ? " me-table-wrap--over" : ""}${csel ? " has-csel" : ""}`}
      onDragOver={(e) => {
        if (acceptsPeople && Array.from(e.dataTransfer.types).includes(PERSON_MIME)) {
          e.preventDefault();
          e.stopPropagation();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        const id = e.dataTransfer.getData(PERSON_MIME);
        if (!acceptsPeople || !id) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        addPerson(Number(id));
      }}
    >
      {/* Khoá cứng độ rộng bảng: trình duyệt không tự nới cột, chữ xuống dòng như bản Word */}
      <table className="me-table" style={{ width: `${colW.reduce((x, y) => x + y, 0)}cm` }}>
        <colgroup>
          {colW.map((w, i) => (
            <col key={i} style={{ width: `${w}cm` }} />
          ))}
        </colgroup>
        <tbody>
          {grid.map((row, ri) => (
            <tr key={ri}>
              {row.map((cell, ci) => {
                const Cell = ri === 0 ? "th" : "td";
                const locked = !editable || (autoStt && ci === 0 && ri > 0);
                const cls = [autoStt && ci === 0 ? "me-table__stt" : "", inSel(ri, ci) ? "is-csel" : ""].join(" ").trim();
                return (
                  <Cell
                    key={ci}
                    className={cls || undefined}
                    style={cell.g ? { background: cell.g } : undefined}
                    data-cell={`${ri}-${ci}`}
                    onMouseDown={(e) => {
                      if (!editable || e.button !== 0) return;
                      if (e.shiftKey && anchor.current) {
                        e.preventDefault();
                        setCsel({ r0: anchor.current.r, c0: anchor.current.c, r1: ri, c1: ci });
                        return;
                      }
                      anchor.current = { r: ri, c: ci };
                      dragging.current = true;
                      setCsel(null);
                    }}
                    onMouseEnter={(e) => {
                      const a = anchor.current;
                      if (!dragging.current || !a || !(e.buttons & 1) || (a.r === ri && a.c === ci && !csel)) return;
                      // Kéo sang ô khác: chuyển sang chọn ô, bỏ bôi đen chữ
                      window.getSelection()?.removeAllRanges();
                      (document.activeElement as HTMLElement | null)?.blur();
                      setCsel({ r0: a.r, c0: a.c, r1: ri, c1: ci });
                    }}
                  >
                    <CellText
                      id={cellId(ri, ci)}
                      html={cell.h ?? textToHtml(cell.t)}
                      align={cell.a}
                      locked={locked}
                      label={`${rows[0][ci] || "Ô"} dòng ${ri}`}
                      onInput={(html, isFormat) => onCell(ri, ci, html, isFormat)}
                      onFocus={() => onCellFocus(true)}
                      onBlur={() => onCellFocus(false)}
                      onKeyDown={(e) => {
                        // Enter xuống ô dưới, Tab sang ô kế (Shift+Tab ô trước), như bảng trong Word
                        if (e.key === "Enter" || e.key === "Tab") {
                          e.preventDefault();
                          if (e.key === "Enter") {
                            if (ri + 1 < grid.length) focusCell(ri + 1, ci);
                            else (e.currentTarget as HTMLElement).blur();
                            return;
                          }
                          const order = grid.flatMap((r, x) => r.map((_, y) => [x, y] as [number, number]));
                          const at = order.findIndex(([x, y]) => x === ri && y === ci);
                          const step = e.shiftKey ? -1 : 1;
                          for (let k = at + step; k >= 0 && k < order.length; k += step) {
                            const [x, y] = order[k];
                            if (document.getElementById(cellId(x, y))?.isContentEditable) {
                              focusCell(x, y);
                              break;
                            }
                          }
                        }
                      }}
                    />
                    {editable && ri > 0 && ci === row.length - 1 && (
                      <span className="me-table__del">
                        <Tooltip title="Xoá dòng">
                          <Button
                            size="small"
                            type="text"
                            icon={<CloseOutlined />}
                            onClick={() => setGrid(grid.filter((_, x) => x !== ri))}
                          />
                        </Tooltip>
                      </span>
                    )}
                  </Cell>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {editable && (
        <div className="me-table__foot">
          <Button size="small" type="text" icon={<PlusOutlined />} onClick={() => setGrid([...grid, blankRow()])}>
            Thêm dòng
          </Button>
          {acceptsPeople && <span>hoặc kéo người dự họp thả vào bảng</span>}
          {editable && <span>· kéo chuột qua nhiều ô để chọn và định dạng cùng lúc</span>}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ sao chép, dán giữ định dạng
/** Dữ liệu chép trong trang: một đoạn chữ có định dạng, các đoạn nguyên vẹn (kể cả bảng), hoặc một khối ô bảng. */
type ClipData =
  | { kind: "inline"; html: string }
  | { kind: "blocks"; blocks: MinutesBlock[] }
  | { kind: "cells"; grid: GridCell[][] };
const CLIP_MIME = "application/x-smr-bien-ban";
/** Lần chép gần nhất: phòng khi trình duyệt không giữ kiểu dữ liệu riêng trong bộ nhớ tạm. */
let lastClip: { plain: string; data: ClipData } | null = null;

const gridToPlain = (g: GridCell[][]) => g.map((r) => r.map((c) => c.t).join("\t")).join("\n");
function gridToHtml(g: GridCell[][]) {
  const td = (c: GridCell) =>
    `<td style="border:1px solid #000;padding:2px 4px;${c.a ? `text-align:${c.a};` : ""}${c.g ? `background:${c.g};` : ""}">${c.h ?? escapeHtml(c.t)}</td>`;
  return `<table style="border-collapse:collapse">${g.map((r) => `<tr>${r.map(td).join("")}</tr>`).join("")}</table>`;
}
function blocksToHtml(list: MinutesBlock[]) {
  const body = list
    .map((b) => {
      if (b.loai === "bang") return gridToHtml(readGrid(b));
      const st = [b.align ? `text-align:${b.align}` : "", b.loai === "tieu_de" ? "font-weight:bold" : ""].filter(Boolean).join(";");
      return `<p style="${st}">${b.list ? `${LIST_MARKS[b.list]} ` : ""}${blockHtml(b)}</p>`;
    })
    .join("");
  return `<div style="font-family:'Times New Roman',serif">${body}</div>`;
}
const freshCopy = (b: MinutesBlock): MinutesBlock => ({ ...b, id: "", assignees: [], cong_viec: "", thoi_han: null });
const cellIdParts = (id: string) => {
  const m = id.match(/^cell-(.+)-(\d+)-(\d+)$/);
  return m ? { id: m[1], r: Number(m[2]), c: Number(m[3]) } : null;
};

/** Chọn số hàng × cột khi chèn bảng: rê chuột tới đâu lưới kẻ thêm hàng, cột tới đó (luôn chừa một hàng,
 * một cột trống phía ngoài để rê tiếp), tới khi bấm chọn. */
const TPICK_MIN = 5;
const TPICK_MAX: [number, number] = [20, 10];
function TablePicker({ onPick }: { onPick: (rows: number, cols: number) => void }) {
  const [hover, setHover] = useState<[number, number]>([0, 0]);
  const rows = clamp(hover[0] + 1, TPICK_MIN, TPICK_MAX[0]);
  const cols = clamp(hover[1] + 1, TPICK_MIN, TPICK_MAX[1]);
  return (
    <div className="me-tpick" onMouseDown={(e) => e.preventDefault()}>
      <div
        className="me-tpick__grid"
        style={{ gridTemplateColumns: `repeat(${cols}, 18px)` }}
        onMouseLeave={() => setHover([0, 0])}
      >
        {Array.from({ length: rows * cols }, (_, i) => {
          const r = Math.floor(i / cols) + 1;
          const c = (i % cols) + 1;
          return (
            <button
              key={`${r}-${c}`}
              type="button"
              className={`me-tpick__cell${r <= hover[0] && c <= hover[1] ? " is-on" : ""}`}
              onMouseEnter={() => setHover([r, c])}
              onClick={() => onPick(r, c)}
              aria-label={`${r} hàng, ${c} cột`}
            />
          );
        })}
      </div>
      <div className="me-tpick__label">{hover[0] ? `${hover[0]} hàng × ${hover[1]} cột` : "Rê chuột để chọn số hàng, số cột"}</div>
    </div>
  );
}

// ------------------------------------------------------------------ ô chữ phần đầu, phần cuối (cũng định dạng được)
type MetaKey = keyof MinutesMetaText;
interface PaperProps {
  meta: MinutesMeta;
  editable: boolean;
  set: (k: MetaKey, text: string, html: string, isFormat: boolean) => void;
  onFocusField: (id: string | null) => void;
}

function MetaText({ k, p, className }: { k: MetaKey; p: PaperProps; className?: string }) {
  return (
    <RichText
      id={`meta-${k}`}
      html={p.meta.html?.[k] ?? textToHtml(p.meta[k])}
      align={p.meta.align?.[k]}
      editable={p.editable}
      className={`me-meta ${className ?? ""}`}
      placeholder="…"
      onChange={(html, text, isFormat) => p.set(k, text, html, isFormat)}
      onFocus={() => p.onFocusField(`meta:${k}`)}
      onBlur={() => p.onFocusField(null)}
      onKeyDown={(e) => {
        // Trong ô phần đầu/cuối, Enter chỉ xuống dòng (không tách đoạn)
        if (e.key === "Enter" && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          document.execCommand("insertLineBreak");
        }
      }}
    />
  );
}

// ------------------------------------------------------------------ người trong danh sách kéo
function roleLabel(p: MinutesPerson) {
  if (p.roles.includes("CHU_TRI")) return "Chủ trì";
  if (p.roles.includes("THU_KY")) return "Thư ký";
  return null;
}

function PersonChip({ person, draggable }: { person: MinutesPerson; draggable: boolean }) {
  const absent = person.attendance_status !== "CO_MAT";
  const role = roleLabel(person);
  return (
    <div
      className={`me-person${draggable ? " me-person--drag" : ""}${absent ? " me-person--absent" : ""}`}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData(PERSON_MIME, String(person.user_id));
        e.dataTransfer.effectAllowed = "copy";
      }}
      title={draggable ? "Kéo vào đoạn để giao việc, hoặc vào bảng để thêm người dự" : undefined}
    >
      <UserOutlined className="me-person__icon" />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="me-person__name">{person.ho_va_ten}</div>
        {(role || absent || person.don_vi) && (
          <div className="me-person__sub">
            {[role, absent ? "Vắng" : null, person.don_vi || null].filter(Boolean).join(" · ")}
          </div>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ một đoạn biên bản
interface BlockProps {
  block: MinutesBlock;
  index: number;
  total: number;
  editable: boolean;
  people: MinutesPerson[];
  onChange: (patch: Partial<MinutesBlock>, historyKey?: string) => void;
  onMove: (to: number) => void;
  onInsertAfter: () => void;
  onRemove: () => void;
  onDropBlock: (fromId: string) => void;
  /** Gõ hoặc định dạng trong một ô bảng. */
  onCell: (r: number, c: number, html: string, isFormat: boolean) => void;
  onCellFocus: (on: boolean) => void;
  notify: (kind: "success" | "info", msg: string) => void;
  /** Enter giữa đoạn: tách phần sau con trỏ thành đoạn mới (như Word). */
  onSplit: (headHtml: string, tailHtml: string) => void;
  /** Backspace ở đầu đoạn: gộp vào đoạn phía trên. */
  onMergePrev: () => boolean;
  /** Delete ở cuối đoạn: nối đoạn phía dưới lên. */
  onMergeNext: () => boolean;
  onFocusBlock: (id: string | null) => void;
  /** Đoạn nằm trong các đoạn chọn rời bằng Ctrl (tô xanh). */
  picked: boolean;
  /** Giao việc cho một người: đoạn đang nằm trong vùng chọn nhiều đoạn thì giao cho cả vùng. */
  onAssign: (userId: number) => void;
  /** Sắp mở ô giao việc: giữ lại các đoạn đang bôi đen (ô chọn người sẽ lấy mất vùng bôi đen). */
  onAssignArm: () => void;
  /** Số ghi chú chưa xử lý gắn vào đoạn; đoạn có ghi chú đang chọn thì sáng hơn. */
  cmtCount: number;
  cmtActive: boolean;
  /** Chủ trì / Thư ký ghi chú vào đoạn (kèm chữ đang bôi đen trong đoạn nếu có). */
  onComment?: (quote: string | null) => void;
  /** Bấm vào đoạn: chọn ghi chú của đoạn (nếu có). */
  onPickCmt: () => void;
}

/** Thêm người nhận việc (R) vào đoạn. Đoạn chưa ai giữ vai trò A thì người đó giữ luôn A (vừa làm vừa chịu
 * trách nhiệm chính), như cách giao việc thường gặp; Thư ký bấm vào thẻ để bỏ A nếu cần. */
function withPerson(b: MinutesBlock, p: MinutesPerson): MinutesBlock {
  if (b.assignees.some((a) => a.user_id === p.user_id && a.vai_tro === "R")) return b;
  const add: MinutesAssignee[] = [{ user_id: p.user_id, ho_va_ten: p.ho_va_ten, vai_tro: "R" }];
  if (!b.assignees.some((a) => a.vai_tro === "A")) add.push({ user_id: p.user_id, ho_va_ten: p.ho_va_ten, vai_tro: "A" });
  // Lần đầu giao việc: tên việc ngắn và thời hạn rút từ chính đoạn văn (Thư ký sửa lại được)
  return withTaskFields({ ...b, assignees: [...b.assignees, ...add] });
}

/** Gộp vai trò theo người: một thẻ cho mỗi người, kèm các vai trò R/A/C/I của người đó. */
function groupAssignees(list: MinutesAssignee[]) {
  const out: { user_id: number; ho_va_ten: string; roles: VaiTroRaci[]; goi_y: boolean }[] = [];
  list.forEach((a) => {
    let g = out.find((x) => x.user_id === a.user_id);
    if (!g) {
      g = { user_id: a.user_id, ho_va_ten: a.ho_va_ten, roles: [], goi_y: false };
      out.push(g);
    }
    if (!g.roles.includes(a.vai_tro)) g.roles.push(a.vai_tro);
    g.goi_y = g.goi_y || Boolean(a.goi_y);
  });
  out.forEach((g) => g.roles.sort((x, y) => "RACI".indexOf(x) - "RACI".indexOf(y)));
  return out;
}


function BlockItem({
  block,
  index,
  total,
  editable,
  people,
  onChange,
  onMove,
  onInsertAfter,
  onRemove,
  onDropBlock,
  onCell,
  onCellFocus,
  notify,
  onSplit,
  onMergePrev,
  onMergeNext,
  onFocusBlock,
  picked,
  onAssign,
  onAssignArm,
  cmtCount,
  cmtActive,
  onComment,
  onPickCmt,
}: BlockProps) {
  const [over, setOver] = useState<"person" | "block" | null>(null);
  const isContent = block.loai === "noi_dung";
  const isTask = isContent && block.assignees.length > 0;
  const addPerson = onAssign;
  /** Bật / tắt một vai trò của một người trong đoạn (mỗi người còn ít nhất một vai trò). */
  const toggleRole = (userId: number, role: VaiTroRaci) => {
    const mine = block.assignees.filter((a) => a.user_id === userId);
    const has = mine.some((a) => a.vai_tro === role);
    if (has && mine.length === 1) return;
    const name = mine[0]?.ho_va_ten ?? "";
    const rest = block.assignees
      // Mỗi việc chỉ một người chịu trách nhiệm (A): giao A cho người này thì người cũ thôi giữ A
      .filter((a) => !(a.user_id === userId && a.vai_tro === role) && !(!has && role === "A" && a.vai_tro === "A"))
      .map((a) => (a.user_id === userId ? { ...a, goi_y: false } : a));
    // Người đổi sang A mà người cũ chỉ còn mỗi vai A thì người cũ chuyển thành R (vẫn nằm trong việc)
    const lostA = !has && role === "A" ? block.assignees.filter((a) => a.vai_tro === "A" && a.user_id !== userId) : [];
    const keep = lostA
      .filter((a) => !rest.some((x) => x.user_id === a.user_id))
      .map((a) => ({ ...a, vai_tro: "R" as VaiTroRaci, goi_y: false }));
    onChange({ assignees: has ? rest : [...rest, ...keep, { user_id: userId, ho_va_ten: name, vai_tro: role }] });
  };

  const onDragOver = (e: DragEvent) => {
    if (!editable) return;
    const types = Array.from(e.dataTransfer.types);
    if (types.includes(PERSON_MIME) && isContent) {
      e.preventDefault();
      setOver("person");
    } else if (types.includes(BLOCK_MIME)) {
      e.preventDefault();
      setOver("block");
    }
  };
  const onDrop = (e: DragEvent) => {
    setOver(null);
    const person = e.dataTransfer.getData(PERSON_MIME);
    if (person && isContent) {
      e.preventDefault();
      addPerson(Number(person));
      return;
    }
    const from = e.dataTransfer.getData(BLOCK_MIME);
    if (from && from !== block.id) {
      e.preventDefault();
      onDropBlock(from);
    }
  };

  const menu = {
    items: [
      { key: "add", label: "Thêm đoạn bên dưới", icon: <PlusOutlined /> },
      { key: "up", label: "Đưa lên", icon: <ArrowUpOutlined />, disabled: index === 0 },
      { key: "down", label: "Đưa xuống", icon: <ArrowDownOutlined />, disabled: index === total - 1 },
      { type: "divider" as const },
      block.loai === "bang"
        ? { key: "loai:noi_dung", label: "Chuyển bảng thành đoạn văn" }
        : { key: "loai:bang", label: "Chuyển thành bảng" },
      { key: "kl", label: block.trong_ket_luan ? "Bỏ khỏi mục Kết luận" : "Đánh dấu thuộc mục Kết luận" },
      { type: "divider" as const },
      { key: "del", label: "Xoá đoạn", icon: <DeleteOutlined />, danger: true },
    ],
    onClick: ({ key }: { key: string }) => {
      if (key === "add") onInsertAfter();
      else if (key === "up") onMove(index - 1);
      else if (key === "down") onMove(index + 1);
      else if (key === "kl") onChange({ trong_ket_luan: !block.trong_ket_luan });
      else if (key === "del") onRemove();
      else if (key === "loai:bang") {
        const text = block.text.trim().startsWith("|") ? block.text : `| Cột 1 | Cột 2 |\n|---|---|\n| ${block.text} |  |`;
        onChange({ loai: "bang", text, html: null, assignees: [], cong_viec: "", thoi_han: null });
      } else if (key === "loai:noi_dung") onChange({ loai: "noi_dung", html: null });
    },
  };

  // Chưa giao việc: chỉ có nút nhỏ ở lề phải (hiện khi rê chuột), không chèn thêm dòng làm chữ nhảy
  const showAssign = isContent && block.assignees.length > 0;
  const [pickOpen, setPickOpen] = useState(false);
  const pickRef = useRef<RefSelectProps>(null);
  // Đợi khung chọn người nằm đúng chỗ rồi mới đưa con trỏ vào, tránh trang bị cuộn lên đầu
  useEffect(() => {
    if (!pickOpen) return;
    const t = window.setTimeout(() => pickRef.current?.focus(), 60);
    return () => window.clearTimeout(t);
  }, [pickOpen]);

  return (
    <div
      className={[
        "me-block",
        `me-block--${block.loai}`,
        isTask ? "me-block--task" : "",
        picked ? "is-picked" : "",
        over === "person" ? "me-block--over" : "",
        over === "block" ? "me-block--over-line" : "",
        cmtCount ? "has-cmt" : "",
        cmtActive ? "is-cmt-active" : "",
      ].join(" ")}
      data-bid={block.id}
      onClick={cmtCount ? onPickCmt : undefined}
      onDragOver={onDragOver}
      onDragLeave={() => setOver(null)}
      onDrop={onDrop}
    >
      {editable && (
        <div className="me-block__tools">
          <span
            className="me-handle"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(BLOCK_MIME, block.id);
              e.dataTransfer.effectAllowed = "move";
            }}
            title="Kéo để đổi vị trí đoạn"
          >
            <HolderOutlined />
          </span>
          <Dropdown menu={menu} trigger={["click"]}>
            <Button size="small" type="text" icon={<MoreOutlined />} aria-label="Tuỳ chọn đoạn" />
          </Dropdown>
        </div>
      )}

      {/* Mục I, II là thời gian, thành phần: không phải chỗ giao việc */}
      {editable && isContent && block.assignees.length === 0 && !/^(I|II)\./.test(block.section ?? "") && (
        <Popover
          open={pickOpen}
          onOpenChange={setPickOpen}
          trigger="click"
          placement="leftTop"
          title="Giao việc cho"
          destroyOnHidden
          content={
            <Select
              ref={pickRef}
              defaultOpen
              showSearch
              placeholder="Chọn người…"
              style={{ width: 220 }}
              optionFilterProp="label"
              options={people.map((p) => ({ value: p.user_id, label: p.ho_va_ten }))}
              onChange={(v) => {
                if (v) addPerson(v);
                setPickOpen(false);
              }}
            />
          }
        >
          <Tooltip
            title="Giao việc (hoặc kéo tên người vào đoạn)"
            placement="right"
            mouseEnterDelay={0.3}
            open={pickOpen ? false : undefined}
          >
            <button
              type="button"
              className={`me-block__assign${pickOpen ? " is-open" : ""}`}
              aria-label="Giao việc"
              onMouseDown={onAssignArm}
            >
              <UserAddOutlined />
            </button>
          </Tooltip>
        </Popover>
      )}

      {onComment && (
        <Tooltip title="Ghi chú vào đoạn này (bôi đen chữ trước để trích dẫn)" placement="right" mouseEnterDelay={0.3}>
          <button
            type="button"
            className={`me-block__cmt${editable && isContent && block.assignees.length === 0 && !/^(I|II)\./.test(block.section ?? "") ? " me-block__cmt--low" : ""}`}
            aria-label="Ghi chú"
            onMouseDown={(e) => {
              // Lấy chữ đang bôi đen trong đoạn trước khi nút lấy mất vùng chọn
              e.preventDefault();
              const sel = window.getSelection();
              const host = e.currentTarget.closest(".me-block");
              const inBlock = sel && sel.rangeCount && host?.contains(sel.anchorNode) ? sel.toString().trim() : "";
              onComment(inBlock ? inBlock.slice(0, 500) : null);
            }}
          >
            <CommentOutlined />
          </button>
        </Tooltip>
      )}

      {block.loai === "bang" ? (
        <TableBlock
          block={block}
          editable={editable}
          people={people}
          onChange={(patch) => onChange(patch)}
          onCell={onCell}
          onCellFocus={onCellFocus}
          notify={notify}
        />
      ) : (
        <RichText
          id={`blk-${block.id}`}
          html={blockHtml(block)}
          align={block.align}
          list={block.list}
          indent={block.indent ?? DEFAULT_INDENT[block.loai]}
          editable={editable}
          className={`me-text--${block.loai}`}
          placeholder="Nhập nội dung"
          onChange={(html, text, isFormat) => onChange({ html, text }, isFormat ? "" : `text:${block.id}`)}
          onFocus={() => onFocusBlock(block.id)}
          onBlur={() => onFocusBlock(null)}
          onKeyDown={(e) => {
            const el = e.currentTarget;
            if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
              e.preventDefault();
              // Như Word: Enter ở dòng gạch đầu dòng còn trống thì thôi gạch đầu dòng
              if (block.list && !el.textContent?.trim()) {
                onChange({ list: null });
                return;
              }
              const parts = splitAtCaret(el);
              if (parts) onSplit(parts.head, parts.tail);
            } else if (e.key === "Backspace") {
              const parts = splitAtCaret(el);
              if (!parts?.collapsed || htmlToText(parts.head) !== "") return;
              // Backspace ở đầu dòng gạch đầu dòng: bỏ gạch trước, bấm lần nữa mới gộp đoạn
              if (block.list) {
                e.preventDefault();
                onChange({ list: null });
              } else if (onMergePrev()) e.preventDefault();
            } else if (e.key === "Delete") {
              const parts = splitAtCaret(el);
              if (parts?.collapsed && htmlToText(parts.tail) === "" && onMergeNext()) e.preventDefault();
            } else if (e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey) {
              // Tab không làm mất con trỏ: dòng gạch đầu dòng thì thụt vào / lùi ra, đoạn thường thì chèn khoảng tab
              e.preventDefault();
              if (block.list) {
                const cur = block.indent ?? DEFAULT_INDENT[block.loai];
                const left = clamp(cur.left + (e.shiftKey ? -0.75 : 0.75), 0, 15);
                onChange({ indent: { left, first: 0 } });
              } else if (!e.shiftKey) document.execCommand("insertText", false, "\t");
            }
          }}
        />
      )}

      {showAssign && (
        <div className="me-assign">
          <Space size={[6, 6]} wrap>
            {groupAssignees(block.assignees).map((g) => (
              <span key={g.user_id} className={`me-chip${g.goi_y ? " me-chip--hint" : ""}`}>
                {editable ? (
                  <Dropdown
                    trigger={["click"]}
                    menu={{
                      selectable: true,
                      multiple: true,
                      selectedKeys: g.roles,
                      items: RACI.map((r) => ({ key: r.value, label: `${r.value} · ${r.label}` })),
                      onClick: ({ key }) => toggleRole(g.user_id, key as VaiTroRaci),
                    }}
                  >
                    <Tooltip title={`${g.roles.map((r) => RACI_BY[r].label).join(", ")}. Bấm để thêm hoặc bỏ vai trò`}>
                      <span className="me-chip__roles">
                        {g.roles.map((r) => (
                          <Tag key={r} color={RACI_BY[r].color} className="me-chip__role">
                            {r}
                          </Tag>
                        ))}
                      </span>
                    </Tooltip>
                  </Dropdown>
                ) : (
                  <Tooltip title={g.roles.map((r) => RACI_BY[r].label).join(", ")}>
                    <span className="me-chip__roles">
                      {g.roles.map((r) => (
                        <Tag key={r} color={RACI_BY[r].color} className="me-chip__role">
                          {r}
                        </Tag>
                      ))}
                    </span>
                  </Tooltip>
                )}
                {g.ho_va_ten}
                {editable && (
                  <CloseOutlined
                    className="me-chip__x"
                    onClick={() => onChange({ assignees: block.assignees.filter((x) => x.user_id !== g.user_id) })}
                  />
                )}
                {g.goi_y && (
                  <Tooltip title="Hệ thống gợi ý theo tên trong đoạn, hãy kiểm tra lại">
                    <Text type="secondary" style={{ fontSize: 11, marginLeft: 4 }}>
                      gợi ý
                    </Text>
                  </Tooltip>
                )}
              </span>
            ))}
            {editable && (
              <Select
                size="small"
                variant="borderless"
                showSearch
                placeholder="+ Giao việc cho…"
                onMouseDown={onAssignArm}
                value={null}
                style={{ width: 160 }}
                optionFilterProp="label"
                options={people.map((p) => ({ value: p.user_id, label: p.ho_va_ten }))}
                onChange={(v) => v && addPerson(v)}
              />
            )}
          </Space>

          {taskProblem(block) && (
            <div className="me-task__warn">
              <WarningOutlined /> Việc này {taskProblem(block)}. Mỗi việc cần đúng 1 người A và ít nhất 1 người R.
            </div>
          )}
          {block.assignees.length > 0 && (
            <div className="me-task">
              <Input
                size="small"
                disabled={!editable}
                value={block.cong_viec}
                placeholder={`Tên công việc ngắn (để trống sẽ lấy: "${suggestTaskName(block.text)}")`}
                onChange={(e) => onChange({ cong_viec: e.target.value })}
                maxLength={300}
              />
              <DatePicker
                size="small"
                disabled={!editable}
                format="DD/MM/YYYY"
                placeholder="Thời hạn"
                value={block.thoi_han ? dayjs(block.thoi_han) : null}
                onChange={(d) => onChange({ thoi_han: d ? d.format("YYYY-MM-DD") : null })}
                style={{ width: 140, flex: "none" }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ phần đầu, phần cuối theo mẫu
function PaperHeader(p: PaperProps) {
  return (
    <div className="me-paper__head" id="me-nav-head">
      <div className="me-paper__cols">
        <div className="me-paper__col">
          <MetaText k="co_quan" p={p} className="me-c me-upper" />
          <MetaText k="don_vi" p={p} className="me-c me-upper me-b" />
          <div className="me-rule" />
          <MetaText k="so_hieu" p={p} className="me-c" />
        </div>
        <div className="me-paper__col">
          <div className="me-plain me-c me-b">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
          <div className="me-plain me-c me-b me-u">Độc lập – Tự do – Hạnh phúc</div>
        </div>
      </div>
      <MetaText k="dia_danh_ngay" p={p} className="me-r me-i" />
      <MetaText k="tieu_de" p={p} className="me-c me-b me-title" />
      <MetaText k="phu_de" p={p} className="me-c me-b" />
    </div>
  );
}

function PaperFooter(p: PaperProps) {
  return (
    <div className="me-paper__foot" id="me-nav-foot">
      <MetaText k="ket_thuc" p={p} className="me-indent" />
      <div className="me-paper__cols me-sign">
        {(
          [
            ["chuc_danh_trai", "ky_trai"],
            ["chuc_danh_phai", "ky_phai"],
          ] as const
        ).map(([title, name]) => (
          <div key={title} className="me-paper__col">
            <MetaText k={title} p={p} className="me-c me-b me-upper" />
            <div className="me-plain me-c me-i">(Ký và ghi rõ họ tên)</div>
            <div className="me-sign__space" />
            <MetaText k={name} p={p} className="me-c me-b" />
          </div>
        ))}
      </div>
      <div className="me-nhan">
        <div className="me-plain me-b me-i">Nơi nhận:</div>
        <MetaText k="noi_nhan" p={p} className="me-small" />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ thanh công cụ (rút gọn từ Word)
/** Nút trên thanh công cụ: không lấy mất con trỏ khỏi đoạn đang gõ. */
function TbBtn({
  title,
  keys,
  active,
  disabled,
  onClick,
  children,
  className,
}: {
  title: string;
  keys?: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Tooltip
      mouseEnterDelay={0.35}
      title={
        <span>
          {title}
          {keys && <span className="me-tip-keys">{keys}</span>}
        </span>
      }
    >
      <button
        type="button"
        className={`me-tb__btn${active ? " is-active" : ""}${className ? ` ${className}` : ""}`}
        disabled={disabled}
        aria-label={title}
        aria-pressed={active}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
      >
        {children}
      </button>
    </Tooltip>
  );
}

function Swatches({
  items,
  onPick,
  extra,
}: {
  items: { v: string; label: string }[];
  onPick: (v: string) => void;
  extra?: ReactNode;
}) {
  return (
    <div className="me-swatches" onMouseDown={(e) => e.preventDefault()}>
      <div className="me-swatches__grid">
        {items.map((c) => (
          <Tooltip key={c.v} title={c.label} mouseEnterDelay={0.3}>
            <button
              type="button"
              className="me-swatch"
              style={{ background: c.v }}
              aria-label={c.label}
              onClick={() => onPick(c.v)}
            />
          </Tooltip>
        ))}
      </div>
      {extra}
    </div>
  );
}

// ------------------------------------------------------------------ thước (như Word): kéo để thụt lề đoạn đang gõ
function Ruler({
  value,
  hideFirst,
  onStart,
  onChange,
}: {
  value: ThutLe | null;
  /** Dòng gạch đầu dòng không thụt dòng đầu (như Word) */
  hideFirst?: boolean;
  /** Bắt đầu một lần kéo: mỗi lần kéo là một bước Ctrl+Z */
  onStart: () => void;
  onChange: (v: ThutLe) => void;
}) {
  const inner = useRef<HTMLDivElement>(null);
  // Như Word: tam giác trên = dòng đầu; tam giác dưới = lề trái các dòng sau (dòng đầu đứng yên);
  // ô vuông dưới cùng = dời cả đoạn (dòng đầu đi theo)
  const drag = useRef<"first" | "hang" | "left" | null>(null);
  const [tip, setTip] = useState<string | null>(null);
  /** Đường kẻ dọc xuống trang khi đang kéo, để canh với chữ bên dưới */
  const [guide, setGuide] = useState<{ x: number; top: number } | null>(null);
  const cmAt = (clientX: number) =>
    Math.round(((clientX - (inner.current?.getBoundingClientRect().left ?? 0)) / CM) * 4) / 4;
  const showGuide = (cm: number) => {
    const r = inner.current?.getBoundingClientRect();
    if (r) setGuide({ x: r.left + cm * CM, top: r.bottom });
  };
  const move = (e: ReactPointerEvent) => {
    if (!drag.current || !value) return;
    const cm = clamp(cmAt(e.clientX), 0, 15);
    const firstAbs = value.left + value.first;
    if (drag.current === "first") {
      onChange({ left: value.left, first: +(cm - value.left).toFixed(2) });
      setTip(`Dòng đầu: ${cm} cm`);
    } else if (drag.current === "hang" && !hideFirst) {
      onChange({ left: cm, first: +(firstAbs - cm).toFixed(2) });
      setTip(`Lề trái các dòng sau: ${cm} cm`);
    } else {
      onChange({ left: cm, first: hideFirst ? 0 : clamp(value.first, -cm, 15 - cm) });
      setTip(`Lề trái: ${cm} cm`);
    }
    showGuide(cm);
  };
  const handle = (kind: "first" | "hang" | "left") => ({
    onPointerDown: (e: ReactPointerEvent<HTMLSpanElement>) => {
      e.preventDefault(); // giữ con trỏ trong đoạn đang gõ
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = kind;
      onStart();
      if (value) showGuide(kind === "first" ? value.left + value.first : value.left);
    },
    onPointerMove: move,
    onPointerUp: () => {
      drag.current = null;
      setTip(null);
      setGuide(null);
    },
    onPointerCancel: () => {
      drag.current = null;
      setTip(null);
      setGuide(null);
    },
  });
  const ticks = [];
  for (let i = 1; i <= 72; i += 1) {
    const kind = i % 4 === 0 ? "cm" : i % 2 === 0 ? "half" : "q";
    ticks.push(
      kind === "cm" ? (
        <span key={i} className="me-ruler__n" style={{ left: (i * CM) / 4 }}>
          {i / 4}
        </span>
      ) : (
        <span key={i} className={`me-ruler__t me-ruler__t--${kind}`} style={{ left: (i * CM) / 4 }} />
      ),
    );
  }
  return (
    <div className={`me-ruler${value ? "" : " is-idle"}`} onMouseDown={(e) => e.preventDefault()} aria-hidden>
      <div className="me-ruler__inner" ref={inner}>
        <div className="me-ruler__ticks">{ticks}</div>
        {value && (
          <>
            {!hideFirst && (
              <span
                className="me-ruler__mk me-ruler__mk--first"
                style={{ left: (value.left + value.first) * CM }}
                title="Thụt dòng đầu"
                {...handle("first")}
              />
            )}
            <span
              className="me-ruler__mk me-ruler__mk--hang"
              style={{ left: value.left * CM }}
              title={hideFirst ? "Lề trái" : "Lề trái các dòng sau (dòng đầu đứng yên)"}
              {...handle("hang")}
            />
            <span
              className="me-ruler__mk me-ruler__mk--left"
              style={{ left: value.left * CM }}
              title="Lề trái cả đoạn (dòng đầu đi theo)"
              {...handle("left")}
            />
          </>
        )}
        {tip && <span className="me-ruler__tip">{tip}</span>}
      </div>
      {guide && <span className="me-ruler__guide" style={{ left: guide.x, top: guide.top }} />}
    </div>
  );
}

// ------------------------------------------------------------------ mục lục (như ngăn Điều hướng của Word)
type NavItem = { target: string; text: string; level: number };

function Outline({ items, active, onGo }: { items: NavItem[]; active: string | null; onGo: (target: string) => void }) {
  return (
    <div className="me-nav__list">
      {items.map((it) => (
        <button
          key={it.target}
          type="button"
          className={`me-nav__item me-nav__item--l${it.level}${active === it.target ? " is-active" : ""}`}
          title={it.text}
          onClick={() => onGo(it.target)}
        >
          {it.text}
        </button>
      ))}
    </div>
  );
}

/** Cấp của đề mục: "I. ..." cấp 0, "4.1. ..." cấp 1, "a) ..." cấp 2. */
function headingLevel(text: string) {
  const t = text.trim();
  if (/^\d+\.\d+/.test(t)) return 1;
  if (/^[a-zđ]\)/i.test(t) || /^[-+•]/.test(t)) return 2;
  return 0;
}

// ------------------------------------------------------------------ trang
function newId(blocks: MinutesBlock[]) {
  let n = blocks.length + 1;
  const ids = new Set(blocks.map((b) => b.id));
  while (ids.has(`n${n}`)) n += 1;
  return `n${n}`;
}

type Marks = { bold: boolean; italic: boolean; underline: boolean };

export function MinutesEditorPage() {
  const meetingId = Number(useParams().id);
  const { message: messageApi, modal } = App.useApp();
  const queryClient = useQueryClient();
  const [blocks, setBlocks] = useState<MinutesBlock[] | null>(null);
  const [meta, setMeta] = useState<MinutesMeta | null>(null);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [navActive, setNavActive] = useState<string | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [marks, setMarks] = useState<Marks>({ bold: false, italic: false, underline: false });
  const [color, setColor] = useState(COLORS[1].v);
  const [hilite, setHilite] = useState(HIGHLIGHTS[0].v);
  const [pop, setPop] = useState<"style" | "font" | "color" | "hilite" | "list" | "table" | "shade" | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["minutes-editor", meetingId],
    queryFn: () => meetingMinutesService.getEditor(meetingId),
    enabled: Number.isFinite(meetingId),
  });
  const { user } = useAuth();
  // Ghi chú mới, gửi duyệt, trả lại...: người đang mở trang thấy ngay
  useMeetingRoom(meetingId);
  const refreshEditor = () => queryClient.invalidateQueries({ queryKey: ["minutes-editor", meetingId] });
  useSocketEvent<{ meeting_id: number }>("minutes_comments_updated", (e) => e?.meeting_id === meetingId && refreshEditor());
  useSocketEvent<{ meeting_id: number }>("minutes_updated", (e) => e?.meeting_id === meetingId && refreshEditor());
  const { data: opinions } = useOpinions(meetingId);
  const [showCmt, setShowCmt] = useState<boolean | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [draft, setDraft] = useState<CommentDraft | null>(null);
  const [activeCmt, setActiveCmt] = useState<number | null>(null);

  // ---- Hoàn tác / làm lại (Ctrl+Z, Ctrl+Y) như Word. Gõ liên tục trong cùng một ô gộp thành một bước.
  type Snap = { blocks: MinutesBlock[] | null; meta: MinutesMeta | null };
  const cur = useRef<Snap>({ blocks: null, meta: null });
  cur.current = { blocks, meta };
  const past = useRef<Snap[]>([]);
  const future = useRef<Snap[]>([]);
  const lastRec = useRef({ at: 0, key: "" });
  /** Đang định dạng nhiều đoạn một lần: gộp thành một bước hoàn tác. */
  const batchKey = useRef<string | null>(null);
  const [multi, setMulti] = useState(false);
  const [curAlign, setCurAlign] = useState<string>("");
  const [curFont, setCurFont] = useState(FONTS[0]);
  const [listMark, setListMark] = useState<KieuDauDong>("dash");
  const [cellFocus, setCellFocus] = useState(false);
  const [cselOn, setCselOn] = useState(false);
  const [shade, setShade] = useState("#f2f2f2");
  const [tblMenu, setTblMenu] = useState(false);
  const [exporting, setExporting] = useState<"docx" | "pdf" | null>(null);
  // Các đoạn chọn rời nhau bằng Ctrl (xem pickedIds): giữ theo thứ tự trên trang
  const [picked, setPickedState] = useState<string[]>([]);
  const setPicked = (ids: string[]) => {
    const want = new Set(ids);
    const sorted = (cur.current.blocks ?? []).map((b) => b.id).filter((id) => want.has(id));
    pickedIds = sorted;
    setPickedState(sorted);
    if (sorted.length) setMulti(true);
  };
  useEffect(
    () => () => {
      pickedIds = [];
    },
    [],
  );
  // Đang tô chọn ô bảng (kéo chuột qua ô): bật thanh công cụ
  useEffect(() => {
    const paperEl = document.querySelector(".me-paper");
    if (!paperEl) return;
    const mo = new MutationObserver(() => {
      const on = Boolean(paperEl.querySelector(".is-csel"));
      setCselOn(on);
      if (on) readTableCtx(); // nhớ các ô đang tô chọn cho menu Bảng, tô nền
    });
    mo.observe(paperEl, { subtree: true, attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  });
  const dragSeq = useRef(0);
  // Chiều cao thanh công cụ (có thể xuống dòng) để thước, mục lục dính ngay bên dưới
  const roRef = useRef<ResizeObserver | null>(null);
  const tbRef = useCallback((el: HTMLDivElement | null) => {
    roRef.current?.disconnect();
    if (!el) return;
    const page = el.closest<HTMLElement>(".me-page");
    roRef.current = new ResizeObserver(() => page?.style.setProperty("--tb-h", `${Math.round(el.offsetHeight)}px`));
    roRef.current.observe(el);
  }, []);
  const [focus, setFocus] = useState<{ id: string; pos: number; el?: string } | null>(null);

  const resetHistory = () => {
    past.current = [];
    future.current = [];
    lastRec.current = { at: 0, key: "" };
  };
  /** Ghi lại trạng thái trước khi đổi. `key` rỗng = thao tác riêng lẻ (kéo thả, định dạng, xoá...), luôn là một bước. */
  const record = (rawKey: string) => {
    const key = batchKey.current ?? rawKey;
    const now = Date.now();
    if (!key || key !== lastRec.current.key || now - lastRec.current.at > 800) {
      past.current.push(cur.current);
      if (past.current.length > 100) past.current.shift();
      future.current = [];
    }
    lastRec.current = { at: now, key };
  };
  const restore = (from: { current: Snap[] }, to: { current: Snap[] }) => {
    const snap = from.current.pop();
    if (!snap) return;
    const now = cur.current;
    to.current.push(now);
    setBlocks(snap.blocks);
    setMeta(snap.meta);
    setDirty(true);
    lastRec.current = { at: 0, key: "" };
    // Đang gõ trong một đoạn: đưa con trỏ tới cuối đoạn vừa đổi, như Word
    if (document.activeElement?.closest?.(".me-rich")) {
      const changed = (snap.blocks ?? []).find((b) => {
        const c = now.blocks?.find((x) => x.id === b.id);
        return !c || c.text !== b.text || blockHtml(c) !== blockHtml(b);
      });
      if (changed && changed.loai !== "bang") setFocus({ id: changed.id, pos: changed.text.length });
    }
  };
  const undo = () => restore(past, future);
  const redo = () => restore(future, past);

  const load = (d: MinutesEditorData) => {
    queryClient.setQueryData(["minutes-editor", meetingId], d);
    setBlocks(d.blocks);
    setMeta(d.meta);
    setDirty(false);
    resetHistory();
  };

  useEffect(() => {
    // Mở trang lần đầu thì lấy bản đã lưu. Sau đó bản trên trang là bản chuẩn (lưu xong không ghi đè
    // để con trỏ đứng yên và vẫn Ctrl+Z được); người chỉ xem thì luôn theo bản mới nhất.
    if (data && (cur.current.blocks === null || !data.can_edit)) {
      setBlocks(data.blocks);
      setMeta(data.meta);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // Đưa con trỏ vào đoạn vừa tách, gộp, chuyển chỗ hoặc hoàn tác
  useEffect(() => {
    if (!focus) return;
    const el = document.getElementById(focus.el ?? `blk-${focus.id}`);
    if (el?.isContentEditable) placeCaret(el, focus.pos);
    setFocus(null);
  }, [focus, blocks]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Quét chuột qua nhiều đoạn: mỗi đoạn là một ô gõ riêng nên trình duyệt chỉ cho bôi đen trong một ô.
  // Lúc nhấn chuột tạm tắt chế độ gõ để bôi đen tự do, thả chuột thì bật lại: chọn trong một đoạn thì
  // gõ tiếp như thường, chọn nhiều đoạn thì giữ vùng chọn để định dạng, xoá, gõ đè cùng lúc.
  useEffect(() => {
    if (!data?.can_edit || window.matchMedia("(pointer: coarse)").matches) return;
    const blkIds = (hs: { el: HTMLElement }[]) => hs.map((h) => h.el.id).filter((x) => x.startsWith("blk-")).map((x) => x.slice(4));
    const blockAt = (el: Element | null) => {
      const r = el?.closest?.(".me-paper .me-block")?.querySelector<HTMLElement>(".me-rich[id^='blk-']");
      return r ? r.id.slice(4) : null;
    };
    // Giữ Ctrl rồi bấm / kéo qua các đoạn: chọn thêm từng đoạn rời nhau như Word (bấm lại đoạn đã chọn thì bỏ)
    const ctrlPick = (e: MouseEvent, startId: string) => {
      e.preventDefault();
      const base = pickedIds.length ? [...pickedIds] : blkIds(nativeHosts());
      (document.activeElement as HTMLElement | null)?.blur();
      window.getSelection()?.removeAllRanges();
      const order = (cur.current.blocks ?? []).filter((b) => b.loai !== "bang").map((b) => b.id);
      let moved = false;
      const spanTo = (endId: string) => {
        const a = order.indexOf(startId);
        const b = order.indexOf(endId);
        if (a < 0 || b < 0) return;
        keys.current.setPicked([...base, ...order.slice(Math.min(a, b), Math.max(a, b) + 1)]);
      };
      spanTo(startId);
      const mv = (ev: MouseEvent) => {
        if (Math.abs(ev.clientX - e.clientX) + Math.abs(ev.clientY - e.clientY) < 4) return;
        moved = true;
        const id = blockAt(document.elementFromPoint(ev.clientX, ev.clientY));
        if (id) spanTo(id);
      };
      const done = () => {
        window.removeEventListener("mousemove", mv, true);
        window.removeEventListener("mouseup", done, true);
        if (!moved && base.includes(startId)) keys.current.setPicked(base.filter((x) => x !== startId));
      };
      window.addEventListener("mousemove", mv, true);
      window.addEventListener("mouseup", done, true);
    };
    const down = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      // Bấm vào tên người (để kéo vào đoạn giao việc): các đoạn đang bôi đen giữ lại thành vùng chọn
      if (t?.closest?.(".me-side .me-person")) {
        if (!pickedIds.length) {
          const ids = blkIds(nativeHosts());
          if (ids.length > 1) keys.current.setPicked(ids);
        }
        return;
      }
      if (e.button !== 0) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
        const id = blockAt(t);
        if (id) {
          ctrlPick(e, id);
          return;
        }
      }
      // Bấm vào trang (không phải nút giao việc, nút của đoạn): bỏ các đoạn chọn bằng Ctrl
      if (pickedIds.length && t?.closest?.(".me-paper") && !t.closest(".me-block__assign, .me-block__tools, .me-assign"))
        keys.current.setPicked([]);
      if (e.detail > 1) return; // nhấp đúp chọn từ: để trình duyệt tự làm
      if (!t?.closest?.(".me-paper .me-rich")) return;
      const hosts = Array.from(document.querySelectorAll<HTMLElement>(".me-paper .me-rich"));
      hosts.forEach((h) => h.setAttribute("contenteditable", "false"));
      const x0 = e.clientX;
      const y0 = e.clientY;
      const up = (ev: MouseEvent) => {
        window.removeEventListener("mouseup", up, true);
        hosts.forEach((h) => h.setAttribute("contenteditable", "true"));
        const hostOf = (n: Node) =>
          (n.nodeType === Node.ELEMENT_NODE ? (n as Element) : n.parentElement)?.closest<HTMLElement>(".me-paper .me-rich") ?? null;
        const sel = window.getSelection();
        if (!sel) return;
        // Bấm (không kéo) vào chỗ đang bôi đen: bỏ bôi đen, đặt con trỏ đúng chỗ bấm như Word
        if (!ev.shiftKey && Math.abs(ev.clientX - x0) < 4 && Math.abs(ev.clientY - y0) < 4) {
          const at = document.caretRangeFromPoint?.(ev.clientX, ev.clientY);
          const host = at && hostOf(at.startContainer);
          if (at && host) {
            host.focus({ preventScroll: true });
            sel.removeAllRanges();
            sel.addRange(at);
            return;
          }
        }
        if (!sel.rangeCount) return;
        const r = sel.getRangeAt(0).cloneRange();
        const a = hostOf(r.startContainer);
        if (a && a === hostOf(r.endContainer)) {
          a.focus({ preventScroll: true });
          sel.removeAllRanges();
          sel.addRange(r);
        }
      };
      window.addEventListener("mouseup", up, true);
    };
    // Dán khi đang bôi đen nhiều đoạn: thay phần đã chọn bằng chữ dán vào
    const paste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.(".me-rich, input, textarea, .me-cell")) return;
      if (!hostsInSelection().length) return;
      e.preventDefault();
      keys.current.deleteSelection(e.clipboardData?.getData("text/plain") ?? "");
    };
    document.addEventListener("mousedown", down, true);
    document.addEventListener("paste", paste);
    return () => {
      document.removeEventListener("mousedown", down, true);
      document.removeEventListener("paste", paste);
    };
  }, [data?.can_edit]);

  // Chép / cắt trong biên bản: ghi kèm định dạng (dữ liệu riêng của trang + HTML để dán sang Word)
  useEffect(() => {
    if (!data?.can_edit) return;
    const onCopy = (cut: boolean) => (e: ClipboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea")) return;
      const clip = keys.current.buildClip();
      if (!clip || !e.clipboardData) return;
      e.preventDefault();
      e.clipboardData.setData("text/plain", clip.plain);
      e.clipboardData.setData("text/html", clip.html);
      e.clipboardData.setData(CLIP_MIME, JSON.stringify(clip.data));
      lastClip = { plain: clip.plain, data: clip.data };
      if (cut) {
        if (soloHost()) document.execCommand("delete");
        else if (document.querySelector(".me-paper .is-csel")) keys.current.clearCellText();
        else keys.current.deleteSelection("");
      }
    };
    // Dán dữ liệu chép từ trang: giữ nguyên định dạng; dán từ nơi khác vẫn chỉ lấy chữ
    const onPaste = (e: ClipboardEvent) => {
      const host = (e.target as HTMLElement | null)?.closest?.(".me-paper .me-rich, .me-paper .me-cell") as HTMLElement | null;
      if (!host?.isContentEditable || !e.clipboardData) return;
      let clip: ClipData | null = null;
      try {
        const raw = e.clipboardData.getData(CLIP_MIME);
        clip = raw ? (JSON.parse(raw) as ClipData) : null;
      } catch {
        clip = null;
      }
      if (!clip && lastClip && e.clipboardData.getData("text/plain") === lastClip.plain) clip = lastClip.data;
      if (!clip) return;
      e.preventDefault();
      e.stopPropagation();
      keys.current.pasteClip(host, clip);
    };
    const copy = onCopy(false);
    const cut = onCopy(true);
    document.addEventListener("copy", copy, true);
    document.addEventListener("cut", cut, true);
    document.addEventListener("paste", onPaste, true);
    return () => {
      document.removeEventListener("copy", copy, true);
      document.removeEventListener("cut", cut, true);
      document.removeEventListener("paste", onPaste, true);
    };
  }, [data?.can_edit]);

  // Nút B / I / U sáng lên theo chữ đang chọn, như Word
  useEffect(() => {
    const onSel = () => {
      const focused = soloHost();
      const hosts = focused ? [] : hostsInSelection();
      setMulti(!focused && hosts.length > 0);
      const first = focused ?? hosts[0]?.el;
      if (first) {
        const a = getComputedStyle(first).textAlign;
        setCurAlign(a === "start" ? "left" : a === "end" ? "right" : a);
        setCurFont(fontLabel(document.queryCommandValue("fontName")));
      }
      if (!focused) return;
      const next = {
        bold: document.queryCommandState("bold"),
        italic: document.queryCommandState("italic"),
        underline: document.queryCommandState("underline"),
      };
      setMarks((m) => (m.bold === next.bold && m.italic === next.italic && m.underline === next.underline ? m : next));
    };
    document.addEventListener("selectionchange", onSel);
    return () => document.removeEventListener("selectionchange", onSel);
  }, []);

  const importMutation = useMutation({
    mutationFn: (source: "ai") => meetingMinutesService.importEditor(meetingId, source),
    onSuccess: (d) => {
      load(d);
      queryClient.invalidateQueries({ queryKey: ["minutes", meetingId] });
      messageApi.success("Đã nạp biên bản.");
    },
    onError: (err) => messageApi.error(errText(err, "Không nạp được biên bản.")),
  });
  const saveMutation = useMutation({
    // Đoạn bị xoá hết chữ coi như xoá đoạn, tránh lỗi "đoạn trống" khi lưu.
    mutationFn: (snap: Snap) =>
      meetingMinutesService.saveEditor(
        meetingId,
        (snap.blocks ?? []).filter((b) => b.text.trim()),
        snap.meta ?? undefined,
      ),
    onSuccess: (d, snap) => {
      queryClient.setQueryData(["minutes-editor", meetingId], d);
      // Gõ thêm trong lúc đang lưu thì vẫn còn "chưa lưu"
      if (cur.current.blocks === snap.blocks && cur.current.meta === snap.meta) setDirty(false);
      setSavedAt(new Date());
      messageApi.success("Đã lưu biên bản.");
    },
    onError: (err) => messageApi.error(errText(err, "Lưu thất bại.")),
  });
  const save = () => saveMutation.mutate(cur.current);

  // ---- Gửi duyệt (Thư ký), duyệt / trả lại (Chủ trì) ngay trên trang soạn
  const afterReview = (msg: string) => {
    messageApi.success(msg);
    queryClient.invalidateQueries({ queryKey: ["minutes", meetingId] });
    queryClient.invalidateQueries({ queryKey: ["meeting", meetingId] });
    queryClient.invalidateQueries({ queryKey: ["meeting-tasks", meetingId] });
    refreshEditor();
  };
  const reviewMutation = useMutation({
    mutationFn: (act: "submit" | "approve" | "return") =>
      act === "submit"
        ? meetingMinutesService.submit(meetingId)
        : meetingMinutesService.chairReview(meetingId, act === "approve"),
    onSuccess: (_, act) =>
      afterReview(
        act === "submit"
          ? "Đã gửi biên bản cho Chủ trì duyệt."
          : act === "approve"
            ? "Đã duyệt biên bản. Các việc đã gửi tới người được giao."
            : "Đã trả lại biên bản cho Thư ký.",
      ),
    onError: (err) => messageApi.error(errText(err, "Thao tác thất bại.")),
  });
  const goToBlock = (id: string) => {
    blockEl(id)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  const problemList = (list: MinutesBlock[]) =>
    list.map((b) => ({ b, loi: taskProblem(b) })).filter((x) => x.loi);
  const showProblems = (title: string, rows: { b: MinutesBlock; loi: string }[]) =>
    modal.warning({
      title,
      width: 560,
      content: (
        <div className="me-problems">
          <p>Mỗi việc cần đúng 1 người chịu trách nhiệm (A) và ít nhất 1 người thực hiện (R). Các đoạn sau chưa đúng:</p>
          <ul>
            {rows.map(({ b, loi }) => (
              <li key={b.id}>
                <a
                  onClick={() => {
                    Modal.destroyAll();
                    goToBlock(b.id);
                  }}
                >
                  {b.text.length > 70 ? `${b.text.slice(0, 70)}…` : b.text}
                </a>
                <div className="me-problems__why">{loi}</div>
              </li>
            ))}
          </ul>
        </div>
      ),
      okText: "Đã hiểu",
    });
  const openComments = (data?.comments ?? []).filter((c) => !c.da_xu_ly).length;
  const confirmSubmit = async () => {
    const rows = problemList(cur.current.blocks ?? []);
    if (rows.length) {
      showProblems("Chưa gửi duyệt được", rows);
      return;
    }
    if (dirtyRef.current) {
      try {
        await saveMutation.mutateAsync(cur.current);
      } catch {
        return;
      }
    }
    modal.confirm({
      title: "Gửi biên bản cho Chủ trì duyệt?",
      content:
        openComments > 0
          ? `Còn ${openComments} ghi chú của Chủ trì chưa đánh dấu đã sửa. Sau khi gửi, biên bản chỉ xem được cho tới khi Chủ trì duyệt hoặc trả lại.`
          : "Sau khi gửi, biên bản chỉ xem được cho tới khi Chủ trì duyệt hoặc trả lại. Chủ trì nhận thông báo và email.",
      okText: "Gửi duyệt",
      cancelText: "Đóng",
      onOk: () => reviewMutation.mutateAsync("submit"),
    });
  };
  const confirmReview = (approve: boolean) => {
    if (approve) {
      const rows = problemList(cur.current.blocks ?? []);
      if (rows.length) {
        showProblems("Chưa duyệt được: việc giao chưa đủ người", rows);
        return;
      }
    }
    modal.confirm({
      title: approve ? "Duyệt và công bố biên bản?" : "Trả lại biên bản cho Thư ký?",
      content: approve
        ? "Biên bản được công bố cho mọi người dự họp, cuộc họp chuyển sang đã kết thúc và các việc giao được gửi tới người thực hiện."
        : openComments > 0
          ? `Thư ký nhận thông báo kèm ${openComments} ghi chú của bạn để sửa.`
          : "Bạn chưa ghi chú đoạn nào. Nên ghi chú vào đúng đoạn cần sửa để Thư ký biết sửa gì (bấm biểu tượng ghi chú ở lề phải của đoạn).",
      okText: approve ? "Duyệt" : "Trả lại",
      okButtonProps: approve ? undefined : { danger: true },
      cancelText: "Đóng",
      onOk: () => reviewMutation.mutateAsync(approve ? "approve" : "return"),
    });
  };

  // ---- Ghi chú như Word
  const cmtMutation = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: refreshEditor,
    onError: (err) => messageApi.error(errText(err, "Không lưu được ghi chú.")),
  });
  const startComment = (blockId: string, quote: string | null) => {
    setShowCmt(true);
    setActiveCmt(null);
    setDraft({ blockId, quote });
  };
  const submitDraft = async (text: string) => {
    if (!draft) return;
    const c = (await cmtMutation.mutateAsync(() =>
      meetingMinutesService.addComment(meetingId, { block_id: draft.blockId, trich_dan: draft.quote, noi_dung: text }),
    )) as MinutesComment;
    setDraft(null);
    setActiveCmt(c?.id ?? null);
  };

  const update = (fn: (prev: MinutesBlock[]) => MinutesBlock[], historyKey = "") => {
    record(historyKey);
    setBlocks((prev) => (prev ? fn(prev) : prev));
    setDirty(true);
  };
  const setMetaField = (key: MetaKey, value: string, html: string, isFormat: boolean) => {
    record(isFormat ? "" : `meta:${key}`);
    setMeta((prev) => (prev ? { ...prev, [key]: value, html: { ...prev.html, [key]: html } } : prev));
    setDirty(true);
  };

  /** Enter giữa đoạn: phần sau con trỏ thành đoạn mới ngay bên dưới, giữ nguyên định dạng. */
  const splitBlock = (id: string, headHtml: string, tailHtml: string) => {
    const list = cur.current.blocks ?? [];
    const i = list.findIndex((x) => x.id === id);
    if (i < 0) return;
    const b = list[i];
    const nb: MinutesBlock = {
      id: newId(list),
      loai: b.loai === "tieu_de" ? "noi_dung" : b.loai,
      section: b.section,
      trong_ket_luan: b.trong_ket_luan,
      text: htmlToText(tailHtml),
      html: tailHtml,
      align: b.align ?? null,
      list: b.list ?? null,
      indent: b.indent ?? null,
      assignees: [],
      cong_viec: "",
      thoi_han: null,
    };
    update((prev) => {
      const next = prev.map((x) => (x.id === id ? { ...x, html: headHtml, text: htmlToText(headHtml) } : x));
      next.splice(i + 1, 0, nb);
      return next;
    });
    setFocus({ id: nb.id, pos: 0 });
  };

  /** Backspace ở đầu đoạn: gộp vào đoạn chữ phía trên (đoạn trống thì xoá). */
  const mergePrev = (id: string) => {
    const list = cur.current.blocks ?? [];
    const i = list.findIndex((x) => x.id === id);
    if (i <= 0 || list[i - 1].loai === "bang") return false;
    const prevB = list[i - 1];
    const b = list[i];
    // Nối liền như Word (Enter rồi Backspace ra đúng đoạn cũ)
    const pos = htmlToText(blockHtml(prevB)).length;
    const assignees = [...prevB.assignees];
    b.assignees.forEach((a) => {
      if (!assignees.some((x) => x.user_id === a.user_id && x.vai_tro === a.vai_tro)) assignees.push(a);
    });
    const html = blockHtml(prevB) + blockHtml(b);
    update((prev) =>
      prev
        .map((x) => (x.id === prevB.id ? { ...x, html, text: htmlToText(html), assignees } : x))
        .filter((x) => x.id !== id),
    );
    setFocus({ id: prevB.id, pos });
    return true;
  };

  /** Gõ hoặc định dạng trong một ô bảng (cập nhật theo bản mới nhất, sửa nhiều ô liền nhau không đè nhau). */
  const setCell = (id: string, r: number, c: number, html: string, isFormat: boolean) =>
    update(
      (prev) => prev.map((b) => (b.id === id ? patchCells(b, [[r, c]], (x) => ({ ...x, h: html, t: cellText(html) })) : b)),
      isFormat ? "" : `cell:${id}:${r}:${c}`,
    );
  /** Sửa nhiều ô bảng theo phần tử trên trang (id dạng cell-<đoạn>-<hàng>-<cột>). */
  const patchCellEls = (els: HTMLElement[], fn: (c: GridCell) => GridCell) => {
    const by = new Map<string, [number, number][]>();
    els.forEach((el) => {
      const m = el.id.match(/^cell-(.+)-(\d+)-(\d+)$/);
      if (m) by.set(m[1], [...(by.get(m[1]) ?? []), [Number(m[2]), Number(m[3])]]);
    });
    if (!by.size) return false;
    update((prev) => prev.map((b) => (by.has(b.id) ? patchCells(b, by.get(b.id)!, fn) : b)));
    return true;
  };
  /** Delete khi đang chọn nhiều ô: xoá chữ trong các ô đó (giữ căn lề). */
  const clearCellText = () => patchCellEls(cellTargets(), (c) => ({ ...c, t: "", h: null }));

  // ---- Công cụ bảng: ô đang làm việc (ô đang tô chọn hoặc ô đang gõ), nhớ lại khi mở menu
  const tableCtx = useRef<{ id: string; cells: [number, number][] } | null>(null);
  const readTableCtx = () => {
    const marked = Array.from(document.querySelectorAll<HTMLElement>(".me-paper .is-csel .me-cell"));
    const f = document.activeElement?.closest?.(".me-cell") as HTMLElement | null;
    const parts = (marked.length ? marked : f ? [f] : []).map((el) => cellIdParts(el.id)).filter(Boolean) as {
      id: string;
      r: number;
      c: number;
    }[];
    if (parts.length) tableCtx.current = { id: parts[0].id, cells: parts.filter((p) => p.id === parts[0].id).map((p) => [p.r, p.c]) };
    return tableCtx.current;
  };
  /** Sửa cấu trúc bảng; trả về null là xoá cả bảng. */
  const tableOp = (fn: (g: GridCell[][], rows: number[], cols: number[]) => GridCell[][] | null) => {
    const ctx = tableCtx.current ?? readTableCtx();
    if (!ctx) return;
    const rows = [...new Set(ctx.cells.map(([r]) => r))].sort((a, b) => a - b);
    const cols = [...new Set(ctx.cells.map(([, c]) => c))].sort((a, b) => a - b);
    update((prev) =>
      prev.flatMap((b) => {
        if (b.id !== ctx.id) return [b];
        const g = fn(readGrid(b), rows, cols);
        return g ? [{ ...b, ...writeGrid(g) }] : [];
      }),
    );
  };
  const tableAction = (key: string) => {
    const auto = (g: GridCell[][]) => isAutoStt(g[0]?.[0]?.t ?? "");
    if (key === "row-above" || key === "row-below")
      tableOp((g, rows) => {
        const at = key === "row-above" ? Math.max(1, rows[0]) : rows[rows.length - 1] + 1;
        const n = [...g];
        n.splice(at, 0, ...rows.map(() => g[0].map(blankCell)));
        return n;
      });
    else if (key === "col-left" || key === "col-right")
      tableOp((g, _rows, cols) => {
        let at = key === "col-left" ? cols[0] : cols[cols.length - 1] + 1;
        if (auto(g) && at === 0) at = 1; // cột Stt luôn đứng đầu
        return g.map((r) => {
          const n = [...r];
          n.splice(at, 0, ...cols.map(blankCell));
          return n;
        });
      });
    else if (key === "del-row")
      tableOp((g, rows) => {
        if (rows.includes(0) && rows.length >= g.length) return null; // chọn cả bảng: xoá bảng
        const n = g.filter((_, i) => i === 0 || !rows.includes(i));
        return n;
      });
    else if (key === "del-col")
      tableOp((g, _rows, cols) => {
        const n = g.map((r) => r.filter((_, i) => !cols.includes(i)));
        return n[0]?.length ? n : null;
      });
    else if (key === "del-table") tableOp(() => null);
  };
  const shadeCells = (color: string | null) => {
    setPop(null);
    const ctx = tableCtx.current ?? readTableCtx();
    if (!ctx) return;
    update((prev) => prev.map((b) => (b.id === ctx.id ? patchCells(b, ctx.cells, (c) => ({ ...c, g: color })) : b)));
    setShade(color ?? shade);
  };
  /** Chèn bảng mới ngay dưới đoạn đang gõ (hoặc cuối biên bản). */
  const insertTable = (rows: number, cols: number) => {
    setPop(null);
    const list = cur.current.blocks ?? [];
    let i = list.findIndex((b) => b.id === activeId);
    if (i < 0) i = list.length - 1;
    const id = newId(list);
    const grid = Array.from({ length: rows }, () => Array.from({ length: cols }, blankCell));
    const nb: MinutesBlock = {
      id,
      loai: "bang",
      section: list[i]?.section ?? null,
      trong_ket_luan: list[i]?.trong_ket_luan ?? false,
      ...writeGrid(grid),
      assignees: [],
      cong_viec: "",
      thoi_han: null,
    };
    update((prev) => {
      const n = [...prev];
      n.splice(i + 1, 0, nb);
      return n;
    });
    setFocus({ id: "", pos: 0, el: `cell-${id}-0-0` });
  };

  // ---- Chép / dán giữ định dạng
  const buildClip = (): { plain: string; html: string; data: ClipData } | null => {
    const paperEl = document.querySelector(".me-paper");
    const list = cur.current.blocks ?? [];
    // Các đoạn chọn bằng Ctrl: chép nguyên các đoạn đó (giữ định dạng)
    if (pickedIds.length) {
      const out = pickedIds.map((id) => list.find((b) => b.id === id)).filter((b): b is MinutesBlock => Boolean(b)).map(freshCopy);
      if (out.length)
        return { plain: out.map((b) => b.text).join("\n"), html: blocksToHtml(out), data: { kind: "blocks", blocks: out } };
    }
    const sel = window.getSelection();
    const r = sel?.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0) : null;
    const hasText = Boolean(r && paperEl?.contains(r.commonAncestorContainer));
    // Ô bảng đang tô chọn: chép thành khối ô
    const marked = Array.from(document.querySelectorAll<HTMLElement>(".me-paper .is-csel .me-cell"))
      .map((el) => cellIdParts(el.id))
      .filter(Boolean) as { id: string; r: number; c: number }[];
    if (marked.length && !hasText) {
      const b = list.find((x) => x.id === marked[0].id);
      if (!b) return null;
      const rs = marked.map((m) => m.r);
      const cs = marked.map((m) => m.c);
      const sub = readGrid(b)
        .slice(Math.min(...rs), Math.max(...rs) + 1)
        .map((row) => row.slice(Math.min(...cs), Math.max(...cs) + 1));
      return { plain: gridToPlain(sub), html: gridToHtml(sub), data: { kind: "cells", grid: sub } };
    }
    if (!r || !hasText || !paperEl) return null;
    const hostOf = (n: Node) =>
      (n.nodeType === Node.ELEMENT_NODE ? (n as Element) : n.parentElement)?.closest<HTMLElement>(".me-rich, .me-cell") ?? null;
    const a = hostOf(r.startContainer);
    if (a && a === hostOf(r.endContainer)) {
      const h = fragHtml(r);
      return { plain: htmlToText(h), html: h, data: { kind: "inline", html: h } };
    }
    // Nhiều đoạn: giữ nguyên kiểu đoạn, gạch đầu dòng, căn lề, thụt lề; bảng chép cả bảng
    const out: MinutesBlock[] = [];
    Array.from(paperEl.querySelectorAll<HTMLElement>(".me-rich, .me-table-wrap"))
      .filter((el) => r.intersectsNode(el))
      .forEach((el) => {
        if (el.classList.contains("me-table-wrap")) {
          const p = cellIdParts(el.querySelector(".me-cell")?.id ?? "");
          const b = p && list.find((x) => x.id === p.id);
          if (b) out.push(freshCopy(b));
          return;
        }
        const sub = document.createRange();
        sub.selectNodeContents(el);
        if (el.contains(r.startContainer)) sub.setStart(r.startContainer, r.startOffset);
        if (el.contains(r.endContainer)) sub.setEnd(r.endContainer, r.endOffset);
        const h = fragHtml(sub);
        const text = htmlToText(h);
        if (!text.trim()) return;
        if (el.id.startsWith("blk-")) {
          const b = list.find((x) => `blk-${x.id}` === el.id);
          if (b) out.push({ ...freshCopy(b), html: h, text });
        } else {
          const k = el.id.slice(5) as MetaKey;
          out.push({
            id: "",
            loai: "noi_dung",
            section: null,
            trong_ket_luan: false,
            text,
            html: h,
            align: cur.current.meta?.align?.[k] ?? null,
            assignees: [],
            cong_viec: "",
            thoi_han: null,
          });
        }
      });
    if (!out.length) return null;
    const plain = out.map((b) => (b.loai === "bang" ? gridToPlain(readGrid(b)) : b.text)).join("\n");
    return { plain, html: blocksToHtml(out), data: { kind: "blocks", blocks: out } };
  };

  /** Dán vào đoạn đang gõ: các đoạn chép chèn ngay tại con trỏ (đoạn hiện tại tách đôi nếu cần). */
  const pasteBlocksAt = (host: HTMLElement, items: MinutesBlock[]) => {
    const parts = splitAtCaret(host);
    const list = cur.current.blocks ?? [];
    const target = list.find((b) => `blk-${b.id}` === host.id);
    if (!parts || !target || !items.length) return;
    const used = new Set(list.map((b) => b.id));
    const nid = () => {
      let n = used.size + 1;
      while (used.has(`n${n}`)) n += 1;
      used.add(`n${n}`);
      return `n${n}`;
    };
    const fresh = items.map((b) => ({ ...freshCopy(b), id: nid(), section: target.section, trong_ket_luan: target.trong_ket_luan }));
    const headT = htmlToText(parts.head).trim();
    const tailT = htmlToText(parts.tail).trim();
    const withHtml = (b: MinutesBlock, h: string) => ({ ...b, html: h, text: htmlToText(h) });
    const repl = !headT && !tailT
      ? fresh
      : !headT
        ? [...fresh, withHtml(target, parts.tail)]
        : [withHtml(target, parts.head), ...fresh, ...(tailT ? [withHtml({ ...freshCopy(target), id: nid() }, parts.tail)] : [])];
    update((prev) => prev.flatMap((b) => (b.id === target.id ? repl : [b])));
    const last = fresh[fresh.length - 1];
    if (last.loai !== "bang") setFocus({ id: last.id, pos: last.text.length });
  };
  /** Dán khối ô vào bảng, bắt đầu từ ô đang gõ (thiếu hàng thì thêm hàng). */
  const pasteGridAt = (cellEl: HTMLElement, sub: GridCell[][]) => {
    const p = cellIdParts(cellEl.id);
    if (!p) return;
    update((prev) =>
      prev.map((b) => {
        if (b.id !== p.id) return b;
        const g = readGrid(b);
        const width = g[0].length;
        sub.forEach((row, dr) => {
          const r = p.r + dr;
          while (g.length <= r) g.push(g[0].map(blankCell));
          row.forEach((c, dc) => {
            if (p.c + dc < width) g[r][p.c + dc] = { ...c };
          });
        });
        return { ...b, ...writeGrid(g) };
      }),
    );
  };
  const pasteClip = (host: HTMLElement, data: ClipData) => {
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && data.kind !== "inline") document.execCommand("delete");
    if (data.kind === "inline") {
      document.execCommand("insertHTML", false, data.html);
      return;
    }
    const isCell = host.classList.contains("me-cell");
    if (isCell) {
      if (data.kind === "cells") pasteGridAt(host, data.grid);
      else document.execCommand("insertText", false, data.blocks.map((b) => b.text).join(" "));
      return;
    }
    if (host.id.startsWith("meta-")) {
      const lines = data.kind === "cells" ? data.grid.map((r) => escapeHtml(r.map((c) => c.t).join(" "))) : data.blocks.map(blockHtml);
      document.execCommand("insertHTML", false, lines.join("<br>"));
      return;
    }
    const items =
      data.kind === "cells"
        ? [{ id: "", loai: "bang" as LoaiDoan, section: null, trong_ket_luan: false, ...writeGrid(data.grid), assignees: [], cong_viec: "", thoi_han: null }]
        : data.blocks;
    pasteBlocksAt(host, items);
  };

  /** Xuất biên bản: có thay đổi chưa lưu thì lưu trước để bản tải về đúng như đang thấy. */
  const exportAs = async (format: "docx" | "pdf") => {
    setExporting(format);
    try {
      if (dirtyRef.current && data?.can_edit) await saveMutation.mutateAsync(cur.current);
      await meetingMinutesService.exportEditor(meetingId, format);
    } catch (err) {
      messageApi.error(errText(err, "Không xuất được biên bản."));
    } finally {
      setExporting(null);
    }
  };

  const mergeNext = (id: string) => {
    const list = cur.current.blocks ?? [];
    const i = list.findIndex((x) => x.id === id);
    const next = list[i + 1];
    if (i < 0 || !next || next.loai === "bang" || list[i].loai === "bang") return false;
    return mergePrev(next.id);
  };

  const moveBlock = (id: string, delta: number) => {
    const list = cur.current.blocks ?? [];
    const i = list.findIndex((x) => x.id === id);
    const to = i + delta;
    if (i < 0 || to < 0 || to >= list.length) return;
    const el = document.getElementById(`blk-${id}`);
    const pos = el ? caretPos(el) : 0;
    update((prev) => {
      const next = [...prev];
      const [item] = next.splice(i, 1);
      next.splice(to, 0, item);
      return next;
    });
    setFocus({ id, pos });
  };

  const setStyle = (id: string | null, loai: LoaiDoan) => {
    const b = cur.current.blocks?.find((x) => x.id === id);
    if (!b || b.loai === "bang" || b.loai === loai) return;
    const el = document.getElementById(`blk-${b.id}`);
    const pos = el ? caretPos(el) : 0;
    update((prev) =>
      prev.map((x) =>
        x.id === b.id
          ? loai === "noi_dung"
            ? { ...x, loai }
            : { ...x, loai, assignees: [], cong_viec: "", thoi_han: null }
          : x,
      ),
    );
    setFocus({ id: b.id, pos });
  };

  /** Giao việc: thả tên / chọn người vào một đoạn. Đoạn đó nằm trong các đoạn đang chọn (bôi đen nhiều đoạn
   * hoặc Ctrl+chọn) thì giao luôn cho mọi đoạn nội dung trong vùng chọn. */
  const assignTo = (blockId: string, userId: number) => {
    const person = data?.people.find((p) => p.user_id === userId);
    if (!person) return;
    const list = cur.current.blocks ?? [];
    const okBlock = (id: string) => {
      const b = list.find((x) => x.id === id);
      return Boolean(b && b.loai === "noi_dung" && (id === blockId || !/^(I|II)\./.test(b.section ?? "")));
    };
    const ids = new Set((pickedIds.includes(blockId) ? pickedIds : [blockId]).filter(okBlock));
    if (!ids.size) return;
    update((prev) => prev.map((b) => (ids.has(b.id) ? withPerson(b, person) : b)));
    if (pickedIds.length) setPicked([]);
    if (ids.size > 1) messageApi.success(`Đã giao việc cho ${person.ho_va_ten} ở ${ids.size} đoạn`);
  };
  /** Bôi đen nhiều đoạn rồi bấm nút giao việc: giữ các đoạn đó lại (ô chọn người sẽ lấy mất vùng bôi đen). */
  const armAssign = () => {
    if (pickedIds.length) return;
    const ids = nativeHosts()
      .map((h) => h.el.id)
      .filter((x) => x.startsWith("blk-"))
      .map((x) => x.slice(4));
    if (ids.length > 1) setPicked(ids);
  };

  /** Định dạng chữ đang chọn trong đoạn đang gõ (đậm, nghiêng, màu...). */
  const format = (
    cmd: "bold" | "italic" | "underline" | "foreColor" | "hiliteColor" | "fontName" | "removeFormat",
    value?: string,
  ) => {
    setPop(null);
    const css = cmd === "foreColor" || cmd === "hiliteColor" || cmd === "fontName" ? "true" : "false";
    if (cmd === "fontName" && value) setCurFont(value);
    const cells = cellTargets();
    if (!cells.length && soloHost()) {
      document.execCommand("styleWithCSS", false, css);
      document.execCommand(cmd, false, value);
      return;
    }
    // Chọn nhiều đoạn (Ctrl+A...) hoặc nhiều ô bảng: định dạng từng ô, gộp thành một bước Ctrl+Z
    const whole = (el: HTMLElement) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      return { el, range: r };
    };
    const hosts = [...hostsInSelection(), ...cells.map(whole)];
    const sel = window.getSelection();
    if (!hosts.length || !sel) return;
    const hadRange = sel.rangeCount > 0 && !sel.isCollapsed;
    const restoreSel = rememberSelection();
    const pick = (h: (typeof hosts)[number]) => {
      h.el.focus({ preventScroll: true });
      sel.removeAllRanges();
      sel.addRange(h.range);
    };
    let targets = hosts;
    if (cmd === "bold" || cmd === "italic" || cmd === "underline") {
      // Như Word: cả vùng đã đậm thì bỏ đậm, còn chỗ nào chưa đậm thì đậm hết
      const on = hosts.map((h) => {
        pick(h);
        return document.queryCommandState(cmd);
      });
      targets = on.every(Boolean) ? hosts : hosts.filter((_, i) => !on[i]);
    }
    const own = !batchKey.current;
    if (own) batchKey.current = `batch:${Date.now()}`;
    targets.forEach((h) => {
      pick(h);
      document.execCommand("styleWithCSS", false, css);
      document.execCommand(cmd, false, value);
    });
    if (own) batchKey.current = null;
    (document.activeElement as HTMLElement | null)?.blur();
    if (hadRange) restoreSel();
    else sel.removeAllRanges(); // đang chọn ô bảng: giữ ô được tô, bỏ bôi đen chữ
  };

  /** Xoá định dạng như Word: đặt con trỏ thì đưa cả đoạn về như ban đầu (bỏ đậm, màu, phông, gạch đầu
   * dòng, căn lề, thụt lề); bôi đen thì bỏ định dạng chữ đã chọn và đưa các đoạn đó về mặc định. */
  const clearFormat = () => {
    setPop(null);
    // Ô bảng: cả ô về chữ thường, bỏ căn lề (bôi đen một phần trong ô thì chỉ bỏ định dạng phần đó)
    const cells = cellTargets();
    const solo0 = soloHost();
    const soloCell = !cells.length && solo0?.classList.contains("me-cell") ? solo0 : null;
    if (soloCell) {
      const s0 = window.getSelection();
      const picked = s0?.rangeCount && !s0.isCollapsed ? htmlToText(fragHtml(s0.getRangeAt(0))).trim() : "";
      if (picked && picked !== htmlToText(soloCell.innerHTML).trim()) {
        format("removeFormat");
        return;
      }
      patchCellEls([soloCell], (c) => ({ ...c, h: null, a: null }));
      return;
    }
    const ownBatch = !batchKey.current;
    if (cells.length) {
      if (ownBatch) batchKey.current = `batch:${Date.now()}`;
      patchCellEls(cells, (c) => ({ ...c, h: null, a: null }));
      if (!hostsInSelection().length) {
        if (ownBatch) batchKey.current = null;
        return;
      }
    }
    const sel = window.getSelection();
    const focused = soloHost();
    const hosts = focused ? [{ el: focused, range: sel?.rangeCount ? sel.getRangeAt(0) : null }] : hostsInSelection();
    if (!hosts.length) return;
    if (!batchKey.current) batchKey.current = `batch:${Date.now()}`;
    const wholeIds = new Set<string>(); // ô đưa hẳn về chữ thường
    const partial: typeof hosts = [];
    hosts.forEach((h) => {
      const all = htmlToText(h.el.innerHTML).trim();
      const picked = h.range && !h.range.collapsed ? htmlToText(fragHtml(h.range)).trim() : "";
      if (!picked || picked === all) wholeIds.add(h.el.id);
      else partial.push(h);
    });
    if (partial.length) {
      if (focused) format("removeFormat");
      else {
        const restoreSel = rememberSelection();
        partial.forEach((h) => {
          h.el.focus({ preventScroll: true });
          sel?.removeAllRanges();
          if (h.range) sel?.addRange(h.range);
          document.execCommand("removeFormat");
        });
        (document.activeElement as HTMLElement | null)?.blur();
        restoreSel();
      }
    }
    const pos = focused ? caretPos(focused) : 0;
    const ids = new Set(hosts.map((h) => h.el.id).filter((x) => x.startsWith("blk-")).map((x) => x.slice(4)));
    const metaKeys = hosts.map((h) => h.el.id).filter((x) => x.startsWith("meta-")).map((x) => x.slice(5) as MetaKey);
    record("");
    if (ids.size)
      setBlocks((prev) =>
        prev &&
        prev.map((b) =>
          ids.has(b.id)
            ? {
                ...b,
                list: null,
                indent: null,
                align: null,
                ...(wholeIds.has(`blk-${b.id}`) ? { html: textToHtml(b.text) } : {}),
              }
            : b,
        ),
      );
    if (metaKeys.length)
      setMeta((prev) => {
        if (!prev) return prev;
        const align = { ...prev.align };
        const html = { ...prev.html };
        metaKeys.forEach((k) => {
          delete align[k];
          if (wholeIds.has(`meta-${k}`)) delete html[k];
        });
        return { ...prev, align, html };
      });
    batchKey.current = null;
    setDirty(true);
    if (focused) setFocus({ id: "", pos, el: focused.id });
  };

  /** Đang bôi đen qua nhiều đoạn: xoá phần đã chọn (Delete, Backspace, cắt) hoặc thay bằng chữ gõ/dán vào. */
  const deleteSelection = (insert = "", given?: ReturnType<typeof hostsInSelection>) => {
    const hosts = given ?? hostsInSelection();
    if (!hosts.length) return false;
    // Các đoạn chọn bằng Ctrl (rời nhau): Delete xoá hẳn các đoạn đó; gõ/dán thì đoạn đầu thành chữ mới
    if (pickedIds.length && hosts.every((h) => pickedIds.includes(h.el.id.slice(4)))) {
      const ids = new Set(hosts.map((h) => h.el.id.slice(4)));
      const list = cur.current.blocks ?? [];
      const firstId = hosts[0].el.id.slice(4);
      const ins = textToHtml(insert);
      record("");
      let to: { el: string; pos: number } | null = null;
      if (insert) {
        setBlocks((prev) => prev && prev.flatMap((b) => (b.id === firstId ? [{ ...b, html: ins, text: htmlToText(ins) }] : ids.has(b.id) ? [] : [b])));
        to = { el: `blk-${firstId}`, pos: htmlToText(ins).length };
      } else {
        const fi = list.findIndex((b) => b.id === firstId);
        const before = list.slice(0, fi).reverse().find((b) => !ids.has(b.id) && b.loai !== "bang");
        setBlocks((prev) => prev && prev.filter((b) => !ids.has(b.id)));
        if (before) to = { el: `blk-${before.id}`, pos: before.text.length };
      }
      setPicked([]);
      setDirty(true);
      if (to) setFocus({ id: "", ...to });
      return true;
    }
    const piece = (h: (typeof hosts)[number], which: "head" | "tail") => {
      const r = document.createRange();
      r.selectNodeContents(h.el);
      if (which === "head") r.setEnd(h.range.startContainer, h.range.startOffset);
      else r.setStart(h.range.endContainer, h.range.endOffset);
      return fragHtml(r);
    };
    const ins = textToHtml(insert);
    const blk = hosts.filter((h) => h.el.id.startsWith("blk-"));
    const metaHosts = hosts.filter((h) => h.el.id.startsWith("meta-"));
    let target: { el: string; pos: number } | null = null;
    record("");
    if (blk.length) {
      const list = cur.current.blocks ?? [];
      const first = blk[0];
      const last = blk[blk.length - 1];
      const fi = list.findIndex((b) => `blk-${b.id}` === first.el.id);
      const li = list.findIndex((b) => `blk-${b.id}` === last.el.id);
      const head = piece(first, "head");
      const html = head + ins + piece(last, "tail");
      setBlocks(
        (prev) =>
          prev &&
          prev.flatMap((b, i) =>
            i === fi ? [{ ...b, html, text: htmlToText(html) }] : i > fi && i <= li ? [] : [b],
          ),
      );
      target = { el: first.el.id, pos: htmlToText(head + ins).length };
    }
    if (metaHosts.length) {
      const upd: Record<string, string> = {};
      metaHosts.forEach((h, n) => {
        const add = !blk.length && n === 0 ? ins : "";
        upd[h.el.id.slice(5)] = piece(h, "head") + add + piece(h, "tail");
        if (!target && n === 0) target = { el: h.el.id, pos: htmlToText(piece(h, "head") + add).length };
      });
      setMeta(
        (prev) =>
          prev && {
            ...prev,
            ...Object.fromEntries(Object.entries(upd).map(([k, h]) => [k, htmlToText(h).trim()])),
            html: { ...prev.html, ...upd },
          },
      );
    }
    setDirty(true);
    if (target) setFocus({ id: "", ...(target as { el: string; pos: number }) });
    return true;
  };

  /** Căn lề các đoạn đang chọn (hoặc đoạn đang gõ). */
  /** Gạch đầu dòng cho đoạn đang gõ hoặc các đoạn đang chọn; bấm lại thì bỏ (như Word). */
  const applyList = (mark: KieuDauDong) => {
    setPop(null);
    const focused = soloHost();
    const els = focused ? [focused] : hostsInSelection().map((h) => h.el);
    const ids = new Set(els.filter((e) => e.id.startsWith("blk-")).map((e) => e.id.slice(4)));
    const targets = (cur.current.blocks ?? []).filter((b) => ids.has(b.id) && b.loai !== "bang");
    if (!targets.length) return;
    const off = targets.every((b) => b.list === mark);
    const tids = new Set(targets.map((b) => b.id));
    record("");
    setBlocks((prev) => prev && prev.map((b) => (tids.has(b.id) ? { ...b, list: off ? null : mark } : b)));
    setDirty(true);
    setListMark(mark);
  };
  const removeList = () => {
    setPop(null);
    const focused = soloHost();
    const els = focused ? [focused] : hostsInSelection().map((h) => h.el);
    const ids = new Set(els.filter((e) => e.id.startsWith("blk-")).map((e) => e.id.slice(4)));
    if (!(cur.current.blocks ?? []).some((b) => ids.has(b.id) && b.list)) return;
    record("");
    setBlocks((prev) => prev && prev.map((b) => (ids.has(b.id) ? { ...b, list: null } : b)));
    setDirty(true);
  };

  const applyAlign = (a: CanLe) => {
    const cells = cellTargets();
    const solo = soloHost();
    const cellEls = cells.length ? cells : solo?.classList.contains("me-cell") ? [solo] : [];
    const els = cells.length ? hostsInSelection().map((h) => h.el) : solo?.classList.contains("me-rich") ? [solo] : solo ? [] : hostsInSelection().map((h) => h.el);
    if (!els.length && !cellEls.length) return;
    const own = !batchKey.current;
    if (own) batchKey.current = `batch:${Date.now()}`;
    if (cellEls.length) patchCellEls(cellEls, (c) => ({ ...c, a }));
    if (!els.length) {
      if (own) batchKey.current = null;
      setCurAlign(a);
      return;
    }
    const ids = new Set(els.filter((e) => e.id.startsWith("blk-")).map((e) => e.id.slice(4)));
    const metaKeys = els.filter((e) => e.id.startsWith("meta-")).map((e) => e.id.slice(5) as MetaKey);
    record("");
    if (ids.size) setBlocks((prev) => prev && prev.map((b) => (ids.has(b.id) ? { ...b, align: a } : b)));
    if (metaKeys.length)
      setMeta((prev) => prev && { ...prev, align: { ...prev.align, ...Object.fromEntries(metaKeys.map((k) => [k, a])) } });
    if (own) batchKey.current = null;
    setDirty(true);
    setCurAlign(a);
  };

  /** Ctrl+A: chọn cả tờ biên bản, không dính thanh công cụ, danh sách người... */
  const selectAll = () => {
    const paperEl = document.querySelector(".me-paper");
    const sel = window.getSelection();
    if (!paperEl || !sel) return;
    (document.activeElement as HTMLElement | null)?.blur();
    const r = document.createRange();
    r.selectNodeContents(paperEl);
    sel.removeAllRanges();
    sel.addRange(r);
  };

  // Phím tắt như Word
  const keys = useRef({ save, undo, redo, format, clearFormat, clearCellText, deleteSelection, buildClip, pasteClip, applyAlign, applyList, listMark, selectAll, moveBlock, setStyle, setPicked, canSave: false, activeId });
  keys.current = {
    setPicked,
    save,
    undo,
    redo,
    format,
    clearFormat,
    clearCellText,
    deleteSelection,
    buildClip,
    pasteClip,
    applyAlign,
    applyList,
    listMark,
    selectAll,
    moveBlock,
    setStyle,
    canSave: Boolean(data?.can_edit && dirty && blocks && !saveMutation.isPending),
    activeId,
  };
  const onKey = useCallback((e: globalThis.KeyboardEvent) => {
    const k = keys.current;
    const inRich = Boolean((e.target as HTMLElement | null)?.closest?.(".me-rich"));
    const tgt = e.target as HTMLElement | null;
    // Đang bôi đen qua nhiều đoạn (không ô nào đang gõ): xoá, gõ đè, cắt như Word
    if (
      (e.key === "Delete" || e.key === "Backspace") &&
      !e.ctrlKey &&
      !e.metaKey &&
      !tgt?.closest?.(".me-rich, .me-cell, input, textarea") &&
      document.querySelector(".me-paper .is-csel")
    ) {
      e.preventDefault();
      k.clearCellText();
      return;
    }
    // Đang tô chọn ô bảng: Ctrl+C / Ctrl+X chép khối ô
    if ((e.ctrlKey || e.metaKey) && (e.code === "KeyC" || e.code === "KeyX") && document.querySelector(".me-paper .is-csel") && !tgt?.closest?.(".me-rich, .me-cell, input, textarea")) {
      e.preventDefault();
      document.execCommand("copy");
      if (e.code === "KeyX") k.clearCellText();
      return;
    }
    // Đang chọn rời bằng Ctrl: Esc bỏ chọn, Enter không làm gì, Ctrl+C / Ctrl+X chép các đoạn đó
    if (pickedIds.length && !tgt?.closest?.(".me-rich, .me-cell, input, textarea")) {
      if (e.key === "Escape" || (e.key === "Enter" && !e.ctrlKey && !e.metaKey)) {
        e.preventDefault();
        if (e.key === "Escape") k.setPicked([]);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.code === "KeyC" || e.code === "KeyX")) {
        e.preventDefault();
        document.execCommand("copy");
        if (e.code === "KeyX") k.deleteSelection("");
        return;
      }
    }
    const selHosts = tgt?.matches?.("input, textarea") || tgt?.closest?.(".me-cell") ? 0 : hostsInSelection().length;
    if (selHosts > 1 || (!inRich && selHosts > 0)) {
      const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
      if (plain && (e.key === "Backspace" || e.key === "Delete" || e.key === "Enter")) {
        e.preventDefault();
        k.deleteSelection("");
        return;
      }
      if (plain && e.key.length === 1) {
        e.preventDefault();
        k.deleteSelection(e.key);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyX") {
        e.preventDefault();
        document.execCommand("copy");
        k.deleteSelection("");
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyV") {
        // Không ô nào đang gõ thì trình duyệt không cho dán: hứng chữ dán bằng một ô ẩn rồi thay vùng đã chọn
        const saved = hostsInSelection();
        const ta = document.createElement("textarea");
        ta.setAttribute("aria-hidden", "true");
        ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;";
        document.body.appendChild(ta);
        ta.focus({ preventScroll: true });
        ta.addEventListener(
          "paste",
          (pe) => {
            pe.preventDefault();
            ta.remove();
            k.deleteSelection(pe.clipboardData?.getData("text/plain") ?? "", saved);
          },
          { once: true },
        );
        window.setTimeout(() => ta.remove(), 1500);
        return;
      }
    }
    // Mũi tên đi qua các đoạn như một văn bản liền (mỗi đoạn là một ô gõ riêng)
    if (inRich && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key.startsWith("Arrow")) {
      if (moveAcross(tgt!.closest(".me-rich") as HTMLElement, e.key)) e.preventDefault();
      return;
    }
    if (inRich && (e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === "Home" || e.key === "End")) {
      const all = Array.from(document.querySelectorAll<HTMLElement>(".me-paper .me-rich"));
      const el = e.key === "Home" ? all[0] : all[all.length - 1];
      if (el) {
        e.preventDefault();
        placeCaret(el, e.key === "Home" ? 0 : htmlToText(el.innerHTML).length);
        el.scrollIntoView({ block: "nearest" });
      }
      return;
    }
    if (e.altKey && e.shiftKey && !e.ctrlKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      if (inRich && k.activeId) {
        e.preventDefault();
        k.moveBlock(k.activeId, e.key === "ArrowUp" ? -1 : 1);
      }
      return;
    }
    if (!(e.ctrlKey || e.metaKey)) return;
    const code = e.code;
    if (e.altKey) {
      const style = { Digit1: "tieu_de", Digit2: "noi_dung", Digit3: "ky_thuat" }[code] as LoaiDoan | undefined;
      if (style && inRich) {
        e.preventDefault();
        k.setStyle(k.activeId, style);
      }
      return;
    }
    const target = e.target as HTMLElement | null;
    // Đang chọn chữ trên tờ biên bản (Ctrl+A, kéo chuột qua nhiều đoạn) cũng định dạng được
    const inDoc = inRich || Boolean(tgt?.closest?.(".me-cell")) || hostsInSelection().length > 0 || cellTargets().length > 0;
    if (code === "KeyA") {
      // Ô nhập khác (tên công việc, ô tìm người...) giữ Ctrl+A bình thường
      if (target?.matches?.("input, textarea") || target?.closest?.(".me-cell")) return;
      e.preventDefault();
      k.selectAll();
      return;
    }
    if (code === "KeyL" && e.shiftKey) {
      if (inDoc) {
        e.preventDefault();
        k.applyList(k.listMark);
      }
      return;
    }
    if (ALIGN_KEYS[code] && !e.shiftKey) {
      if (inDoc) {
        e.preventDefault(); // Ctrl+R tải lại trang, Ctrl+L thanh địa chỉ...: trong biên bản dùng để căn lề như Word
        k.applyAlign(ALIGN_KEYS[code]);
      }
      return;
    }
    if (code === "KeyS") {
      e.preventDefault(); // không mở hộp thoại lưu trang của trình duyệt
      if (k.canSave) k.save();
      return;
    }
    // Ctrl+U của trình duyệt là xem mã nguồn, Ctrl+B/I tự định dạng theo kiểu riêng: tự làm hết
    if (code === "KeyB" || code === "KeyI" || code === "KeyU") {
      e.preventDefault();
      if (inDoc) k.format(code === "KeyB" ? "bold" : code === "KeyI" ? "italic" : "underline");
      return;
    }
    if (code === "Space" && inDoc) {
      e.preventDefault();
      k.clearFormat();
      return;
    }
    if (code === "KeyZ" && !e.shiftKey) {
      e.preventDefault();
      k.undo();
    } else if (code === "KeyY" || (code === "KeyZ" && e.shiftKey)) {
      e.preventDefault();
      k.redo();
    }
  }, []);
  useEffect(() => {
    if (!data?.can_edit) return;
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [data?.can_edit, onKey]);

  const confirmImport = () => {
    const run = () => importMutation.mutateAsync("ai").then(() => undefined);
    if (!blocks?.length) {
      run();
      return;
    }
    modal.confirm({
      title: "Tạo lại biên bản bằng AI?",
      width: 500,
      icon: <RobotOutlined style={{ color: "#AD171C" }} />,
      content: (
        <div className="me-regen">
          <p>
            AI sẽ soạn lại biên bản từ <b>toàn bộ lượt nói đã ghi âm</b> của cuộc họp, thường mất khoảng một phút, họp dài có thể vài phút.
          </p>
          <p>Bản đang soạn sẽ bị thay hoàn toàn, gồm:</p>
          <ul>
            <li>chữ đã sửa và định dạng (đậm, màu, căn lề…)</li>
            <li>người được giao việc, tên công việc, thời hạn</li>
            <li>phần đầu, phần cuối (số hiệu, chữ ký, nơi nhận…) về lại mặc định</li>
          </ul>
          <p>Sau khi tạo lại không thể dùng Ctrl+Z để lấy lại bản cũ.</p>
          <p className="me-regen__when">
            Nên dùng khi cuộc họp có thêm lượt nói sau lần tạo trước, hoặc bản hiện tại sai nhiều và muốn soạn lại từ đầu.
          </p>
        </div>
      ),
      okText: "Tạo lại biên bản",
      okButtonProps: { danger: true },
      cancelText: "Giữ bản đang soạn",
      onOk: run,
    });
  };

  // ---- Ý kiến thành viên (mục Ý kiến) tự đưa vào biên bản; bỏ tích thì gỡ ra, tích lại thì đưa vào lại
  const opinionText = (o: Opinion) => {
    const person = data?.people.find((p) => p.user_id === o.user_id);
    const role = person?.roles.includes("CHU_TRI") ? "Chủ trì" : person?.roles.includes("THU_KY") ? "Thư ký" : "Thành viên";
    const name = o.user?.ho_va_ten ?? person?.ho_va_ten ?? `#${o.user_id}`;
    return `${role} ${name}: ${o.noi_dung.trim().replace(/\s+/g, " ")}`;
  };
  const withOpinion = (list: MinutesBlock[], o: Opinion): MinutesBlock[] => {
    if (list.some((b) => b.y_kien_id === o.id)) return list;
    const id = newId(list);
    const fresh: MinutesBlock = {
      id,
      loai: "noi_dung",
      section: null,
      trong_ket_luan: false,
      text: opinionText(o),
      assignees: [],
      cong_viec: "",
      thoi_han: null,
      y_kien_id: o.id,
    };
    // Sau đoạn ý kiến cuối cùng; chưa có thì cuối tiểu mục "Ý kiến…" của phần nội dung; không có tiểu mục
    // đó thì thêm đề mục "Ý kiến thảo luận" ngay trước phần Kết luận.
    const next = [...list];
    const lastOp = next.map((b) => b.y_kien_id != null).lastIndexOf(true);
    let at = lastOp >= 0 ? lastOp + 1 : -1;
    const conclusion = next.findIndex((b) => b.trong_ket_luan);
    const end = conclusion >= 0 ? conclusion : next.length;
    if (at < 0) {
      const head = next.findIndex((b, i) => i < end && b.loai === "tieu_de" && /ý\s*kiến/i.test(b.text));
      if (head >= 0) {
        at = head + 1;
        while (at < end && next[at].loai !== "tieu_de") at += 1;
      } else {
        const ref = next[Math.max(0, end - 1)];
        next.splice(end, 0, {
          ...fresh,
          id: `${id}h`,
          loai: "tieu_de",
          text: "Ý kiến thảo luận:",
          section: ref?.section ?? null,
          y_kien_id: null,
        });
        at = end + 1;
      }
    }
    const sec = next[Math.max(0, at - 1)]?.section ?? null;
    next.splice(at, 0, { ...fresh, section: sec });
    return next;
  };
  const opinionsDone = useRef(false);
  useEffect(() => {
    // Mở trang: ý kiến mới (chưa từng đưa vào) tự vào biên bản, không cần kéo tay
    if (!data?.can_edit || !blocks || !meta || !opinions || opinionsDone.current) return;
    opinionsDone.current = true;
    const seen = new Set(meta.y_kien_da_dua ?? []);
    const fresh = opinions.filter((o) => !seen.has(o.id) && !blocks.some((b) => b.y_kien_id === o.id));
    if (!fresh.length) return;
    update((prev) => fresh.reduce(withOpinion, prev));
    setMeta((m) => (m ? { ...m, y_kien_da_dua: [...new Set([...(m.y_kien_da_dua ?? []), ...fresh.map((o) => o.id)])] } : m));
    messageApi.info(`Đã đưa ${fresh.length} ý kiến thành viên vào biên bản. Bỏ tích ở cột bên phải nếu không cần.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.can_edit, Boolean(blocks), Boolean(meta), opinions]);
  // Có ý kiến gửi thêm trong lúc đang soạn: lần tới mở trang sẽ tự đưa vào; muốn ngay thì tích ở cột bên phải
  const toggleOpinion = (o: Opinion, on: boolean) => {
    if (on) {
      update((prev) => withOpinion(prev, o));
      setMeta((m) => (m ? { ...m, y_kien_da_dua: [...new Set([...(m.y_kien_da_dua ?? []), o.id])] } : m));
    } else update((prev) => prev.filter((b) => b.y_kien_id !== o.id));
  };

  const stats = useMemo(() => {
    const list = blocks ?? [];
    const tasks = list.filter((b) => b.loai === "noi_dung" && b.assignees.length > 0);
    const candidates = list.filter((b) => b.loai === "noi_dung" && b.trong_ket_luan);
    const hints = list.reduce((n, b) => n + b.assignees.filter((a) => a.goi_y).length, 0);
    const problems = tasks.filter((b) => taskProblem(b)).length;
    return { tasks: tasks.length, candidates: candidates.length, hints, problems };
  }, [blocks]);

  // Mục lục: đầu biên bản, các đề mục, phần chữ ký. Chỉ dựng lại khi đề mục đổi (không phải mỗi lần gõ).
  const navSig = (blocks ?? [])
    .filter((b) => b.loai === "tieu_de" && b.text.trim())
    .map((b) => `${b.id}\u0001${b.text.trim()}`)
    .join("\u0002");
  const navItems = useMemo<NavItem[]>(() => {
    if (!blocks) return [];
    const heads = navSig
      ? navSig.split("\u0002").map((row) => {
          const [id, text] = row.split("\u0001");
          return { target: `blk-${id}`, text: text.replace(/:\s*$/, ""), level: headingLevel(text) };
        })
      : [];
    return [{ target: "me-nav-head", text: "Đầu biên bản", level: 0 }, ...heads, { target: "me-nav-foot", text: "Chữ ký, nơi nhận", level: 0 }];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navSig, Boolean(blocks)]);

  // Sáng mục đang xem khi cuộn, như Word
  useEffect(() => {
    if (!navItems.length) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        let current = navItems[0].target;
        for (const it of navItems) {
          const el = document.getElementById(it.target);
          if (el && el.getBoundingClientRect().top <= 140) current = it.target;
        }
        setNavActive(current);
      });
    };
    window.addEventListener("scroll", onScroll, true);
    onScroll();
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      cancelAnimationFrame(raf);
    };
  }, [navItems]);

  const goTo = (target: string) => {
    document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "start" });
    setNavActive(target);
    setNavOpen(false);
  };

  if (isLoading) return <Skeleton active />;
  if (error || !data) {
    return (
      <Result
        status="403"
        title="Không mở được trang Soạn biên bản"
        subTitle={errText(error, "Trang này dành cho Chủ trì và Thư ký của cuộc họp.")}
        extra={<Link to={ROUTES.MEETING_DETAIL(meetingId, "minutes")}>Quay lại cuộc họp</Link>}
      />
    );
  }

  const info = data.meeting_info;
  const editable = data.can_edit;
  const comments = data.comments ?? [];
  const canComment = Boolean(data.can_comment);
  // Cột ghi chú: Chủ trì đang duyệt hoặc còn ghi chú chưa sửa thì mở sẵn; còn lại theo nút trên thanh công cụ
  const cmtOn = showCmt ?? (Boolean(data.can_review) || openComments > 0);
  const cmtByBlock = new Map<string, number>();
  comments.forEach((c) => !c.da_xu_ly && cmtByBlock.set(c.block_id, (cmtByBlock.get(c.block_id) ?? 0) + 1));
  const activeCmtBlock = comments.find((c) => c.id === activeCmt)?.block_id ?? draft?.blockId ?? null;
  const shown = (blocks ?? []).map((b, i) => ({ b, i }));
  const activeBlock = blocks?.find((b) => b.id === activeId) ?? null;
  // Định dạng chữ dùng được ở mọi ô gõ (đoạn nội dung và phần đầu, phần cuối); kiểu đoạn chỉ cho đoạn nội dung.
  const canStyle = Boolean(activeBlock && activeBlock.loai !== "bang");
  const canFormat = canStyle || multi || cellFocus || cselOn || Boolean(activeId?.startsWith("meta:"));
  const canList = canStyle || multi;
  const rulerValue = canStyle && activeBlock ? (activeBlock.indent ?? DEFAULT_INDENT[activeBlock.loai]) : null;
  const setIndent = (v: ThutLe) => {
    if (!activeBlock) return;
    const id = activeBlock.id;
    update((prev) => prev.map((b) => (b.id === id ? { ...b, indent: v } : b)), `indent:${id}:${dragSeq.current}`);
  };
  const paper: PaperProps | null = meta ? { meta, editable, set: setMetaField, onFocusField: setActiveId } : null;
  const styleLabel = STYLES.find((s) => s.loai === activeBlock?.loai)?.label ?? "Kiểu đoạn";

  const moreMenu = {
    items: [
      {
        key: "ai",
        icon: <RobotOutlined />,
        label: "Tạo lại biên bản",
        disabled: !data.ai_enabled || importMutation.isPending,
      },
    ],
    onClick: ({ key }: { key: string }) => key === "ai" && confirmImport(),
  };

  return (
    <div className="me-page">
      <div className="me-top">
        <Link to={ROUTES.MEETING_DETAIL(meetingId, "minutes")} className="me-back">
          <ArrowLeftOutlined /> Quay lại cuộc họp
        </Link>
        <div className="me-top__title">
          <Title level={4} style={{ margin: 0 }} ellipsis={{ tooltip: info.tieu_de }}>
            Soạn biên bản: {info.tieu_de}
          </Title>
        </div>
      </div>

      {data.can_review ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 10 }}
          message="Thư ký đã gửi biên bản, chờ bạn duyệt"
          description="Đọc biên bản, đoạn nào cần sửa thì bấm biểu tượng ghi chú ở lề phải của đoạn (bôi đen chữ trước để trích dẫn). Xong thì bấm Duyệt hoặc Trả lại ở thanh công cụ."
        />
      ) : (
        !editable &&
        data.minutes_status &&
        data.minutes_status !== "DU_THAO" && (
          <Alert
            type="info"
            showIcon
            message={
              data.minutes_status === "CHO_DUYET"
                ? "Biên bản đang chờ Chủ trì duyệt nên chỉ xem được."
                : "Biên bản đã công bố nên chỉ xem được."
            }
            style={{ marginBottom: 10 }}
          />
        )
      )}
      {editable && openComments > 0 && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 10 }}
          message={`Chủ trì để lại ${openComments} ghi chú cần sửa`}
          description="Các ghi chú nằm ở cột bên phải, ngang đoạn cần sửa. Sửa xong bấm ✓ trên ghi chú để đánh dấu đã sửa, rồi Gửi duyệt lại."
        />
      )}

      {!blocks || !meta ? (
        <Card>
          <Empty
            description={
              editable
                ? data.ai_enabled
                  ? "Chưa có biên bản để soạn. Nạp biên bản AI soạn từ các lượt nói đã ghi âm."
                  : "Chưa có biên bản để soạn. Tích hợp AI Meeting đang tắt."
                : "Thư ký chưa nạp biên bản."
            }
          >
            {editable && (
              <Button
                type="primary"
                icon={<RobotOutlined />}
                disabled={!data.ai_enabled}
                loading={importMutation.isPending}
                onClick={confirmImport}
              >
                Tạo biên bản bằng AI
              </Button>
            )}
          </Empty>
          {importMutation.isPending && (
            <Paragraph type="secondary" style={{ textAlign: "center", marginTop: 8 }}>
              AI đang soạn biên bản từ các lượt nói, thường mất khoảng một phút, họp dài có thể vài phút.
            </Paragraph>
          )}
        </Card>
      ) : (
        <>
          <div className="me-tb" role="toolbar" aria-label="Thanh công cụ soạn thảo" ref={tbRef}>
            {editable && (
              <>
                <div className="me-tb__group">
                  <Popover
                    open={pop === "style"}
                    onOpenChange={(o) => setPop(o && canStyle ? "style" : null)}
                    trigger="click"
                    placement="bottomLeft"
                    arrow={false}
                    content={
                      <div className="me-styles" onMouseDown={(e) => e.preventDefault()}>
                        {STYLES.map((s) => (
                          <button
                            key={s.loai}
                            type="button"
                            className={`me-styles__item me-styles__item--${s.loai}${activeBlock?.loai === s.loai ? " is-active" : ""}`}
                            onClick={() => {
                              setStyle(activeId, s.loai);
                              setPop(null);
                            }}
                          >
                            <span>{s.label}</span>
                            <kbd>{s.keys}</kbd>
                          </button>
                        ))}
                      </div>
                    }
                  >
                    <button
                      type="button"
                      className="me-tb__select"
                      disabled={!canStyle}
                      onMouseDown={(e) => e.preventDefault()}
                      aria-label="Kiểu đoạn"
                    >
                      <span>{styleLabel}</span>
                      <CaretDownOutlined />
                    </button>
                  </Popover>
                </div>

                <div className="me-tb__group">
                  <Popover
                    open={pop === "font"}
                    onOpenChange={(o) => setPop(o && canFormat ? "font" : null)}
                    trigger="click"
                    placement="bottomLeft"
                    arrow={false}
                    content={
                      <div className="me-styles" onMouseDown={(e) => e.preventDefault()}>
                        {FONTS.map((f) => (
                          <button
                            key={f}
                            type="button"
                            className={`me-styles__item${curFont === f ? " is-active" : ""}`}
                            style={{ fontFamily: f }}
                            onClick={() => format("fontName", f)}
                          >
                            <span>{f}</span>
                            {f === FONTS[0] && <kbd>mặc định</kbd>}
                          </button>
                        ))}
                      </div>
                    }
                  >
                    <button
                      type="button"
                      className="me-tb__select me-tb__font"
                      disabled={!canFormat}
                      onMouseDown={(e) => e.preventDefault()}
                      aria-label="Phông chữ"
                      style={{ fontFamily: canFormat ? curFont : undefined }}
                    >
                      <span>{canFormat ? curFont : "Phông chữ"}</span>
                      <CaretDownOutlined />
                    </button>
                  </Popover>
                </div>

                <div className="me-tb__group">
                  <TbBtn title="In đậm" keys="Ctrl+B" active={canFormat && marks.bold} disabled={!canFormat} onClick={() => format("bold")}>
                    <BoldOutlined />
                  </TbBtn>
                  <TbBtn title="In nghiêng" keys="Ctrl+I" active={canFormat && marks.italic} disabled={!canFormat} onClick={() => format("italic")}>
                    <ItalicOutlined />
                  </TbBtn>
                  <TbBtn title="Gạch chân" keys="Ctrl+U" active={canFormat && marks.underline} disabled={!canFormat} onClick={() => format("underline")}>
                    <UnderlineOutlined />
                  </TbBtn>
                </div>

                <div className="me-tb__group">
                  <span className="me-tb__split">
                    <TbBtn title="Màu chữ" disabled={!canFormat} onClick={() => format("foreColor", color)}>
                      <span className="me-tb__swatch-icon">
                        <FontColorsOutlined />
                        <i style={{ background: color }} />
                      </span>
                    </TbBtn>
                    <Popover
                      open={pop === "color"}
                      onOpenChange={(o) => setPop(o && canFormat ? "color" : null)}
                      trigger="click"
                      placement="bottom"
                      arrow={false}
                      content={
                        <Swatches
                          items={COLORS}
                          onPick={(v) => {
                            setColor(v);
                            format("foreColor", v);
                          }}
                        />
                      }
                    >
                      <button
                        type="button"
                        className="me-tb__btn me-tb__caret"
                        disabled={!canFormat}
                        aria-label="Chọn màu chữ"
                        onMouseDown={(e) => e.preventDefault()}
                      >
                        <CaretDownOutlined />
                      </button>
                    </Popover>
                  </span>
                  <span className="me-tb__split">
                    <TbBtn title="Tô sáng" disabled={!canFormat} onClick={() => format("hiliteColor", hilite)}>
                      <span className="me-tb__swatch-icon">
                        <HighlightOutlined />
                        <i style={{ background: hilite }} />
                      </span>
                    </TbBtn>
                    <Popover
                      open={pop === "hilite"}
                      onOpenChange={(o) => setPop(o && canFormat ? "hilite" : null)}
                      trigger="click"
                      placement="bottom"
                      arrow={false}
                      content={
                        <Swatches
                          items={HIGHLIGHTS}
                          onPick={(v) => {
                            setHilite(v);
                            format("hiliteColor", v);
                          }}
                          extra={
                            <button
                              type="button"
                              className="me-swatches__none"
                              onClick={() => format("hiliteColor", "transparent")}
                            >
                              Bỏ tô sáng
                            </button>
                          }
                        />
                      }
                    >
                      <button
                        type="button"
                        className="me-tb__btn me-tb__caret"
                        disabled={!canFormat}
                        aria-label="Chọn màu tô sáng"
                        onMouseDown={(e) => e.preventDefault()}
                      >
                        <CaretDownOutlined />
                      </button>
                    </Popover>
                  </span>
                  <TbBtn title="Xoá định dạng" keys="Ctrl+Space" disabled={!canFormat} onClick={clearFormat}>
                    <ClearOutlined />
                  </TbBtn>
                </div>

                <div className="me-tb__group">
                  {ALIGNS.map((a) => (
                    <TbBtn
                      key={a.v}
                      title={a.label}
                      keys={a.keys}
                      active={canFormat && curAlign === a.v}
                      disabled={!canFormat}
                      onClick={() => applyAlign(a.v)}
                    >
                      {a.icon}
                    </TbBtn>
                  ))}
                  <span className="me-tb__split">
                    <TbBtn
                      title={`Gạch đầu dòng "${LIST_MARKS[listMark]}"`}
                      keys="Ctrl+Shift+L"
                      active={canList && activeBlock?.list === listMark}
                      disabled={!canList}
                      onClick={() => applyList(listMark)}
                    >
                      <span className="me-tb__listicon">
                        <i>{LIST_MARKS[listMark]}</i>
                        <UnorderedListOutlined />
                      </span>
                    </TbBtn>
                    <Popover
                      open={pop === "list"}
                      onOpenChange={(o) => setPop(o && canList ? "list" : null)}
                      trigger="click"
                      placement="bottom"
                      arrow={false}
                      content={
                        <div className="me-styles" onMouseDown={(e) => e.preventDefault()}>
                          {(Object.keys(LIST_MARKS) as KieuDauDong[]).map((m) => (
                            <button
                              key={m}
                              type="button"
                              className={`me-styles__item${activeBlock?.list === m ? " is-active" : ""}`}
                              onClick={() => applyList(m)}
                            >
                              <span>
                                <b className="me-listmark">{LIST_MARKS[m]}</b> {LIST_LABELS[m]}
                              </span>
                            </button>
                          ))}
                          <button type="button" className="me-styles__item" onClick={removeList}>
                            <span>Bỏ gạch đầu dòng</span>
                          </button>
                        </div>
                      }
                    >
                      <button
                        type="button"
                        className="me-tb__btn me-tb__caret"
                        disabled={!canList}
                        aria-label="Chọn kiểu gạch đầu dòng"
                        onMouseDown={(e) => e.preventDefault()}
                      >
                        <CaretDownOutlined />
                      </button>
                    </Popover>
                  </span>
                </div>

                <div className="me-tb__group">
                  <Popover
                    open={pop === "table"}
                    onOpenChange={(o) => setPop(o && activeBlock ? "table" : null)}
                    trigger="click"
                    placement="bottomLeft"
                    arrow={false}
                    content={<TablePicker onPick={insertTable} />}
                  >
                    <Tooltip title="Chèn bảng" mouseEnterDelay={0.35}>
                      <button
                        type="button"
                        className="me-tb__btn"
                        disabled={!activeBlock}
                        aria-label="Chèn bảng"
                        onMouseDown={(e) => e.preventDefault()}
                      >
                        <TableOutlined />
                      </button>
                    </Tooltip>
                  </Popover>
                  {(cellFocus || cselOn || tblMenu || pop === "shade") && (
                    <>
                      <Dropdown
                        trigger={["click"]}
                        // Giữ con trỏ trong ô khi bấm menu: không bị mất ô đang chọn, không vẽ lại giữa chừng làm mất cú bấm
                        popupRender={(m) => <div onMouseDown={(e) => e.preventDefault()}>{m}</div>}
                        onOpenChange={(o) => {
                          if (o) readTableCtx();
                          setTblMenu(o);
                        }}
                        menu={{
                          items: [
                            { key: "row-above", icon: <InsertRowAboveOutlined />, label: "Chèn hàng phía trên" },
                            { key: "row-below", icon: <InsertRowBelowOutlined />, label: "Chèn hàng phía dưới" },
                            { key: "col-left", icon: <InsertRowLeftOutlined />, label: "Chèn cột bên trái" },
                            { key: "col-right", icon: <InsertRowRightOutlined />, label: "Chèn cột bên phải" },
                            { type: "divider" as const },
                            { key: "del-row", icon: <DeleteRowOutlined />, label: "Xoá hàng" },
                            { key: "del-col", icon: <DeleteColumnOutlined />, label: "Xoá cột" },
                            { key: "del-table", icon: <DeleteOutlined />, label: "Xoá bảng", danger: true },
                          ],
                          onClick: ({ key }) => {
                            tableAction(key);
                            setTblMenu(false);
                          },
                        }}
                      >
                        <button
                          type="button"
                          className="me-tb__select me-tb__tbl"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            readTableCtx();
                          }}
                          aria-label="Bảng"
                        >
                          <span>Bảng</span>
                          <CaretDownOutlined />
                        </button>
                      </Dropdown>
                      <span className="me-tb__split">
                        <TbBtn title="Tô nền ô" onClick={() => shadeCells(shade)}>
                          <span className="me-tb__swatch-icon">
                            <BgColorsOutlined />
                            <i style={{ background: shade }} />
                          </span>
                        </TbBtn>
                        <Popover
                          open={pop === "shade"}
                          onOpenChange={(o) => {
                            if (o) readTableCtx();
                            setPop(o ? "shade" : null);
                          }}
                          trigger="click"
                          placement="bottom"
                          arrow={false}
                          content={
                            <Swatches
                              items={SHADES}
                              onPick={(v) => shadeCells(v)}
                              extra={
                                <button type="button" className="me-swatches__none" onClick={() => shadeCells(null)}>
                                  Bỏ tô nền
                                </button>
                              }
                            />
                          }
                        >
                          <button
                            type="button"
                            className="me-tb__btn me-tb__caret"
                            aria-label="Chọn màu nền ô"
                            onMouseDown={(e) => e.preventDefault()}
                          >
                            <CaretDownOutlined />
                          </button>
                        </Popover>
                      </span>
                    </>
                  )}
                </div>

                <div className="me-tb__group">
                  <TbBtn
                    title="Chuyển đoạn lên"
                    keys="Alt+Shift+↑"
                    disabled={!activeBlock}
                    onClick={() => activeId && moveBlock(activeId, -1)}
                  >
                    <ArrowUpOutlined />
                  </TbBtn>
                  <TbBtn
                    title="Chuyển đoạn xuống"
                    keys="Alt+Shift+↓"
                    disabled={!activeBlock}
                    onClick={() => activeId && moveBlock(activeId, 1)}
                  >
                    <ArrowDownOutlined />
                  </TbBtn>
                </div>
              </>
            )}

            {(canComment || comments.length > 0) && (
              <div className="me-tb__group">
                {canComment && (
                  <TbBtn
                    title="Ghi chú mới vào đoạn đang gõ hoặc đang bôi đen"
                    onClick={() => {
                      // Đoạn đang gõ; chỉ xem (Chủ trì) thì lấy đoạn chứa chữ đang bôi đen
                      const sel = window.getSelection();
                      const node = sel?.anchorNode;
                      const host = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>(".me-paper .me-block[data-bid]");
                      const id = activeId && !activeId.startsWith("meta:") ? activeId : (host?.dataset.bid ?? null);
                      if (!id) {
                        messageApi.info("Bấm vào hoặc bôi đen chữ trong đoạn cần ghi chú trước.");
                        return;
                      }
                      const text = sel?.toString().trim() ?? "";
                      startComment(id, text ? text.slice(0, 500) : null);
                    }}
                  >
                    <CommentOutlined />
                  </TbBtn>
                )}
                <Button
                  size="small"
                  type={cmtOn ? "primary" : "text"}
                  ghost={cmtOn}
                  className="me-tb__cmtbtn"
                  onClick={() => setShowCmt(!cmtOn)}
                >
                  Ghi chú{openComments ? ` (${openComments})` : ""}
                </Button>
              </div>
            )}

            {/* Màn hình hẹp không đủ chỗ cho cột mục lục: mở mục lục từ nút này */}
            <Popover
              open={navOpen}
              onOpenChange={setNavOpen}
              trigger="click"
              placement="bottomLeft"
              title="Mục lục"
              content={
                <div className="me-nav__pop">
                  <Outline items={navItems} active={navActive} onGo={goTo} />
                </div>
              }
            >
              <Button type="text" size="small" className="me-tb__outline" icon={<UnorderedListOutlined />}>
                Mục lục
              </Button>
            </Popover>

            <div className="me-tb__end">
              {editable && (
                <Popover
                  trigger="click"
                  placement="bottomRight"
                  title="Phím tắt"
                  content={
                    <table className="me-keys">
                      <tbody>
                        {SHORTCUTS.map(([k, v]) => (
                          <tr key={k}>
                            <td>
                              <kbd>{k}</kbd>
                            </td>
                            <td>{v}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  }
                >
                  <Button type="text" size="small" className="me-tb__keysbtn" aria-label="Phím tắt">
                    ⌨
                  </Button>
                </Popover>
              )}
              <Dropdown
                trigger={["click"]}
                placement="bottomRight"
                popupRender={(m) => <div onMouseDown={(e) => e.preventDefault()}>{m}</div>}
                menu={{
                  items: [
                    { key: "docx", icon: <FileWordOutlined style={{ color: "#2b579a" }} />, label: "Tải Word (.docx)" },
                    { key: "pdf", icon: <FilePdfOutlined style={{ color: "#c00000" }} />, label: "Tải PDF" },
                  ],
                  onClick: ({ key }) => exportAs(key as "docx" | "pdf"),
                }}
              >
                <Button size="small" icon={<DownloadOutlined />} loading={exporting !== null} className="me-tb__export">
                  Xuất
                </Button>
              </Dropdown>
              {editable && (
                <>
                  <Tooltip
                    title={dirty ? "Lưu (Ctrl+S)" : savedAt ? `Đã lưu lúc ${dayjs(savedAt).format("HH:mm")}` : "Chưa có thay đổi"}
                  >
                    <Button
                      type={dirty ? "primary" : "default"}
                      size="small"
                      className={`me-save${dirty ? "" : " is-saved"}`}
                      icon={dirty ? <SaveOutlined /> : <CheckOutlined />}
                      disabled={!dirty}
                      loading={saveMutation.isPending}
                      onClick={save}
                    >
                      {dirty ? "Lưu" : "Đã lưu"}
                    </Button>
                  </Tooltip>
                  <Tooltip title={stats.problems ? `${stats.problems} việc giao chưa đủ người A, R` : "Gửi Chủ trì duyệt (Chủ trì nhận thông báo và email)"}>
                    <Button
                      size="small"
                      icon={<SendOutlined />}
                      loading={reviewMutation.isPending}
                      onClick={confirmSubmit}
                      className="me-tb__send"
                    >
                      Gửi duyệt
                    </Button>
                  </Tooltip>
                  <Dropdown menu={moreMenu} trigger={["click"]} placement="bottomRight">
                    <Button type="text" size="small" icon={<MoreOutlined />} aria-label="Thêm" loading={importMutation.isPending} />
                  </Dropdown>
                </>
              )}
              {data.can_review && (
                <>
                  <Button size="small" danger icon={<RollbackOutlined />} onClick={() => confirmReview(false)} loading={reviewMutation.isPending}>
                    Trả lại
                  </Button>
                  <Button size="small" type="primary" icon={<CheckOutlined />} onClick={() => confirmReview(true)} loading={reviewMutation.isPending}>
                    Duyệt
                  </Button>
                </>
              )}
            </div>
          </div>

          <div className={`me-grid${cmtOn ? " me-grid--cmt" : ""}`}>
            <nav className="me-nav" aria-label="Mục lục">
              <div className="me-nav__title">Mục lục</div>
              <Outline items={navItems} active={navActive} onGo={goTo} />
            </nav>
            <div className="me-canvas">
              {editable && (
                <Ruler
                  value={rulerValue}
                  hideFirst={Boolean(activeBlock?.list)}
                  onStart={() => (dragSeq.current += 1)}
                  onChange={setIndent}
                />
              )}
              <div className={`me-paper${editable ? " me-paper--edit" : ""}`}>
                {paper && <PaperHeader {...paper} />}
                {(
                  shown.map(({ b, i }) => (
                    <BlockItem
                      key={b.id}
                      block={b}
                      index={i}
                      total={blocks.length}
                      editable={editable}
                      people={data.people}
                      picked={picked.includes(b.id)}
                      onAssign={(uid) => assignTo(b.id, uid)}
                      onAssignArm={armAssign}
                      cmtCount={cmtByBlock.get(b.id) ?? 0}
                      cmtActive={activeCmtBlock === b.id}
                      onComment={canComment ? (quote) => startComment(b.id, quote) : undefined}
                      onPickCmt={() => {
                        const c = comments.find((x) => x.block_id === b.id && !x.da_xu_ly);
                        if (c) {
                          setShowCmt(true);
                          setActiveCmt(c.id);
                        }
                      }}
                      onChange={(patch, key) =>
                        update(
                          (prev) => prev.map((x) => (x.id === b.id ? { ...x, ...patch } : x)),
                          key ?? (Object.keys(patch).join() === "cong_viec" ? `task:${b.id}` : ""),
                        )
                      }
                      onMove={(to) => moveBlock(b.id, to - i)}
                      onDropBlock={(fromId) =>
                        update((prev) => {
                          const from = prev.findIndex((x) => x.id === fromId);
                          if (from < 0) return prev;
                          const next = [...prev];
                          const [item] = next.splice(from, 1);
                          const at = next.findIndex((x) => x.id === b.id);
                          next.splice(at, 0, { ...item, section: b.section, trong_ket_luan: b.trong_ket_luan });
                          return next;
                        })
                      }
                      onInsertAfter={() => {
                        const id = newId(cur.current.blocks ?? []);
                        update((prev) => {
                          const next = [...prev];
                          next.splice(i + 1, 0, {
                            id,
                            loai: "noi_dung",
                            section: b.section,
                            trong_ket_luan: b.trong_ket_luan,
                            text: "",
                            assignees: [],
                            cong_viec: "",
                            thoi_han: null,
                          });
                          return next;
                        });
                        setFocus({ id, pos: 0 });
                      }}
                      onRemove={() => update((prev) => prev.filter((x) => x.id !== b.id))}
                      onCell={(r, c, html, isFormat) => setCell(b.id, r, c, html, isFormat)}
                      onCellFocus={(on) => {
                        setCellFocus(on);
                        if (on) window.requestAnimationFrame(readTableCtx); // nhớ ô đang gõ cho menu Bảng, tô nền
                      }}
                      notify={(kind, msg) => (kind === "success" ? messageApi.success(msg) : messageApi.info(msg))}
                      onSplit={(head, tail) => splitBlock(b.id, head, tail)}
                      onMergePrev={() => mergePrev(b.id)}
                      onMergeNext={() => mergeNext(b.id)}
                      onFocusBlock={(id) => setActiveId(id)}
                    />
                  ))
                )}
                {paper && <PaperFooter {...paper} />}
              </div>
            </div>

            {cmtOn ? (
              <div className="me-rail-col">
                <div className="me-rail-col__head">
                  <span>
                    Ghi chú <Text type="secondary">{openComments} chưa sửa</Text>
                  </span>
                  {comments.some((c) => c.da_xu_ly) && (
                    <Checkbox checked={showDone} onChange={(e) => setShowDone(e.target.checked)}>
                      <small>Hiện đã sửa</small>
                    </Checkbox>
                  )}
                </div>
                {!comments.length && !draft && (
                  <div className="me-rail-col__empty">
                    {canComment
                      ? "Chưa có ghi chú. Bấm biểu tượng ghi chú ở lề phải của một đoạn để ghi chú vào đoạn đó."
                      : "Chưa có ghi chú."}
                  </div>
                )}
                <CommentRail
                  comments={comments}
                  draft={draft}
                  activeId={activeCmt}
                  showDone={showDone}
                  canWrite={canComment}
                  myUserId={user?.id ?? null}
                  layoutKey={blocks}
                  onActivate={(c) => {
                    setActiveCmt(c?.id ?? null);
                    setDraft(null);
                    if (c) {
                      const el = blockEl(c.block_id);
                      const r = el?.getBoundingClientRect();
                      if (r && (r.top < 120 || r.bottom > window.innerHeight)) el?.scrollIntoView({ behavior: "smooth", block: "center" });
                    }
                  }}
                  onSubmitDraft={submitDraft}
                  onCancelDraft={() => setDraft(null)}
                  onReply={(c, text) => cmtMutation.mutateAsync(() => meetingMinutesService.addComment(meetingId, { parent_id: c.id, noi_dung: text }))}
                  onResolve={(c, done) => {
                    cmtMutation.mutate(() => meetingMinutesService.updateComment(meetingId, c.id, { da_xu_ly: done }));
                    if (done && activeCmt === c.id) setActiveCmt(null);
                  }}
                  onDelete={(c) =>
                    modal.confirm({
                      title: "Xoá ghi chú này?",
                      okText: "Xoá",
                      okButtonProps: { danger: true },
                      cancelText: "Đóng",
                      onOk: () => cmtMutation.mutateAsync(() => meetingMinutesService.deleteComment(meetingId, c.id)),
                    })
                  }
                />
              </div>
            ) : (
            <aside className="me-side">
              <div className="me-side__head">
                <span>Người dự họp</span>
                <Text type="secondary">{data.people.length}</Text>
              </div>
              {editable && <div className="me-side__hint">Kéo tên vào một đoạn để giao việc, hoặc vào bảng thành phần.</div>}
              <div className="me-people">
                {data.people.map((p) => (
                  <PersonChip key={p.user_id} person={p} draggable={editable} />
                ))}
              </div>
              <div className="me-side__foot">
                <div>
                  <Tooltip title="Khi Chủ trì duyệt biên bản, mỗi đoạn có giao người thành một công việc gửi tới điện thoại người thực hiện (R) và chịu trách nhiệm (A); người tham vấn (C), được thông báo (I) nhận thông báo.">
                    <span style={{ cursor: "help", borderBottom: "1px dotted #94a3b8" }}>
                      <b>{stats.tasks}</b> việc đã giao
                    </span>
                  </Tooltip>
                  {stats.hints > 0 && (
                    <>
                      {" · "}
                      <span className="me-side__warn">{stats.hints} gợi ý cần xem</span>
                    </>
                  )}
                  {stats.problems > 0 && (
                    <>
                      {" · "}
                      <a
                        className="me-side__bad"
                        onClick={() => {
                          const b = (blocks ?? []).find((x) => taskProblem(x));
                          if (b) goToBlock(b.id);
                        }}
                      >
                        {stats.problems} việc thiếu A/R
                      </a>
                    </>
                  )}
                </div>
                <div className="me-legend">
                  {RACI.map((r) => (
                    <Tooltip key={r.value} title={r.label}>
                      <Tag color={r.color}>{r.value}</Tag>
                    </Tooltip>
                  ))}
                  <span>vai trò, bấm chữ cái trên thẻ để thêm hoặc bỏ. Mỗi việc: đúng 1 A, ít nhất 1 R.</span>
                </div>
              </div>
              {editable && (opinions?.length ?? 0) > 0 && (
                <div className="me-ops">
                  <div className="me-side__head">
                    <span>Ý kiến thành viên</span>
                    <Text type="secondary">
                      {(blocks ?? []).filter((b) => b.y_kien_id != null).length}/{opinions?.length}
                    </Text>
                  </div>
                  <div className="me-side__hint">Ý kiến gửi ở mục Ý kiến tự vào biên bản. Bỏ tích để gỡ, tích lại để đưa vào lại.</div>
                  <div className="me-ops__list">
                    {opinions?.map((o) => {
                      const on = (blocks ?? []).some((b) => b.y_kien_id === o.id);
                      return (
                        <label key={o.id} className={`me-op${on ? " is-on" : ""}`}>
                          <Checkbox checked={on} onChange={(e) => toggleOpinion(o, e.target.checked)} />
                          <span>
                            <b>{o.user?.ho_va_ten ?? `#${o.user_id}`}</b>
                            <span className="me-op__text">{o.noi_dung}</span>
                          </span>
                          {on && (
                            <Tooltip title="Xem trong biên bản">
                              <a
                                className="me-op__go"
                                onClick={(e) => {
                                  e.preventDefault();
                                  const b = (blocks ?? []).find((x) => x.y_kien_id === o.id);
                                  if (b) goToBlock(b.id);
                                }}
                              >
                                ↗
                              </a>
                            </Tooltip>
                          )}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </aside>
            )}
          </div>
        </>
      )}
    </div>
  );
}
