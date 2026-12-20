import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CloseOutlined,
  CompressOutlined,
  DownloadOutlined,
  EditOutlined,
  EyeOutlined,
  LeftOutlined,
  LoadingOutlined,
  ReadOutlined,
  RightOutlined,
} from "@ant-design/icons";
import { Tooltip } from "antd";
import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
import pdfjsWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

import { authHeaders } from "@/api/client";
import { set3DBackdrop } from "@/features/room3d/renderPause";
import { setLocalReading } from "@/hooks/useLocalReading";
import { documentService } from "@/services/documentService";
import type { AgendaItem, DocumentItem } from "@/types";

import { useClipCamera } from "./useClipCamera";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

const FLIP_MS = 650;
const HEARTBEAT_MS = 40_000;
const A4 = 210 / 297;
/** Chỗ chiếm quanh tờ giấy (px): viền bảng kẹp trên+dưới / hai bên, cột thẻ chia (mỗi bên một cột bằng nhau để
 *  tờ giấy nằm đúng giữa màn hình), hàng thẻ chia trên màn hẹp. Khớp với CSS `.clip-*` trong index.css. */
const NARROW = 760;
const BOARD_PAD_V = 66;
const BOARD_PAD_H = 36;
const TABS_W = 186;
const BOARD_PAD_V_NARROW = 52;
const BOARD_PAD_H_NARROW = 20;
const TABS_H_NARROW = 44;

/** Cỡ tờ giấy (khổ A4) lớn nhất vừa khung chứa bảng kẹp rộng `stageW` × cao `stageH`. */
function fitPaper(stageW: number, stageH: number) {
  const narrow = window.innerWidth < NARROW;
  const availH = stageH - (narrow ? TABS_H_NARROW + BOARD_PAD_V_NARROW : BOARD_PAD_V) - 10;
  const availW = stageW - (narrow ? BOARD_PAD_H_NARROW : 2 * TABS_W + BOARD_PAD_H) - 16;
  const h = Math.max(260, Math.min(availH, availW / A4));
  return { w: Math.round(h * A4), h: Math.round(h) };
}

/** Màn nhỏ (điện thoại dọc / ngang): đọc kiểu cuộn — bảng kẹp vừa khít chiều cao thì chữ quá nhỏ để đọc. */
function smallScreen() {
  return window.innerWidth < 600 || window.innerHeight < 480;
}
/** Bản điện thoại: phóng tối đa (chụm hai ngón) và từ mức nào thì vẽ trang nét. */
const M_MAX_ZOOM = 3;
const M_HI_ZOOM = 1.3;
/** Lề hai bên trang khi vừa khít bề ngang (px). */
const M_PAD = 8;

/** Tài liệu xem trực tiếp được (PDF, hoặc văn bản máy chủ chuyển sang PDF được). */
export function canPreview(doc: DocumentItem) {
  return /\.(pdf|docx?|odt|rtf)$/i.test(doc.file_path);
}

type Sheet =
  | { key: "agenda"; title: string; kind: "agenda" }
  | { key: string; title: string; kind: "doc"; doc: DocumentItem };

type Flip = { dir: "next" | "prev"; from: number } | null;

