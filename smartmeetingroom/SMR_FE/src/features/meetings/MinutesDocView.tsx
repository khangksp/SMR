import { useEffect } from "react";

import type { MinutesBlock, MinutesMeta, MinutesMetaText } from "@/types";
import { suggestTaskName } from "@/utils/taskText";

/** Toàn văn biên bản (chỉ xem) dựng từ các đoạn của trang Soạn biên bản: tab Biên bản cho mọi người dự họp.
 * HTML trong đoạn đã được máy chủ lọc (chỉ b/i/u/s/br/span màu, xem SMR_BE app/helpers/RichText.py). */

const LIST_MARK = { dash: "-", dot: "•", plus: "+" } as const;

function parseTable(text: string): string[][] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("|") && !/^\|[\s|:-]+\|$/.test(l))
    .map((l) =>
      l
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((c) => c.trim()),
    );
}

function Field({ meta, k, className }: { meta: MinutesMeta; k: keyof MinutesMetaText; className?: string }) {
  const html = meta.html?.[k];
  const style = meta.align?.[k] ? { textAlign: meta.align[k] } : undefined;
  if (!html && !meta[k]) return null;
  return html ? (
    <div className={className} style={style} dangerouslySetInnerHTML={{ __html: html }} />
  ) : (
    <div className={className} style={style}>
      {meta[k]}
    </div>
  );
}

function roleNames(b: MinutesBlock, role: string) {
  return [...new Set(b.assignees.filter((a) => a.vai_tro === role).map((a) => a.ho_va_ten))].join(", ");
}

export function MinutesDocView({
  meta,
  blocks,
  focusBlock,
  showTasks = true,
}: {
  meta: MinutesMeta;
  blocks: MinutesBlock[];
  focusBlock?: string | null;
  showTasks?: boolean;
}) {
  useEffect(() => {
    if (!focusBlock) return;
    const t = window.setTimeout(
      () => document.getElementById(`doc-blk-${focusBlock}`)?.scrollIntoView({ behavior: "smooth", block: "center" }),
      150,
    );
    return () => window.clearTimeout(t);
  }, [focusBlock]);

  return (
    <div className="md-doc">
      <div className="md-doc__cols">
        <div>
          <Field meta={meta} k="co_quan" className="md-c md-up" />
          <Field meta={meta} k="don_vi" className="md-c md-up md-b" />
          <div className="md-rule" />
          <Field meta={meta} k="so_hieu" className="md-c" />
        </div>
        <div>
          <div className="md-c md-b">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
          <div className="md-c md-b md-u">Độc lập – Tự do – Hạnh phúc</div>
        </div>
      </div>
      <Field meta={meta} k="dia_danh_ngay" className="md-r md-i md-gap" />
      <Field meta={meta} k="tieu_de" className="md-c md-b md-title" />
      <Field meta={meta} k="phu_de" className="md-c md-b md-gap" />

      {blocks.map((b) => {
        const cls = [
          "md-blk",
          `md-blk--${b.loai}`,
          b.assignees.length && b.loai === "noi_dung" ? "md-blk--task" : "",
          focusBlock === b.id ? "is-focus" : "",
        ].join(" ");
        if (b.loai === "bang") {
          const rows = parseTable(b.text);
          return (
            <div key={b.id} id={`doc-blk-${b.id}`} className={cls}>
              <table className="md-table">
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i}>
                      {r.map((c, j) => {
                        const html = b.cells_html?.[i]?.[j];
                        const Tag = i === 0 ? "th" : "td";
                        return html ? (
                          <Tag key={j} style={{ textAlign: b.cell_align?.[i]?.[j] ?? undefined, background: b.cell_bg?.[i]?.[j] ?? undefined }} dangerouslySetInnerHTML={{ __html: html }} />
                        ) : (
                          <Tag key={j} style={{ textAlign: b.cell_align?.[i]?.[j] ?? undefined, background: b.cell_bg?.[i]?.[j] ?? undefined }}>
                            {c}
                          </Tag>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        const style = {
          textAlign: b.align ?? undefined,
          paddingLeft: b.indent ? `${Math.max(0, b.indent.left)}cm` : undefined,
          textIndent: b.indent ? `${b.indent.first}cm` : b.loai === "noi_dung" && !b.list ? "1cm" : undefined,
        };
        return (
          <div key={b.id} id={`doc-blk-${b.id}`} className={cls}>
            <div className={`md-text${b.list ? " md-list" : ""}`} data-mark={b.list ? LIST_MARK[b.list] : undefined} style={style}>
              {b.html ? <span dangerouslySetInnerHTML={{ __html: b.html }} /> : b.text}
            </div>
            {showTasks && b.loai === "noi_dung" && b.assignees.length > 0 && (
              <div className="md-task">
                <b>{b.cong_viec?.trim() || suggestTaskName(b.text)}</b>
                {roleNames(b, "R") && <span>Thực hiện: {roleNames(b, "R")}</span>}
                {roleNames(b, "A") && <span>Chịu trách nhiệm: {roleNames(b, "A")}</span>}
                {b.thoi_han && <span>Hạn: {b.thoi_han.split("-").reverse().join("/")}</span>}
              </div>
            )}
          </div>
        );
      })}

      <Field meta={meta} k="ket_thuc" className="md-gap md-ind" />
      <div className="md-doc__cols md-sign">
        {(
          [
            ["chuc_danh_trai", "ky_trai"],
            ["chuc_danh_phai", "ky_phai"],
          ] as const
        ).map(([title, name]) => (
          <div key={title}>
            <Field meta={meta} k={title} className="md-c md-b md-up" />
            <div className="md-c md-i">(Ký và ghi rõ họ tên)</div>
            <div className="md-sign__space" />
            <Field meta={meta} k={name} className="md-c md-b" />
          </div>
        ))}
      </div>
      <div className="md-nhan">
        <div className="md-b md-i">Nơi nhận:</div>
        <Field meta={meta} k="noi_nhan" className="md-small" />
      </div>
    </div>
  );
}
