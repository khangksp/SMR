import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * Biểu đồ nhỏ cho trang Truy cập — SVG thuần (dự án không có thư viện biểu đồ, không đáng thêm cả gói cho vài hình).
 * Quy ước: một màu xanh cho dữ liệu (thang xanh nhạt → đậm cho bản đồ nhiệt), chữ luôn màu chữ (không tô màu dữ
 * liệu), lưới mảnh, cột ≤ 24px bo 4px đầu cột, đường 2px; rê chuột vào cột / ô / điểm là hiện số chính xác.
 */

export const CHART = {
  bar: "#257de0",
  barHover: "#1b64be",
  grid: "#e7e7e7",
  baseline: "#c2c2c2",
  text: "#191919",
  muted: "#666666",
  empty: "#f1f1f3",
  critical: "#dc3c3d",
};
/** Thang tuần tự một màu (xanh 100 → 700) — ô càng đậm càng nhiều. */
export const RAMP = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Bước chia trục "đẹp" (1, 2, 5 × 10ⁿ), chỉ số nguyên. */
function niceTicks(max: number, count = 4) {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? pow * 10);
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(Math.round(v));
  return ticks;
}

const fmt = (n: number) => n.toLocaleString("vi-VN");

/** Khung chú thích nổi khi rê chuột — nội dung là chữ thường (React tự thoát ký tự). */
function Tip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(160);
  useEffect(() => {
    if (ref.current) setW(ref.current.offsetWidth);
  });
  const left = Math.max(0, Math.min(x - w / 2, width - w));
  return (
    <div
      ref={ref}
      role="tooltip"
      style={{
        position: "absolute",
        left,
        top: Math.max(0, y),
        transform: "translateY(-100%)",
        pointerEvents: "none",
        background: "#fff",
        border: "1px solid #e5e7eb",
        boxShadow: "0 4px 14px rgba(0,0,0,.10)",
        borderRadius: 8,
        padding: "6px 10px",
        fontSize: 12.5,
        color: CHART.text,
        whiteSpace: "nowrap",
        zIndex: 2,
      }}
    >
      {children}
    </div>
  );
}

/** Đường dẫn cột bo 4px ở đầu cột, vuông ở chân (đáy). */
function barPath(x: number, y: number, w: number, h: number) {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

export interface BarDatum {
  key: string;
  /** nhãn trục ngang */
  label: string;
  value: number;
  /** dòng tiêu đề trong khung rê chuột */
  title: string;
  /** dòng phụ trong khung rê chuột */
  extra?: string;
}

/** Cột theo ngày — một chuỗi số liệu, ghi số trên cột cao nhất. */
export function DailyBars({ data, unit, height = 210 }: { data: BarDatum[]; unit: string; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const m = { top: 18, right: 6, bottom: 22, left: 34 };
  const iw = Math.max(0, width - m.left - m.right);
  const ih = height - m.top - m.bottom;
  const max = Math.max(0, ...data.map((d) => d.value));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1] || 1;
  const band = data.length ? iw / data.length : 0;
  const bw = Math.max(2, Math.min(24, band * 0.68));
  const y = (v: number) => m.top + ih - (v / top) * ih;
  const every = Math.max(1, Math.ceil((data.length * 44) / Math.max(iw, 1)));
  const maxIdx = max > 0 ? data.findIndex((d) => d.value === max) : -1;
  const h = hover !== null ? data[hover] : null;

  return (
    <div ref={ref} style={{ position: "relative", width: "100%" }} onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={`Biểu đồ cột: ${unit} theo ngày`} style={{ display: "block" }}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={m.left} x2={width - m.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? CHART.baseline : CHART.grid} strokeWidth={1} />
              <text x={m.left - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={CHART.muted}>
                {fmt(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = m.left + band * i + band / 2;
            const bh = (d.value / top) * ih;
            return (
              <g key={d.key}>
                {bh > 0 && (
                  <path d={barPath(cx - bw / 2, y(d.value), bw, bh)} fill={hover === i ? CHART.barHover : CHART.bar} />
                )}
                {i === maxIdx && (
                  <text x={cx} y={y(d.value) - 5} textAnchor="middle" fontSize={11} fontWeight={600} fill={CHART.text}>
                    {fmt(d.value)}
                  </text>
                )}
                {(i % every === 0 || i === data.length - 1) && (i === data.length - 1 || data.length - 1 - i >= every) && (
                  <text x={cx} y={height - 6} textAnchor="middle" fontSize={11} fill={CHART.muted}>
                    {d.label}
                  </text>
                )}
                {/* vùng rê chuột rộng cả cột, cao cả biểu đồ — dễ trỏ hơn cột mảnh */}
                <rect
                  x={m.left + band * i}
                  y={m.top}
                  width={band}
                  height={ih}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                />
              </g>
            );
          })}
        </svg>
      )}
      {h && hover !== null && (
        <Tip x={m.left + band * hover + band / 2} y={y(h.value) - 8} width={width}>
          <div style={{ color: CHART.muted }}>{h.title}</div>
          <div>
            <b>{fmt(h.value)}</b> {unit}
          </div>
          {h.extra && <div style={{ color: CHART.muted }}>{h.extra}</div>}
        </Tip>
      )}
    </div>
  );
}