/**
 * Kẹp tài liệu của phiên họp — mở ngay trên màn Trong cuộc họp, không phải tải về:
 * - Bảng kẹp (kẹp kim loại phía trên) giữ một tập giấy, nằm đúng giữa màn hình, thẳng hàng nút chuyển trang; thẻ
 *   chia bên trái để chuyển giữa "Chương trình họp" (nghị sự) và từng tài liệu.
 * - Lật TỚI: tờ trên cùng bật lên qua kẹp; lật LUI: tờ trước rơi xuống lại. Bấm nửa trái/phải tờ giấy, phím ← →, vuốt.
 * - Máy quay (useClipCamera): lăn chuột = tiến lại gần / lùi ra đúng chỗ con trỏ, kéo = lia quanh tờ giấy (thả ra
 *   còn trôi nhẹ), hai ngón = chụm / mở. Đang ở gần thì ẩn thẻ chia; lật trang / đổi tài liệu / Esc thì lùi về.
 * - "Nhìn quanh phòng": ẩn bảng kẹp để xem phòng 3D (nhân vật của mình hạ tài liệu xuống), còn một thẻ nhỏ
 *   "Đọc tiếp / Đặt xuống". Lúc đang đọc, nền là phòng họp nhìn qua kính mờ (mỗi khung cảnh 3D được chép, làm mờ
 *   vào canvas nền — xem room3d/renderPause.ts); phòng 3D chỉ tạm thôi vẽ lúc máy quay đang lăn phóng / lia.
 * Nhân vật 3D của chính mình làm theo kẹp ngay lập tức (hooks/useLocalReading), người khác thấy qua máy chủ.
 * Báo máy chủ đang cầm tài liệu nào, trang mấy, đang đọc hay nhìn quanh — nhân vật 3D làm theo (lấy tài liệu
 * từ sấp giấy trên bàn, lật tới/lui, hạ xuống, đặt lại khi đóng).
 * Vẽ vào `document.fullscreenElement` khi màn họp đang toàn màn hình.
 *
 * Bản ĐIỆN THOẠI (`compact`, hoặc màn nhỏ): bỏ bảng kẹp — trang vừa khít bề NGANG, cuộn dọc đọc liền mạch qua các
 * trang như trình đọc PDF (trang đang xem = trang ở khoảng giữa màn → nhân vật 3D lật theo), chụm hai ngón để phóng.
 * Một thanh trên mỏng gom hết (tên, chuyển trang, nút chỉ có biểu tượng), cột số tài liệu nhỏ ở mép trái; không có
 * thanh dưới — chỗ đó để thanh nút cuộc gọi của app.
 */
