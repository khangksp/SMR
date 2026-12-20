import { useEffect, useState } from "react";
import { FileTextOutlined } from "@ant-design/icons";
import { Tooltip } from "antd";

import { useAgendaItems } from "@/hooks/useAgendaItems";
import { useDocuments } from "@/hooks/useDocuments";
import type { DocumentItem } from "@/types";

import { DocumentAnnotationViewer } from "./DocumentAnnotationViewer";
import { DocumentClipboard } from "./DocumentClipboard";

/**
 * Ô "vật phẩm" Tài liệu nổi ở mép trái màn Trong cuộc họp — bấm (hoặc phím 1) là cầm KẸP TÀI LIỆU lên xem ngay
 * trên màn họp: tờ "Chương trình họp" (nghị sự) + từng tài liệu, lật trang tới / lui, "Nhìn quanh phòng" để
 * hạ tài liệu xuống xem phòng 3D. Số trên ô = số tờ trong kẹp (tài liệu + chương trình họp nếu có).
 * Trong kẹp có nút mở trình xem & ghi chú (PDF) — hộp thoại đó gắn vào trang nên thoát toàn màn hình trước.
 */
export function StageItemDock({ meetingId, compact = false }: { meetingId: number; /** Điện thoại: nút tròn nhỏ góc trên phải. */ compact?: boolean }) {
  const { data: documents } = useDocuments(meetingId);
  const { data: agenda } = useAgendaItems(meetingId);
  const [open, setOpen] = useState(false);
  const [viewDoc, setViewDoc] = useState<DocumentItem | null>(null);

  const docs = documents ?? [];
  const items = agenda ?? [];
  const count = docs.length + (items.length ? 1 : 0);

  // Phím tắt kiểu thanh đồ trong game: 1 = cầm kẹp tài liệu. Bỏ qua khi đang gõ chữ.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || viewDoc || open) return;
      if (e.key === "1" && count > 0) setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [viewDoc, open, count]);

  const annotate = async (doc: DocumentItem) => {
    setOpen(false);
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
    setViewDoc(doc);
  };

  return (
    <>
      <div
        className="stage-dock"
        style={
          compact
            ? { position: "absolute", right: 10, top: 8, zIndex: 5 }
            : { position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", zIndex: 5 }
        }
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <Tooltip
          title={count ? "Tài liệu & chương trình họp (phím 1)" : "Cuộc họp chưa có tài liệu"}
          placement={compact ? "left" : "right"}
        >
          <button
            type="button"
            onClick={() => count > 0 && setOpen(true)}
            aria-label="Tài liệu"
            disabled={count === 0}
            style={{
              position: "relative",
              width: compact ? 36 : 58,
              height: compact ? 36 : 58,
              borderRadius: compact ? 18 : 14,
              border: `1px solid ${open ? "#ff7875" : "rgba(255,255,255,0.16)"}`,
              background: open ? "rgba(173,23,28,0.85)" : "rgba(20,20,24,0.72)",
              backdropFilter: "blur(8px)",
              color: count ? "#fff" : "rgba(255,255,255,0.35)",
              cursor: count ? "pointer" : "default",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 2,
              boxShadow: "0 4px 14px rgba(0,0,0,0.35)",
            }}
          >
            <FileTextOutlined style={{ fontSize: compact ? 16 : 20 }} />
            {!compact && (
              <>
                <span style={{ fontSize: 10, color: "rgba(255,255,255,0.85)" }}>Tài liệu</span>
                <span style={{ position: "absolute", top: 3, left: 6, fontSize: 9, color: "rgba(255,255,255,0.45)", fontWeight: 700 }}>1</span>
              </>
            )}
            {count > 0 && (
              <span
                style={{
                  position: "absolute",
                  top: compact ? -4 : -6,
                  right: compact ? -4 : -6,
                  minWidth: compact ? 16 : 18,
                  height: compact ? 16 : 18,
                  padding: "0 5px",
                  borderRadius: 9,
                  background: "#ff4d4f",
                  color: "#fff",
                  fontSize: 11,
                  fontWeight: 700,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  border: "2px solid #0b0b0d",
                }}
              >
                {count}
              </span>
            )}
          </button>
        </Tooltip>
      </div>

      <DocumentClipboard
        meetingId={meetingId}
        open={open}
        documents={docs}
        agenda={items}
        onClose={() => setOpen(false)}
        onAnnotate={annotate}
        compact={compact}
      />
      <DocumentAnnotationViewer open={!!viewDoc} meetingId={meetingId} document={viewDoc} onClose={() => setViewDoc(null)} />
    </>
  );
}