const WEEKDAYS = ["Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ nhật"];
const WEEKDAYS_SHORT = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

/** Bản đồ nhiệt thứ × giờ (lượt truy cập bắt đầu) — biết giờ nào đông người dùng nhất. */
export function WeekHourHeatmap({ grid, unit }: { grid: number[][]; unit: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<[number, number] | null>(null);
  const labelW = 26;
  const gap = 2;
  const cw = Math.max(6, (width - labelW) / 24);
  const ch = Math.min(22, Math.max(14, cw));
  const height = ch * 7 + 20;
  const max = Math.max(0, ...grid.flat());
  const color = (v: number) => (v <= 0 || max <= 0 ? CHART.empty : RAMP[Math.min(RAMP.length - 1, Math.floor((v / max) * (RAMP.length - 1e-9)))]);

  return (
    <div ref={ref} style={{ position: "relative", width: "100%" }} onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Bản đồ nhiệt lượt truy cập theo thứ và giờ" style={{ display: "block" }}>
          {grid.map((row, d) => (
            <g key={d}>
              <text x={0} y={d * ch + ch / 2} dy="0.32em" fontSize={11} fill={CHART.muted}>
                {WEEKDAYS_SHORT[d]}
              </text>
              {row.map((v, hr) => (
                <rect
                  key={hr}
                  x={labelW + hr * cw}
                  y={d * ch}
                  width={Math.max(1, cw - gap)}
                  height={ch - gap}
                  rx={2}
                  fill={color(v)}
                  stroke={hover && hover[0] === d && hover[1] === hr ? CHART.text : "none"}
                  strokeWidth={1.5}
                  onMouseEnter={() => setHover([d, hr])}
                />
              ))}
            </g>
          ))}
          {[0, 3, 6, 9, 12, 15, 18, 21].map((hr) => (
            <text key={hr} x={labelW + hr * cw} y={height - 4} fontSize={11} fill={CHART.muted}>
              {hr}h
            </text>
          ))}
        </svg>
      )}
      {hover && (
        <Tip x={labelW + hover[1] * cw + cw / 2} y={hover[0] * ch - 6} width={width}>
          <div style={{ color: CHART.muted }}>
            {WEEKDAYS[hover[0]]}, {hover[1]}:00–{hover[1] + 1}:00
          </div>
          <div>
            <b>{fmt(grid[hover[0]][hover[1]])}</b> {unit}
          </div>
        </Tip>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6, fontSize: 11.5, color: CHART.muted }}>
        <span>Ít</span>
        {[CHART.empty, ...RAMP].map((c) => (
          <span key={c} style={{ width: 14, height: 10, borderRadius: 2, background: c, display: "inline-block" }} />
        ))}
        <span>Nhiều{max > 0 ? ` (cao nhất ${fmt(max)})` : ""}</span>
      </div>
    </div>
  );
}

