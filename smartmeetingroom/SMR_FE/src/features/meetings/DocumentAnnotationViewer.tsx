import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DeleteOutlined,
  DownOutlined,
  HighlightOutlined,
  MessageFilled,
  MinusOutlined,
  PlusOutlined,
  SearchOutlined,
  UpOutlined,
} from "@ant-design/icons";
import { App, Alert, Button, Empty, Input, Modal, Popover, Skeleton, Space, Tooltip, Typography } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import pdfjsWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

import { API_BASE_URL, ApiClientError, authHeaders } from "@/api/client";
import { useMyNotes } from "@/hooks/useMyNotes";
import { personalNoteService } from "@/services/personalNoteService";
import type { DocumentItem, InkStroke, PersonalNote } from "@/types";

// pdfjs cần cmaps/standard_fonts/wasm để vẽ chữ khi font không nhúng trong PDF và giải mã ảnh nhúng
// (JBIG2/JPEG2000 — rất phổ biến trong file PDF scan). Thiếu bộ này khiến các trang PDF dạng ảnh
// scan render ra HOÀN TOÀN TRẮNG mà không có lỗi nào lọt ra console (pdfjs tự nuốt lỗi giải mã ảnh
// nội bộ). Vite hash tên file khi bundle qua `?url` nên không dùng cách đó cho cả thư mục được (pdfjs
// tự ghép tên file gốc vào cMapUrl/standardFontDataUrl/wasmUrl) — copy nguyên thư mục từ
// node_modules/pdfjs-dist vào public/pdfjs/ (xem README ở đó) và trỏ thẳng qua đường dẫn tĩnh.
const PDFJS_CMAP_URL = "/pdfjs/cmaps/";
const PDFJS_STANDARD_FONT_URL = "/pdfjs/standard_fonts/";
const PDFJS_WASM_URL = "/pdfjs/wasm/";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

const { TextArea, Search } = Input;
const { Text } = Typography;

// Chiều rộng trang PDF ở mức zoom 100% khi màn hình đủ rộng — trên màn hẹp hơn, tính lại nhỏ hơn
// dựa theo viewportWidth (xem bên dưới) để không tràn ra ngoài modal.
const PAGE_TARGET_WIDTH_MAX = 760;
const SIDEBAR_WIDTH = 280;
const NARROW_BREAKPOINT = 900;
// Kéo nhỏ hơn ngưỡng này (theo % kích thước trang) coi như click đơn thuần → ghim 1 điểm, không
// tô vùng — tránh việc tay/chuột hơi rung khi định bấm 1 điểm lại vô tình tạo ra vùng tô tí hin.
const MIN_HIGHLIGHT_SIZE = 0.01;
const HIGHLIGHT_COLOR = "rgba(255, 214, 0, 0.35)";
const HIGHLIGHT_BORDER = "1px solid rgba(250, 173, 20, 0.9)";
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 3;
const ZOOM_STEP = 1.2;
const SEARCH_DEBOUNCE_MS = 400;

interface PageSize {
  width: number;
  height: number;
}

interface PageRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const isHighlightRect = (width?: number | null, height?: number | null) =>
  !!width && !!height && width > 0 && height > 0;

interface DocumentAnnotationViewerProps {
  open: boolean;
  meetingId: number;
  document: DocumentItem | null;
  onClose: () => void;
  /** Mở sẵn tới đúng ghi chú này (cuộn tới trang + mở popover) — dùng khi nhảy từ NotesTab sang.
   * Chỉ áp dụng 1 lần mỗi khi modal mở (destroyOnHidden nên mỗi lần mở là 1 mount mới). */
  focusNoteId?: number;
}