export function DocumentClipboard({
  meetingId,
  open,
  documents,
  agenda,
  onClose,
  onAnnotate,
  compact = false,
}: {
  meetingId: number;
  open: boolean;
  documents: DocumentItem[];
  agenda: AgendaItem[];
  onClose: () => void;
  onAnnotate?: (doc: DocumentItem) => void;
  /** Điện thoại (phòng họp trong app): đọc kiểu cuộn, thanh công cụ gọn. */
  compact?: boolean;
}) {
  const sheets: Sheet[] = useMemo(
    () => [
      ...(agenda.length ? [{ key: "agenda", title: "Chương trình họp", kind: "agenda" } as Sheet] : []),
      ...documents.map((d) => ({ key: `doc-${d.id}`, title: d.tieu_de, kind: "doc", doc: d }) as Sheet),
    ],
    [agenda.length, documents],
  );
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [flip, setFlip] = useState<Flip>(null);
  const [mode, setMode] = useState<"read" | "peek">("read");
  const [closing, setClosing] = useState(false);
  const [pdfs, setPdfs] = useState<Record<number, PDFDocumentProxy | "error">>({});
  const [imgs, setImgs] = useState<Record<string, string>>({});
  // đoán theo cửa sổ (trừ thanh trên + dưới), đo đúng khung ngay khi khung hiện ra (ResizeObserver trong useClipCamera)
  const [size, setSize] = useState(() => fitPaper(window.innerWidth, window.innerHeight - 84));
  const rendering = useRef(new Set<string>());
  const urls = useRef<string[]>([]);
  const touchX = useRef<number | null>(null);
  const backdropEl = useRef<HTMLCanvasElement>(null);

  // ---- bản điện thoại ----
  const [small, setSmall] = useState(smallScreen);
  useEffect(() => {
    const onResize = () => setSmall(smallScreen());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const mobile = compact || small;
  const scrollEl = useRef<HTMLDivElement | null>(null);
  const pageEls = useRef<(HTMLDivElement | null)[]>([]);
  /** Bề ngang trang khi vừa khít (px, chưa phóng). */
  const [fitW, setFitW] = useState(0);
  const zoom = useRef(1);
  const [zoomHi, setZoomHi] = useState(false);
  const scrollRaf = useRef(0);

  const onStageResize = useCallback(
    (w: number, h: number) =>
      setSize((cur) => {
        const next = fitPaper(w, h);
        return next.w === cur.w && next.h === cur.h ? cur : next;
      }),
    [],
  );
  const camera = useClipCamera(onStageResize);
  const { resetZoom, isZoomed, suppressClick, hiRes } = camera;

  const active = sheets.find((s) => s.key === activeKey) ?? sheets[0] ?? null;
  const activeDoc = active?.kind === "doc" ? active.doc : null;
  const pdf = activeDoc ? pdfs[activeDoc.id] : undefined;
  const numPages = active?.kind === "agenda" ? 1 : pdf && pdf !== "error" ? pdf.numPages : 0;

  // mở lại thì về tờ đầu, chế độ đọc, máy quay ở gốc
  useEffect(() => {
    if (!open) return;
    setActiveKey(null);
    setPage(1);
    setFlip(null);
    setMode("read");
    setClosing(false);
    resetZoom(true);
  }, [open, resetZoom]);

  // nền kính mờ: đưa canvas cho cảnh 3D vẽ ảnh phòng họp đã làm mờ (thôi khi nhìn quanh / bắt đầu đặt xuống — cảnh
  // 3D phía dưới chạy lại bình thường, canvas giữ ảnh cuối trong lúc lớp phủ mờ dần)
  useEffect(() => {
    if (!open || mode !== "read" || closing) return;
    set3DBackdrop(backdropEl.current);
    return () => set3DBackdrop(null);
  }, [open, mode, closing]);

  // ---- nạp PDF của tài liệu đang xem (mỗi tài liệu một lần) ----
  useEffect(() => {
    if (!open || !activeDoc || !canPreview(activeDoc) || pdfs[activeDoc.id]) return;
    let cancelled = false;
    const task = pdfjsLib.getDocument({
      url: documentService.previewUrl(meetingId, activeDoc.id),
      withCredentials: true, // web: cookie phiên đăng nhập
      httpHeaders: authHeaders(), // trang họp nhúng trong app: token app đưa vào
      cMapUrl: "/pdfjs/cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "/pdfjs/standard_fonts/",
      wasmUrl: "/pdfjs/wasm/",
    });
    task.promise
      .then((p) => !cancelled && setPdfs((cur) => ({ ...cur, [activeDoc.id]: p })))
      .catch(() => !cancelled && setPdfs((cur) => ({ ...cur, [activeDoc.id]: "error" })));
    return () => {
      cancelled = true;
    };
  }, [open, activeDoc, meetingId, pdfs]);

  // ---- vẽ trang (trang đang xem + trang kề; bản nét khi máy quay dừng ở gần) ----
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);
  const ensure = useCallback(
    (docId: number, no: number, hi = false) => {
      const p = pdfs[docId];
      const key = `${docId}:${no}${hi ? "@hi" : ""}`;
      if (!p || p === "error" || no < 1 || no > p.numPages || imgs[key] || rendering.current.has(key)) return;
      rendering.current.add(key);
      p.getPage(no)
        .then(async (pg) => {
          // bản thường vừa khít tờ giấy; bản nét gấp 2,5 lần, tối đa ~4000 px chiều cao
          const paperH = mobile && fitW ? fitW / A4 : size.h;
          const base = paperH * Math.min(window.devicePixelRatio || 1, 2);
          const scale = Math.min(hi ? base * 2.5 : base, 4000) / pg.getViewport({ scale: 1 }).height;
          const vp = pg.getViewport({ scale });
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(vp.width);
          canvas.height = Math.round(vp.height);
          await pg.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport: vp }).promise;
          // mã hoá JPEG ngoài luồng chính — toDataURL chặn luồng chính cả trăm ms với trang lớn (khựng khi đang lăn)
          const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
          canvas.width = 0;
          canvas.height = 0;
          if (!blob) throw new Error("toBlob");
          const url = URL.createObjectURL(blob);
          urls.current.push(url);
          // giải mã sẵn rồi mới gắn vào trang — đổi sang ảnh nét không bị chớp / khựng
          const im = new Image();
          im.src = url;
          await im.decode().catch(() => undefined);
          setImgs((cur) => ({ ...cur, [key]: url }));
        })
        .catch(() => rendering.current.delete(key));
    },
    [pdfs, imgs, size.h, mobile, fitW],
  );
  useEffect(() => {
    // bản điện thoại: đợi đo xong bề ngang rồi mới vẽ (khỏi vẽ một lần ở cỡ đoán rồi vẽ lại)
    if (activeDoc && (!mobile || fitW)) [page - 1, page, page + 1].forEach((no) => ensure(activeDoc.id, no));
  }, [activeDoc, page, ensure, mobile, fitW]);
  const wantHi = mobile ? zoomHi : hiRes;
  useEffect(() => {
    if (!activeDoc || !wantHi) return;
    // máy quay đứng yên một chút rồi mới vẽ bản nét — vẽ trang lớn tốn sức, đừng chen vào lúc đang lăn / lia
    const timer = window.setTimeout(() => ensure(activeDoc.id, page, true), 120);
    return () => window.clearTimeout(timer);
  }, [activeDoc, page, wantHi, ensure]);

  // ---- bản điện thoại: đo bề ngang, trang đang xem theo vị trí cuộn, chụm hai ngón để phóng ----
  const readingMobile = open && mobile && mode === "read";
  const mobileSheetKey = readingMobile ? (active?.key ?? null) : null;
  useEffect(() => {
    const el = scrollEl.current;
    if (!mobileSheetKey || !el) return;
    // đổi tài liệu → về đầu trang, thôi phóng
    zoom.current = 1;
    el.style.setProperty("--z", "1");
    el.scrollTop = 0;
    el.scrollLeft = 0;
    setZoomHi(false);
    const ro = new ResizeObserver(() => setFitW(Math.max(200, Math.floor(el.clientWidth - 2 * M_PAD))));
    ro.observe(el);
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1;
    let pin: { d0: number; z0: number } | null = null;
    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) pin = { d0: dist(e.touches), z0: zoom.current };
    };
    const onMove = (e: TouchEvent) => {
      if (!pin || e.touches.length < 2) return;
      e.preventDefault(); // hai ngón: phóng, không cuộn
      const z = Math.min(M_MAX_ZOOM, Math.max(1, (pin.z0 * dist(e.touches)) / pin.d0));
      if (Math.abs(z - zoom.current) < 0.005) return;
      // giữ nguyên điểm trên trang đang nằm giữa hai ngón
      const r = el.getBoundingClientRect();
      const mx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left;
      const my = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top;
      const k = z / zoom.current;
      const px = el.scrollLeft + mx;
      const py = el.scrollTop + my;
      zoom.current = z;
      el.style.setProperty("--z", z.toFixed(3));
      el.scrollLeft = px * k - mx;
      el.scrollTop = py * k - my;
    };
    const onEnd = (e: TouchEvent) => {
      if (pin && e.touches.length < 2) {
        pin = null;
        setZoomHi(zoom.current >= M_HI_ZOOM);
      }
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      ro.disconnect();
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [mobileSheetKey]);
  const onMobileScroll = () => {
    if (scrollRaf.current) return;
    scrollRaf.current = requestAnimationFrame(() => {
      scrollRaf.current = 0;
      const el = scrollEl.current;
      if (!el) return;
      // trang đang xem = trang cuối cùng có mép trên đã qua 40% chiều cao khung
      const mark = el.scrollTop + el.clientHeight * 0.4;
      let cur = 1;
      pageEls.current.forEach((p, i) => {
        if (p && p.offsetTop <= mark) cur = i + 1;
      });
      setPage((p) => (p === cur ? p : cur));
    });
  };
  useEffect(() => () => cancelAnimationFrame(scrollRaf.current), []);
  const goPage = useCallback((no: number) => {
    const el = scrollEl.current;
    const p = pageEls.current[no - 1];
    if (el && p) el.scrollTo({ top: Math.max(0, p.offsetTop - M_PAD), behavior: "smooth" });
  }, []);

  // ---- báo: đang cầm tài liệu nào, trang mấy, đọc hay nhìn quanh ----
  // Trang đang hiện = trang đích ngay từ lúc BẮT ĐẦU lật, để nhân vật 3D lật cùng lúc với kẹp trên màn hình.
  const shownPage = flip ? (flip.dir === "next" ? flip.from + 1 : flip.from - 1) : page;
  const presence = useRef<{ document_id: number; mode: "doc" | "peek"; trang: number } | null>(null);
  useEffect(() => {
    if (!open || !active || closing) return;
    presence.current = { document_id: activeDoc?.id ?? 0, mode: mode === "peek" ? "peek" : "doc", trang: shownPage };
    // nhân vật của chính mình làm theo ngay; máy chủ (cho người khác thấy) thì gom lại 0,2 giây
    setLocalReading({ meetingId, reading: true, ...presence.current });
    const timer = window.setTimeout(
      () => presence.current && documentService.setReading(meetingId, { reading: true, ...presence.current }).catch(() => undefined),
      200,
    );
    return () => window.clearTimeout(timer);
  }, [open, active, activeDoc, mode, shownPage, closing, meetingId]);
  // bắt đầu đặt xuống / đóng → nhân vật của mình đặt tập giấy lại sấp ngay
  useEffect(() => {
    if (open && !closing) return;
    setLocalReading((cur) => (cur?.meetingId === meetingId && cur.reading ? { meetingId, reading: false } : cur));
  }, [open, closing, meetingId]);
  useEffect(() => {
    if (!open) return;
    const beat = window.setInterval(
      () => presence.current && documentService.setReading(meetingId, { reading: true, ...presence.current }).catch(() => undefined),
      HEARTBEAT_MS,
    );
    return () => {
      window.clearInterval(beat);
      presence.current = null;
      documentService.setReading(meetingId, { reading: false }).catch(() => undefined);
    };
  }, [open, meetingId]);

  // ---- lật trang / chuyển tài liệu / đóng ----
  const next = useCallback(() => {
    if (flip || mode !== "read" || page >= numPages) return;
    if (mobile) return goPage(page + 1);
    resetZoom();
    setFlip({ dir: "next", from: page });
    window.setTimeout(() => {
      setPage((p) => p + 1);
      setFlip(null);
    }, FLIP_MS);
  }, [flip, mode, page, numPages, resetZoom, mobile, goPage]);
  const prev = useCallback(() => {
    if (flip || mode !== "read" || page <= 1) return;
    if (mobile) return goPage(page - 1);
    resetZoom();
    setFlip({ dir: "prev", from: page });
    window.setTimeout(() => {
      setPage((p) => p - 1);
      setFlip(null);
    }, FLIP_MS);
  }, [flip, mode, page, resetZoom, mobile, goPage]);
  const pick = (key: string) => {
    if (key === active?.key || flip) return;
    resetZoom(true);
    setActiveKey(key);
    setPage(1);
  };
  const close = useCallback(() => {
    if (closing) return;
    setClosing(true); // hoạt ảnh đặt bảng kẹp xuống rồi mới đóng
    window.setTimeout(onClose, 320);
  }, [closing, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (mode === "peek") setMode("read");
        else if (isZoomed()) resetZoom();
        else close();
      } else if (mode === "read" && (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "PageDown")) {
        e.preventDefault();
        next();
      } else if (mode === "read" && (e.key === "ArrowLeft" || e.key === "ArrowUp" || e.key === "PageUp")) {
        e.preventDefault();
        prev();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, mode, next, prev, close, resetZoom, isZoomed]);

  if (!open || !active) return null;

  const pageFace = (no: number) => {
    if (active.kind === "agenda") return <AgendaSheet agenda={agenda} />;
    if (!canPreview(active.doc)) {
      return (
        <div className="clip-note">
          <div>Tài liệu dạng {active.doc.file_path.split(".").pop()?.toUpperCase()} chưa xem trực tiếp được.</div>
          <button
            type="button"
            className="clip-btn clip-btn--dark"
            onClick={() => documentService.downloadFile(meetingId, active.doc.id, active.doc.tieu_de).catch(() => undefined)}
          >
            <DownloadOutlined /> Tải về để xem
          </button>
        </div>
      );
    }
    if (pdf === "error") return <div className="clip-note">Không mở được tài liệu này. Bạn thử tải về nhé.</div>;
    const url = imgs[`${active.doc.id}:${no}@hi`] ?? imgs[`${active.doc.id}:${no}`];
    return url ? (
      <img src={url} alt={`Trang ${no}`} draggable={false} />
    ) : (
      <div className="clip-note clip-note--wait">
        <LoadingOutlined /> {pdf ? "Đang vẽ trang…" : "Đang mở tài liệu…"}
      </div>
    );
  };

  // tờ đang nằm trên bảng (khi lật tới: lộ trang sau; khi lật lui: trang hiện tại nằm dưới tờ đang rơi xuống)
  const under = flip?.dir === "next" ? page + 1 : page;
  const remaining = Math.max(0, numPages - page);
  const isPdf = !!activeDoc && /\.pdf$/i.test(activeDoc.file_path);

  // ---- bản điện thoại: thanh trên gọn + cột số tài liệu + các trang cuộn dọc ----
  // Trong app (WebView) không tải file về được kiểu trình duyệt → ẩn nút tải.
  const inApp = !!(window as unknown as { ReactNativeWebView?: unknown }).ReactNativeWebView;
  const pageCount = Math.max(1, numPages);
  pageEls.current.length = pageCount;
  const mobileRead = (
    <>
      <canvas className="clip-backdrop" ref={backdropEl} aria-hidden />
      <div className="clipm-top" onClick={(e) => e.stopPropagation()}>
        <span className="clip-title" title={active.title}>
          {active.title}
        </span>
        {numPages > 1 && (
          <span className="clipm-pager">
            <button type="button" className="clipm-btn" aria-label="Trang trước" onClick={prev} disabled={page <= 1}>
              <LeftOutlined />
            </button>
            <span className="clipm-pager__n">
              {page}/{numPages}
            </span>
            <button type="button" className="clipm-btn" aria-label="Trang sau" onClick={next} disabled={page >= numPages}>
              <RightOutlined />
            </button>
          </span>
        )}
        <span className="clipm-actions">
          <button type="button" className="clipm-btn" aria-label="Nhìn quanh phòng" title="Nhìn quanh phòng" onClick={() => setMode("peek")}>
            <EyeOutlined />
          </button>
          {isPdf && onAnnotate && activeDoc && (
            <button type="button" className="clipm-btn" aria-label="Ghi chú" title="Ghi chú" onClick={() => onAnnotate(activeDoc)}>
              <EditOutlined />
            </button>
          )}
          {activeDoc && !inApp && (
            <button
              type="button"
              className="clipm-btn"
              aria-label="Tải file gốc"
              title="Tải file gốc"
              onClick={() => documentService.downloadFile(meetingId, activeDoc.id, activeDoc.tieu_de).catch(() => undefined)}
            >
              <DownloadOutlined />
            </button>
          )}
          <button type="button" className="clipm-btn clipm-btn--close" aria-label="Đặt tài liệu xuống" title="Đặt tài liệu xuống" onClick={close}>
            <CloseOutlined />
          </button>
        </span>
      </div>
      <div className="clipm-body" onClick={(e) => e.stopPropagation()}>
        {sheets.length > 1 && (
          <div className="clipm-rail">
            {sheets.map((s, i) => (
              <button
                key={s.key}
                type="button"
                className={`clipm-sheet${s.key === active.key ? " is-on" : ""}`}
                style={{ ["--hue" as string]: (i * 47) % 360 }}
                onClick={() => pick(s.key)}
                aria-label={s.title}
                title={s.title}
              >
                {s.kind === "agenda" ? <ReadOutlined /> : i + (agenda.length ? 0 : 1)}
              </button>
            ))}
          </div>
        )}
        <div className="clipm-scroll" ref={scrollEl} onScroll={onMobileScroll}>
          <div className="clipm-pages">
            {Array.from({ length: pageCount }, (_, i) => (
              <div
                key={`${active.key}:${i}`}
                ref={(el) => {
                  pageEls.current[i] = el;
                }}
                className={`clipm-page${active.kind === "agenda" ? " is-agenda" : ""}`}
                style={{ width: `calc(${fitW}px * var(--z, 1))` }}
              >
                {pageFace(i + 1)}
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );

  const body = (
    <div
      className={`clip-overlay${mobile ? " is-mobile" : ""}${mode === "peek" ? " is-peek" : ""}${closing ? " is-closing" : ""}`}
      onClick={mode === "read" ? close : undefined}
    >
      {mode === "read" && mobile && mobileRead}
      {mode === "read" && !mobile && (
        <>
          <canvas className="clip-backdrop" ref={backdropEl} aria-hidden />
          <div className="clip-top" onClick={(e) => e.stopPropagation()}>
            <span className="clip-title" title={active.title}>
              {active.title}
            </span>
            <span className="clip-actions">
              <Tooltip title="Hạ tài liệu xuống, nhìn quanh phòng họp">
                <button
                  type="button"
                  className="clip-btn"
                  onClick={() => {
                    resetZoom(true);
                    setMode("peek");
                  }}
                >
                  <EyeOutlined /> Nhìn quanh phòng
                </button>
              </Tooltip>
              {isPdf && onAnnotate && activeDoc && (
                <Tooltip title="Mở trình xem & ghi chú">
                  <button type="button" className="clip-btn" onClick={() => onAnnotate(activeDoc)}>
                    <EditOutlined /> Ghi chú
                  </button>
                </Tooltip>
              )}
              {activeDoc && (
                <Tooltip title="Tải file gốc">
                  <button
                    type="button"
                    className="clip-btn"
                    aria-label="Tải file gốc"
                    onClick={() => documentService.downloadFile(meetingId, activeDoc.id, activeDoc.tieu_de).catch(() => undefined)}
                  >
                    <DownloadOutlined />
                  </button>
                </Tooltip>
              )}
              <Tooltip title="Đặt tài liệu xuống (Esc)">
                <button type="button" className="clip-btn" aria-label="Đặt tài liệu xuống" onClick={close}>
                  <CloseOutlined />
                </button>
              </Tooltip>
            </span>
          </div>

          <div
            className={`clip-stage${camera.zoomed ? " is-zoomed" : ""}${camera.camOn ? " is-cam" : ""}`}
            ref={camera.stageRef}
            onClick={(e) => e.stopPropagation()}
          >
            {/* thẻ chia: chương trình họp + từng tài liệu (cột trái, không đẩy lệch bảng kẹp) */}
            <div className="clip-tabs">
              {sheets.map((s, i) => (
                <button
                  key={s.key}
                  type="button"
                  className={`clip-tab${s.key === active.key ? " is-on" : ""}`}
                  style={{ ["--hue" as string]: (i * 47) % 360 }}
                  onClick={() => pick(s.key)}
                  title={s.title}
                >
                  {s.kind === "agenda" ? <ReadOutlined /> : <span className="clip-tab__n">{i + (agenda.length ? 0 : 1)}</span>}
                  <span className="clip-tab__t">{s.title}</span>
                </button>
              ))}
            </div>

            {/* máy quay: transform do useClipCamera đặt thẳng vào DOM */}
            <div className="clip-cam" ref={camera.camRef} {...camera.camHandlers}>
              <div
                className="clip-board"
                key={active.key}
                style={{ ["--stack" as string]: Math.min(6, Math.ceil(remaining / 2)) }}
                onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
                onTouchEnd={(e) => {
                  if (touchX.current == null) return;
                  const d = e.changedTouches[0].clientX - touchX.current;
                  touchX.current = null;
                  // đang ở gần / vừa chụm hai ngón: vuốt là để lia máy quay, không lật trang
                  if (isZoomed() || suppressClick.current) return;
                  if (d < -50) next();
                  else if (d > 50) prev();
                }}
              >
                <div className="clip-clip" aria-hidden>
                  <span className="clip-clip__lever" />
                </div>
                <div className="clip-paper" style={{ width: size.w, height: size.h }}>
                  <div className="clip-hit clip-hit--prev" onClick={() => !suppressClick.current && prev()} title="Trang trước" />
                  <div className="clip-hit clip-hit--next" onClick={() => !suppressClick.current && next()} title="Trang sau" />
                  <div className="clip-sheet">{pageFace(under)}</div>
                  {flip && (
                    <div className={`clip-leaf clip-leaf--${flip.dir}`}>
                      <div className="clip-face">{pageFace(flip.dir === "next" ? flip.from : flip.from - 1)}</div>
                      <div className="clip-face clip-face--back" />
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* mức phóng (chỉ hiện khi đang ở gần; số % do useClipCamera cập nhật thẳng) — bấm để lùi về */}
            <Tooltip title="Lùi máy quay về (Esc)">
              <button type="button" className="clip-zoom" onClick={() => resetZoom()}>
                <CompressOutlined /> <span ref={camera.pctRef}>100%</span>
              </button>
            </Tooltip>
          </div>

          <div className="clip-bottom" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="clip-nav" aria-label="Trang trước" onClick={prev} disabled={page <= 1 || !!flip}>
              <LeftOutlined />
            </button>
            <span className="clip-label">{numPages ? `Trang ${page} / ${numPages}` : "Đang mở…"}</span>
            <button type="button" className="clip-nav" aria-label="Trang sau" onClick={next} disabled={page >= numPages || !!flip}>
              <RightOutlined />
            </button>
          </div>
        </>
      )}

      {mode === "peek" && (
        <div className="clip-peek" onClick={(e) => e.stopPropagation()}>
          <span className="clip-peek__doc">
            <ReadOutlined /> {active.title} · trang {page}
            {numPages ? `/${numPages}` : ""}
          </span>
          <button type="button" className="clip-btn clip-btn--primary" onClick={() => setMode("read")}>
            Đọc tiếp
          </button>
          <button type="button" className="clip-btn" onClick={close}>
            Đặt xuống
          </button>
        </div>
      )}
    </div>
  );

  return createPortal(body, (document.fullscreenElement as HTMLElement | null) ?? document.body);
}

/** Tờ "Chương trình họp" trình bày như trang in. */
function AgendaSheet({ agenda }: { agenda: AgendaItem[] }) {
  const items = [...agenda].sort((a, b) => a.thu_tu - b.thu_tu);
  return (
    <div className="clip-agenda">
      <div className="clip-agenda__head">CHƯƠNG TRÌNH HỌP</div>
      <ol>
        {items.map((it) => (
          <li key={it.id}>
            <div className="clip-agenda__t">{it.tieu_de}</div>
            {(it.thoi_luong_phut || it.nguoi_trinh_bay) && (
              <div className="clip-agenda__m">
                {[it.thoi_luong_phut ? `${it.thoi_luong_phut} phút` : null, it.nguoi_trinh_bay?.ho_va_ten ? `Trình bày: ${it.nguoi_trinh_bay.ho_va_ten}` : null]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            )}
            {it.mo_ta && <div className="clip-agenda__d">{it.mo_ta}</div>}
          </li>
        ))}
      </ol>
    </div>
  );
}