/** Thanh ngang xếp hạng (phần trăm trên tổng) — nhãn và số ghi thẳng cạnh thanh. */
export function RankedBars({
  items,
  unit,
  limit = 6,
}: {
  items: { key: string; label: ReactNode; value: number; hint?: string }[];
  unit: string;
  limit?: number;
}) {
  const total = items.reduce((s, i) => s + i.value, 0);
  const max = Math.max(1, ...items.map((i) => i.value));
  let shown = items.slice(0, limit);
  if (items.length > limit) {
    const rest = items.slice(limit).reduce((s, i) => s + i.value, 0);
    shown = [...shown, { key: "__other", label: "Khác", value: rest }];
  }
  if (!items.length) return <div style={{ color: CHART.muted, fontSize: 13 }}>Chưa có dữ liệu</div>;
  return (
    <div style={{ display: "grid", gap: 7 }}>
      {shown.map((i) => (
        <div key={i.key} title={`${fmt(i.value)} ${unit}${i.hint ? ` · ${i.hint}` : ""}`}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12.5, color: CHART.text }}>
            <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{i.label}</span>
            <span style={{ flexShrink: 0, color: CHART.muted }}>
              <b style={{ color: CHART.text, fontWeight: 600 }}>{fmt(i.value)}</b>
              {total > 0 && ` · ${Math.round((i.value / total) * 100)}%`}
            </span>
          </div>
          <div style={{ height: 8, background: CHART.empty, borderRadius: 4, marginTop: 3 }}>
            <div
              style={{
                width: `${Math.max(1.5, (i.value / max) * 100)}%`,
                height: "100%",
                background: CHART.bar,
                borderRadius: "0 4px 4px 0",
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export interface LinePoint {
  key: string;
  label: string;
  value: number;
  /** điểm có sự cố (vd lỗi 5xx) — đánh dấu đỏ, có chú thích */
  flagged?: boolean;
  extra?: string;
}

/** Đường theo thời gian (yêu cầu mỗi phút) — rê chuột hiện đường dóng + số của phút đó. */
export function TimeLine({ points, unit, height = 170, flagLabel }: { points: LinePoint[]; unit: string; height?: number; flagLabel?: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const m = { top: 12, right: 8, bottom: 22, left: 40 };
  const iw = Math.max(0, width - m.left - m.right);
  const ih = height - m.top - m.bottom;
  const max = Math.max(0, ...points.map((p) => p.value));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1] || 1;
  const x = (i: number) => m.left + (points.length > 1 ? (i / (points.length - 1)) * iw : iw / 2);
  const y = (v: number) => m.top + ih - (v / top) * ih;
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
  const area = points.length ? `${line}L${x(points.length - 1)},${y(0)}L${x(0)},${y(0)}Z` : "";
  const every = Math.max(1, Math.ceil(points.length / Math.max(1, Math.floor(iw / 64))));
  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const rect = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const i = Math.round(((e.clientX - rect.left) / Math.max(1, rect.width)) * (points.length - 1));
    setHover(Math.max(0, Math.min(points.length - 1, i)));
  };
  const h = hover !== null ? points[hover] : null;
  const hasFlag = points.some((p) => p.flagged);

  return (
    <div ref={ref} style={{ position: "relative", width: "100%" }} onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={`Biểu đồ đường: ${unit}`} style={{ display: "block" }}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={m.left} x2={width - m.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? CHART.baseline : CHART.grid} />
              <text x={m.left - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={CHART.muted}>
                {fmt(t)}
              </text>
            </g>
          ))}
          <path d={area} fill={CHART.bar} opacity={0.1} />
          <path d={line} fill="none" stroke={CHART.bar} strokeWidth={2} strokeLinejoin="round" />
          {points.map((p, i) =>
            p.flagged ? <circle key={p.key} cx={x(i)} cy={y(p.value)} r={4.5} fill={CHART.critical} stroke="#fff" strokeWidth={2} /> : null,
          )}
          {points.map((p, i) =>
            i % every === 0 ? (
              <text key={p.key} x={x(i)} y={height - 6} textAnchor="middle" fontSize={11} fill={CHART.muted}>
                {p.label}
              </text>
            ) : null,
          )}
          {h && hover !== null && (
            <g pointerEvents="none">
              <line x1={x(hover)} x2={x(hover)} y1={m.top} y2={m.top + ih} stroke={CHART.baseline} />
              <circle cx={x(hover)} cy={y(h.value)} r={4.5} fill={CHART.bar} stroke="#fff" strokeWidth={2} />
            </g>
          )}
          <rect x={m.left} y={m.top} width={iw} height={ih} fill="transparent" onMouseMove={onMove} />
        </svg>
      )}
      {h && hover !== null && (
        <Tip x={x(hover)} y={y(h.value) - 10} width={width}>
          <div style={{ color: CHART.muted }}>{h.label}</div>
          <div>
            <b>{fmt(h.value)}</b> {unit}
          </div>
          {h.extra && <div style={{ color: CHART.muted }}>{h.extra}</div>}
        </Tip>
      )}
      {hasFlag && flagLabel && (
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4, fontSize: 11.5, color: CHART.muted }}>
          <span style={{ width: 9, height: 9, borderRadius: "50%", background: CHART.critical, display: "inline-block" }} />
          {flagLabel}
        </div>
      )}
    </div>
  );
}