export function DocumentAnnotationViewer({
  open,
  meetingId,
  document,
  onClose,
  focusNoteId,
}: DocumentAnnotationViewerProps) {
  const { message: messageApi, modal } = App.useApp();
  const queryClient = useQueryClient();
  const containerRef = useRef<HTMLDivElement>(null);
  const hasFocusedRef = useRef(false);
  const pageElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const pageTextCacheRef = useRef<Map<number, string>>(new Map());

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [visiblePage, setVisiblePage] = useState(1);
  const [zoom, setZoom] = useState(1);
  // Nét bút / tô sáng vẽ trên app điện thoại — web chỉ hiện (bật/tắt được), không sửa.
  const [showInk, setShowInk] = useState(true);
  const inkQuery = useQuery({
    queryKey: ["document-ink", meetingId, document?.id],
    queryFn: () => personalNoteService.ink(meetingId, document!.id),
    enabled: open && !!document,
    staleTime: 0,
  });
  const inkByPage = useMemo(() => {
    const map = new Map<number, InkStroke[]>();
    for (const p of inkQuery.data ?? []) if (p.strokes?.length) map.set(p.page_number, p.strokes);
    return map;
  }, [inkQuery.data]);
  const inkCount = useMemo(() => [...inkByPage.values()].reduce((n, list) => n + list.length, 0), [inkByPage]);
  // Kích thước trang 1 CHƯA scale (đo 1 lần lúc tải xong) — baseScale/baseSize tính lại (không phải
  // state riêng) mỗi khi đổi kích thước màn hình, xem bên dưới.
  const [unscaledFirstPage, setUnscaledFirstPage] = useState<PageSize | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Theo dõi bề rộng viewport để modal + khung xem PDF tự co giãn — trước đây cố định 760px/280px
  // nên tràn ra ngoài trên màn hẹp (vd tablet dọc). Tính lại mỗi khi resize/xoay màn hình.
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const isNarrow = viewportWidth < NARROW_BREAKPOINT;
  const modalWidth = Math.min(viewportWidth * 0.96, PAGE_TARGET_WIDTH_MAX + SIDEBAR_WIDTH + 120);
  // Ngân sách chiều rộng còn lại cho khung xem PDF sau khi trừ padding modal/khung + sidebar (nếu
  // sidebar còn nằm cùng hàng — màn hẹp thì sidebar đã rớt xuống dưới, không cần trừ nữa).
  const viewerBudget = modalWidth - 48 - 24 - (isNarrow ? 0 : SIDEBAR_WIDTH + 16);
  const pageTargetWidth = Math.max(240, Math.min(PAGE_TARGET_WIDTH_MAX, viewerBudget));
  // Modal luôn cao đúng bằng viewport (trừ lề) và KHÔNG tự cao thêm theo nội dung: chỉ khung PDF
  // (và danh sách ghi chú) cuộn bên trong, còn trang/modal đứng yên — trước đây khung PDF 72vh +
  // header + toolbar + padding vượt quá viewport nên phải cuộn cả trang mới thấy hết modal.
  const MODAL_VERTICAL_MARGIN = isNarrow ? 8 : 24;

  const baseScale = unscaledFirstPage ? pageTargetWidth / unscaledFirstPage.width : 1;
  const baseSize: PageSize | null = unscaledFirstPage
    ? { width: pageTargetWidth, height: unscaledFirstPage.height * baseScale }
    : null;

  const [searchQuery, setSearchQuery] = useState("");
  const [searchMatches, setSearchMatches] = useState<number[] | null>(null);
  const [searchIndex, setSearchIndex] = useState(0);
  const [searching, setSearching] = useState(false);

  const [draftPin, setDraftPin] = useState<(PageRect & { page: number }) | null>(null);
  const [draftContent, setDraftContent] = useState("");
  const [openPinId, setOpenPinId] = useState<number | "draft" | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingContent, setEditingContent] = useState("");

  const documentId = document?.id;
  const { data: notes } = useMyNotes(meetingId, documentId);
  const pinsByPage = useMemo(() => {
    const map = new Map<number, PersonalNote[]>();
    for (const note of notes ?? []) {
      if (note.page_number == null || note.pos_x == null || note.pos_y == null) continue;
      const list = map.get(note.page_number) ?? [];
      list.push(note);
      map.set(note.page_number, list);
    }
    return map;
  }, [notes]);
  const pinnedNotesSorted = useMemo(
    () =>
      (notes ?? [])
        .filter((n): n is PersonalNote & { page_number: number } => n.page_number != null)
        .sort((a, b) => a.page_number - b.page_number || a.id - b.id),
    [notes],
  );

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["notes", meetingId, documentId ?? null] });

  // Nạp file PDF trực tiếp qua pdfjs (kèm Authorization header, KHÔNG qua axios) mỗi khi mở modal
  // cho 1 tài liệu mới — pdfjs tự dùng Range request tải theo từng phần, không bị giới hạn bởi
  // timeout mặc định của axios (xem client.ts), phù hợp với file vài chục/trăm MB.
  useEffect(() => {
    if (!open || !document) return;
    let cancelled = false;

    setLoading(true);
    setError(null);
    setVisiblePage(1);
    setZoom(1);
    setPdfDoc(null);
    setUnscaledFirstPage(null);
    setSearchQuery("");
    setSearchMatches(null);
    pageTextCacheRef.current.clear();

    const loadingTask = pdfjsLib.getDocument({
      url: `${API_BASE_URL}/meetings/${meetingId}/documents/${document.id}/file`,
      withCredentials: true, // web: cookie phiên đăng nhập
      httpHeaders: authHeaders(), // trang họp nhúng trong app: token app đưa vào
      cMapUrl: PDFJS_CMAP_URL,
      cMapPacked: true,
      standardFontDataUrl: PDFJS_STANDARD_FONT_URL,
      wasmUrl: PDFJS_WASM_URL,
    });

    loadingTask.promise
      .then(async (doc) => {
        if (cancelled) return;
        const firstPage = await doc.getPage(1);
        if (cancelled) return;
        const unscaled = firstPage.getViewport({ scale: 1 });
        setUnscaledFirstPage({ width: unscaled.width, height: unscaled.height });
        setPdfDoc(doc);
        setNumPages(doc.numPages);
      })
      .catch((err) => {
        if (!cancelled) {
          console.error("Không tải được PDF để xem trực tiếp:", err);
          setError(
            'Không mở được tài liệu để xem trực tiếp — có thể do file quá lớn, mất kết nối, hoặc file không phải PDF hợp lệ. Bạn vẫn có thể tải file về bằng nút "Tải file".',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      loadingTask.destroy();
    };
  }, [open, document, meetingId]);

  useEffect(() => {
    if (!open) {
      setPdfDoc(null);
      setNumPages(0);
      setDraftPin(null);
      setOpenPinId(null);
      setEditingId(null);
    }
  }, [open]);

  // Tìm kiếm nội dung — tách text từng trang qua getTextContent() của pdfjs (có cache lại, tránh
  // trích xuất lại khi tìm từ khoá khác trên cùng tài liệu), so khớp theo kiểu chứa chuỗi con,
  // không phân biệt hoa/thường. Chỉ nhảy tới ĐÚNG TRANG có khớp, chưa bôi đậm đúng vị trí chữ trong
  // trang (cần tính bounding box từng item — để sau nếu cần).
  useEffect(() => {
    if (!pdfDoc || !searchQuery.trim()) {
      setSearchMatches(null);
      setSearchIndex(0);
      return;
    }
    let cancelled = false;
    const query = searchQuery.trim().toLowerCase();

    const handle = window.setTimeout(async () => {
      setSearching(true);
      const matches: number[] = [];
      for (let p = 1; p <= numPages; p++) {
        if (cancelled) return;
        let text = pageTextCacheRef.current.get(p);
        if (text === undefined) {
          try {
            const page = await pdfDoc.getPage(p);
            const content = await page.getTextContent();
            text = content.items.map((it) => ("str" in it ? it.str : "")).join(" ").toLowerCase();
          } catch {
            text = "";
          }
          pageTextCacheRef.current.set(p, text);
        }
        if (text.includes(query)) matches.push(p);
      }
      if (!cancelled) {
        setSearchMatches(matches);
        setSearchIndex(0);
        setSearching(false);
      }
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [searchQuery, pdfDoc, numPages]);

  useEffect(() => {
    if (!searchMatches || searchMatches.length === 0) return;
    const page = searchMatches[searchIndex];
    pageElsRef.current.get(page)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [searchMatches, searchIndex]);

  const createMutation = useMutation({
    mutationFn: () => {
      if (!draftPin || !documentId) throw new Error("Chưa chọn vị trí ghim.");
      return personalNoteService.create(meetingId, draftContent.trim(), documentId, {
        pageNumber: draftPin.page,
        posX: draftPin.x,
        posY: draftPin.y,
        ...(isHighlightRect(draftPin.width, draftPin.height) && {
          width: draftPin.width,
          height: draftPin.height,
        }),
      });
    },
    onSuccess: () => {
      messageApi.success("Đã ghim ghi chú.");
      setDraftPin(null);
      setDraftContent("");
      setOpenPinId(null);
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Lưu ghi chú thất bại.");
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, content }: { id: number; content: string }) =>
      personalNoteService.update(meetingId, id, content),
    onSuccess: () => {
      messageApi.success("Đã cập nhật ghi chú.");
      setEditingId(null);
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Cập nhật thất bại.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => personalNoteService.remove(meetingId, id),
    onSuccess: () => {
      messageApi.success("Đã xoá ghi chú.");
      setOpenPinId(null);
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Xoá thất bại.");
    },
  });

  const handlePageInteraction = useCallback((page: number, rect: PageRect) => {
    setDraftPin({ page, ...rect });
    setDraftContent("");
    setOpenPinId("draft");
  }, []);

  const handlePageMount = useCallback((page: number, el: HTMLDivElement | null) => {
    if (el) pageElsRef.current.set(page, el);
    else pageElsRef.current.delete(page);
  }, []);

  const scrollToNote = useCallback((note: PersonalNote) => {
    if (note.page_number == null) return;
    const el = pageElsRef.current.get(note.page_number);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    setEditingId(null);
    // Đợi cuộn xong mới mở popover — mở ngay khi vị trí trang còn đang di chuyển làm popover định
    // vị sai chỗ.
    window.setTimeout(() => setOpenPinId(note.id), 400);
  }, []);

  // Nhảy thẳng tới ghi chú được chỉ định (vd bấm "Xem trên tài liệu" từ NotesTab) — chỉ 1 lần mỗi
  // lượt mở modal, đợi danh sách trang render xong (pageElsRef điền qua onMount của PdfPage) rồi
  // mới cuộn, không thì lỡ mất vì DOM chưa có.
  useEffect(() => {
    if (!focusNoteId || hasFocusedRef.current || !pdfDoc || !notes) return;
    const note = notes.find((n) => n.id === focusNoteId);
    if (!note || note.page_number == null) return;
    hasFocusedRef.current = true;
    window.setTimeout(() => scrollToNote(note), 100);
  }, [focusNoteId, notes, pdfDoc, scrollToNote]);

  const handleDeletePin = (note: PersonalNote) => {
    modal.confirm({
      title: "Xoá ghi chú?",
      content: "Bạn có chắc chắn muốn xoá ghi chú này?",
      okText: "Xoá",
      okButtonProps: { danger: true },
      cancelText: "Đóng",
      onOk: () => deleteMutation.mutateAsync(note.id),
    });
  };

  const goToMatch = (delta: number) => {
    if (!searchMatches || searchMatches.length === 0) return;
    setSearchIndex((i) => (i + delta + searchMatches.length) % searchMatches.length);
  };

  const renderPinMarker = (note: PersonalNote) => {
    const highlighted = isHighlightRect(note.width, note.height);
    return (
      <Popover
        key={note.id}
        trigger="click"
        open={openPinId === note.id}
        onOpenChange={(v) => {
          setOpenPinId(v ? note.id : null);
          if (v) setEditingId(null);
        }}
        content={
          <div style={{ width: 240 }}>
            {editingId === note.id ? (
              <Space orientation="vertical" style={{ width: "100%" }}>
                <TextArea rows={3} value={editingContent} onChange={(e) => setEditingContent(e.target.value)} />
                <Button
                  type="primary"
                  size="small"
                  loading={updateMutation.isPending}
                  onClick={() => updateMutation.mutate({ id: note.id, content: editingContent })}
                >
                  Lưu
                </Button>
              </Space>
            ) : (
              <Space orientation="vertical" style={{ width: "100%" }}>
                <Text>{note.noi_dung}</Text>
                <Space>
                  <Button
                    size="small"
                    onClick={() => {
                      setEditingId(note.id);
                      setEditingContent(note.noi_dung);
                    }}
                  >
                    Sửa
                  </Button>
                  <Button size="small" danger icon={<DeleteOutlined />} onClick={() => handleDeletePin(note)}>
                    Xoá
                  </Button>
                </Space>
              </Space>
            )}
          </div>
        }
      >
        {highlighted ? (
          <div
            role="button"
            tabIndex={0}
            aria-label="Xem ghi chú"
            style={{
              position: "absolute",
              left: `${(note.pos_x ?? 0) * 100}%`,
              top: `${(note.pos_y ?? 0) * 100}%`,
              width: `${(note.width ?? 0) * 100}%`,
              height: `${(note.height ?? 0) * 100}%`,
              background: HIGHLIGHT_COLOR,
              border: HIGHLIGHT_BORDER,
              borderRadius: 2,
              cursor: "pointer",
            }}
          />
        ) : (
          <button
            type="button"
            aria-label="Xem ghi chú"
            style={{
              position: "absolute",
              left: `${(note.pos_x ?? 0) * 100}%`,
              top: `${(note.pos_y ?? 0) * 100}%`,
              transform: "translate(-50%, -100%)",
              border: "none",
              background: "none",
              padding: 8,
              margin: -8,
              cursor: "pointer",
              lineHeight: 0,
            }}
          >
            <MessageFilled style={{ fontSize: 24, color: "#faad14", filter: "drop-shadow(0 1px 2px rgba(0,0,0,.4))" }} />
          </button>
        )}
      </Popover>
    );
  };

  const renderDraftPin = (page: number) => {
    if (!draftPin || draftPin.page !== page) return null;
    const highlighted = isHighlightRect(draftPin.width, draftPin.height);
    return (
      <Popover
        trigger="click"
        open={openPinId === "draft"}
        onOpenChange={(v) => {
          if (!v) {
            setDraftPin(null);
            setOpenPinId(null);
          }
        }}
        content={
          <Space orientation="vertical" style={{ width: 240 }}>
            <TextArea
              rows={3}
              autoFocus
              value={draftContent}
              onChange={(e) => setDraftContent(e.target.value)}
              placeholder={highlighted ? "Viết ghi chú cho vùng vừa tô..." : "Viết ghi chú tại vị trí này..."}
            />
            <Space>
              <Button
                type="primary"
                size="small"
                disabled={!draftContent.trim()}
                loading={createMutation.isPending}
                onClick={() => createMutation.mutate()}
              >
                {highlighted ? "Tô & ghi chú" : "Ghim"}
              </Button>
              <Button
                size="small"
                onClick={() => {
                  setDraftPin(null);
                  setOpenPinId(null);
                }}
              >
                Huỷ
              </Button>
            </Space>
          </Space>
        }
      >
        {highlighted ? (
          <div
            style={{
              position: "absolute",
              left: `${draftPin.x * 100}%`,
              top: `${draftPin.y * 100}%`,
              width: `${draftPin.width * 100}%`,
              height: `${draftPin.height * 100}%`,
              background: HIGHLIGHT_COLOR,
              border: HIGHLIGHT_BORDER,
              borderRadius: 2,
            }}
          />
        ) : (
          <span
            style={{
              position: "absolute",
              left: `${draftPin.x * 100}%`,
              top: `${draftPin.y * 100}%`,
              transform: "translate(-50%, -100%)",
              lineHeight: 0,
            }}
          >
            <MessageFilled style={{ fontSize: 24, color: "#1677ff", filter: "drop-shadow(0 1px 2px rgba(0,0,0,.4))" }} />
          </span>
        )}
      </Popover>
    );
  };

  return (
    <Modal
      title={document ? `Xem & ghi chú: ${document.tieu_de}` : "Xem tài liệu"}
      open={open}
      onCancel={onClose}
      footer={null}
      width={modalWidth}
      centered
      style={{ maxWidth: "100vw", paddingBottom: 0 }}
      styles={{
        container: {
          display: "flex",
          flexDirection: "column",
          height: `calc(100dvh - ${MODAL_VERTICAL_MARGIN * 2}px)`,
          maxHeight: `calc(100dvh - ${MODAL_VERTICAL_MARGIN * 2}px)`,
        },
        body: {
          flex: "1 1 auto",
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        },
      }}
      destroyOnHidden
    >
      <Space orientation="vertical" style={{ width: "100%", marginBottom: 8, flex: "0 0 auto" }} size={4}>
        <Text type="secondary" style={{ fontSize: 12 }}>
          Kéo để tô vàng 1 vùng rồi ghi chú, hoặc click 1 điểm để ghim — chỉ mình bạn xem được.
        </Text>

        <Space style={{ width: "100%", justifyContent: "space-between" }} wrap>
          <Space>
            <Search
              placeholder="Tìm nội dung trong tài liệu..."
              allowClear
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              loading={searching}
              style={{ width: 240 }}
              prefix={<SearchOutlined />}
            />
            {searchQuery.trim() && (
              <Space size={4}>
                <Text type="secondary" style={{ whiteSpace: "nowrap" }}>
                  {searching
                    ? "Đang tìm..."
                    : searchMatches && searchMatches.length > 0
                      ? `${searchIndex + 1}/${searchMatches.length} trang`
                      : "Không tìm thấy"}
                </Text>
                <Button
                  icon={<UpOutlined />}
                  disabled={!searchMatches || searchMatches.length === 0}
                  onClick={() => goToMatch(-1)}
                />
                <Button
                  icon={<DownOutlined />}
                  disabled={!searchMatches || searchMatches.length === 0}
                  onClick={() => goToMatch(1)}
                />
              </Space>
            )}
          </Space>

          <Space>
            <Button
              icon={<MinusOutlined />}
              disabled={zoom <= ZOOM_MIN}
              onClick={() => setZoom((z) => Math.max(ZOOM_MIN, z / ZOOM_STEP))}
            />
            <Text style={{ minWidth: 44, textAlign: "center" }}>{Math.round(zoom * 100)}%</Text>
            <Button
              icon={<PlusOutlined />}
              disabled={zoom >= ZOOM_MAX}
              onClick={() => setZoom((z) => Math.min(ZOOM_MAX, z * ZOOM_STEP))}
            />
            {numPages > 1 && (
              <Text strong style={{ whiteSpace: "nowrap", marginLeft: 8 }}>
                Trang {visiblePage}/{numPages}
              </Text>
            )}
            {inkCount > 0 && (
              <Tooltip title={showInk ? "Ẩn nét bút / tô sáng vẽ trên điện thoại" : "Hiện nét bút / tô sáng vẽ trên điện thoại"}>
                <Button
                  icon={<HighlightOutlined />}
                  type={showInk ? "primary" : "default"}
                  ghost={showInk}
                  onClick={() => setShowInk((v) => !v)}
                  style={{ marginLeft: 8 }}
                >
                  Nét vẽ từ điện thoại ({inkCount})
                </Button>
              </Tooltip>
            )}
          </Space>
        </Space>
      </Space>

      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 8, flex: "0 0 auto" }} />}

      {loading ? (
        <Skeleton active />
      ) : !error && pdfDoc && baseSize ? (
        <div
          style={{
            display: "flex",
            flexDirection: isNarrow ? "column" : "row",
            gap: 12,
            alignItems: "stretch",
            flex: "1 1 auto",
            minHeight: 0,
          }}
        >
          <div
            ref={containerRef}
            style={{
              flex: "1 1 auto",
              minHeight: 0,
              minWidth: 0,
              overflowY: "auto",
              overflowX: "auto",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 12,
              background: "#f5f5f5",
              padding: 12,
              borderRadius: 8,
            }}
          >
            {Array.from({ length: numPages }, (_, i) => i + 1).map((pageNumber) => (
              <PdfPage
                key={pageNumber}
                pdfDoc={pdfDoc}
                pageNumber={pageNumber}
                scale={baseScale * zoom}
                baseSize={{ width: baseSize.width * zoom, height: baseSize.height * zoom }}
                containerRef={containerRef}
                onVisible={setVisiblePage}
                onPageInteraction={handlePageInteraction}
                onMount={handlePageMount}
                highlightSearch={!!searchMatches?.includes(pageNumber)}
                ink={showInk ? inkByPage.get(pageNumber) : undefined}
              >
                {(pinsByPage.get(pageNumber) ?? []).map(renderPinMarker)}
                {renderDraftPin(pageNumber)}
              </PdfPage>
            ))}
          </div>

          <div
            style={{
              width: isNarrow ? "100%" : SIDEBAR_WIDTH,
              flex: "0 0 auto",
              display: "flex",
              flexDirection: "column",
              minHeight: 0,
              maxHeight: isNarrow ? "30vh" : undefined,
            }}
          >
            <Text strong style={{ display: "block", marginBottom: 8, flex: "0 0 auto" }}>
              Ghi chú đã ghim ({pinnedNotesSorted.length})
            </Text>
            {pinnedNotesSorted.length === 0 ? (
              <Empty
                description="Chưa có ghi chú nào được ghim."
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                style={{ marginTop: 24 }}
              />
            ) : (
              <div
                style={{
                  flex: "1 1 auto",
                  minHeight: 0,
                  overflowY: "auto",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                {pinnedNotesSorted.map((note) => (
                  <div
                    key={note.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => scrollToNote(note)}
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 4,
                      textAlign: "left",
                      border: "1px solid var(--ant-color-border, #d9d9d9)",
                      borderRadius: 8,
                      padding: "8px 4px 8px 10px",
                      background: openPinId === note.id ? "#fffbe6" : "#fff",
                      cursor: "pointer",
                    }}
                  >
                    <div style={{ flex: "1 1 auto", minWidth: 0 }}>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        Trang {note.page_number}
                      </Text>
                      <div
                        style={{
                          overflow: "hidden",
                          display: "-webkit-box",
                          WebkitLineClamp: 3,
                          WebkitBoxOrient: "vertical",
                        }}
                      >
                        {note.noi_dung}
                      </div>
                    </div>
                    <Button
                      type="text"
                      danger
                      size="large"
                      icon={<DeleteOutlined />}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeletePin(note);
                      }}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : !error ? (
        <Empty description="Không có nội dung để hiển thị." />
      ) : null}
    </Modal>
  );
}

interface PdfPageProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  baseSize: PageSize;
  containerRef: React.RefObject<HTMLDivElement | null>;
  onVisible: (pageNumber: number) => void;
  onPageInteraction: (pageNumber: number, rect: PageRect) => void;
  onMount: (pageNumber: number, el: HTMLDivElement | null) => void;
  /** Trang này có khớp từ khoá tìm kiếm hiện tại — viền vàng nổi bật để dễ nhận ra khi cuộn tới. */
  highlightSearch?: boolean;
  /** Nét vẽ trên app của trang này (đã lọc theo nút bật/tắt). */
  ink?: InkStroke[];
  children?: React.ReactNode;
}

/** 1 trang PDF trong danh sách cuộn liên tục — chỉ thực sự render (tốn CPU/canvas) khi lọt vào gần
 * vùng nhìn thấy của `containerRef` lần đầu tiên; sau đó vẽ lại mỗi khi đổi mức zoom (`scale`). */
function PdfPage({
  pdfDoc,
  pageNumber,
  scale,
  baseSize,
  containerRef,
  onVisible,
  onPageInteraction,
  onMount,
  highlightSearch,
  ink,
  children,
}: PdfPageProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const renderTaskRef = useRef<ReturnType<PDFPageProxy["render"]> | null>(null);
  const [shouldRender, setShouldRender] = useState(false);
  const [size, setSize] = useState<PageSize>(baseSize);
  const [dragRect, setDragRect] = useState<PageRect | null>(null);
  const [renderError, setRenderError] = useState(false);

  useEffect(() => {
    onMount(pageNumber, wrapperRef.current);
    return () => onMount(pageNumber, null);
  }, [pageNumber, onMount]);

  // Lần đầu trang lọt gần vùng nhìn thấy thì bắt đầu render — giữ nguyên `shouldRender` từ đó về
  // sau (không tắt lại khi cuộn ra khỏi vùng nhìn thấy) để không phải render lại từ đầu liên tục.
  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          if (entry.intersectionRatio >= 0.5) onVisible(pageNumber);
          setShouldRender(true);
        }
      },
      { root: containerRef.current, rootMargin: "600px 0px", threshold: [0, 0.5] },
    );
    observer.observe(wrapper);
    return () => observer.disconnect();
  }, [pageNumber, containerRef, onVisible]);

  // Vẽ lại canvas mỗi khi đã tới lượt render VÀ mỗi khi đổi scale (zoom in/out) — pdfjs cache sẵn
  // trang đã lấy trước đó nên gọi getPage() lại không tốn kém, chỉ render (rasterize) lại thôi.
  useEffect(() => {
    if (!shouldRender) return;
    let cancelled = false;
    setRenderError(false);

    pdfDoc
      .getPage(pageNumber)
      .then(async (page) => {
        if (cancelled) return;
        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        setSize({ width: viewport.width, height: viewport.height });
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        // Huỷ lượt vẽ trước đó (nếu còn dang dở) trước khi vẽ lại — trước đây không track/huỷ nên
        // đổi scale (vd zoom, hoặc viewportWidth đổi ngay sau khi mount) trong lúc đang vẽ khiến
        // render() gọi chồng lên nhau trên cùng 1 canvas, lỗi bị nuốt (không có .catch) và trang
        // vĩnh viễn trắng trơn không rõ nguyên nhân.
        renderTaskRef.current?.cancel();
        const task = page.render({ canvas, canvasContext: ctx, viewport });
        renderTaskRef.current = task;
        await task.promise;
        if (renderTaskRef.current === task) renderTaskRef.current = null;
      })
      .catch((err) => {
        if (cancelled || err?.name === "RenderingCancelledException") return;
        console.error(`Không vẽ được trang ${pageNumber}:`, err);
        setRenderError(true);
      });

    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
    };
  }, [shouldRender, pdfDoc, pageNumber, scale]);

  const relativePoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y } = relativePoint(e);
    dragStartRef.current = { x, y };
    setDragRect({ x, y, width: 0, height: 0 });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragStartRef.current) return;
    const { x, y } = relativePoint(e);
    const { x: startX, y: startY } = dragStartRef.current;
    setDragRect({
      x: Math.min(startX, x),
      y: Math.min(startY, y),
      width: Math.abs(x - startX),
      height: Math.abs(y - startY),
    });
  };

  const finishDrag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const start = dragStartRef.current;
    dragStartRef.current = null;
    setDragRect(null);
    if (!start) return;

    const { x, y } = relativePoint(e);
    const rectX = Math.min(start.x, x);
    const rectY = Math.min(start.y, y);
    const rectW = Math.abs(x - start.x);
    const rectH = Math.abs(y - start.y);

    if (rectW < MIN_HIGHLIGHT_SIZE || rectH < MIN_HIGHLIGHT_SIZE) {
      onPageInteraction(pageNumber, { x: start.x, y: start.y, width: 0, height: 0 });
    } else {
      onPageInteraction(pageNumber, { x: rectX, y: rectY, width: rectW, height: rectH });
    }
  };

  return (
    <div
      ref={wrapperRef}
      style={{ position: "relative", width: size.width, height: size.height, flexShrink: 0 }}
    >
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={() => {
          dragStartRef.current = null;
          setDragRect(null);
        }}
        style={{
          width: "100%",
          height: "100%",
          display: "block",
          cursor: "crosshair",
          background: "#fff",
          border: highlightSearch
            ? "3px solid #faad14"
            : "1px solid var(--ant-color-border, #d9d9d9)",
          touchAction: "none",
        }}
      />
      {renderError && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
            padding: 16,
            color: "#ff4d4f",
            background: "rgba(255,255,255,0.9)",
            pointerEvents: "none",
          }}
        >
          Không vẽ được trang {pageNumber}.
        </div>
      )}
      {dragRect && (
        <div
          style={{
            position: "absolute",
            left: `${dragRect.x * 100}%`,
            top: `${dragRect.y * 100}%`,
            width: `${dragRect.width * 100}%`,
            height: `${dragRect.height * 100}%`,
            background: HIGHLIGHT_COLOR,
            border: HIGHLIGHT_BORDER,
            borderRadius: 2,
            pointerEvents: "none",
          }}
        />
      )}
      {ink && ink.length > 0 && <InkLayer strokes={ink} width={size.width} height={size.height} />}
      {children}
    </div>
  );
}

/**
 * Nét bút / tô sáng vẽ trên app, vẽ lại y như app (components/document/PdfAnnotator.tsx): khung SVG rộng 1000
 * đơn vị, cao theo đúng tỉ lệ trang, x × 1000, y × cao, độ dày nét theo bề rộng trang; tô sáng trong 38% và
 * hoà trộn kiểu multiply để chữ bên dưới vẫn đọc được. Chỉ xem — không bắt chuột.
 */
function InkLayer({ strokes, width, height }: { strokes: InkStroke[]; width: number; height: number }) {
  const h = width > 0 ? (1000 * height) / width : 1414;
  const pathD = (pts: [number, number][]) => {
    if (!pts.length) return "";
    let d = `M${(pts[0][0] * 1000).toFixed(1)} ${(pts[0][1] * h).toFixed(1)}`;
    if (pts.length === 1) d += "l0.1 0";
    for (let i = 1; i < pts.length; i += 1) d += `L${(pts[i][0] * 1000).toFixed(1)} ${(pts[i][1] * h).toFixed(1)}`;
    return d;
  };
  return (
    <svg
      viewBox={`0 0 1000 ${h.toFixed(1)}`}
      preserveAspectRatio="none"
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
    >
      {strokes.map((s, i) => (
        <path
          key={i}
          d={pathD(s.points)}
          fill="none"
          stroke={s.color}
          strokeWidth={(s.width * 1000).toFixed(2)}
          strokeLinejoin="round"
          strokeLinecap={s.tool === "highlighter" ? "square" : "round"}
          strokeOpacity={s.tool === "highlighter" ? 0.38 : 1}
          style={s.tool === "highlighter" ? { mixBlendMode: "multiply" } : undefined}
        />
      ))}
    </svg>
  );
}
