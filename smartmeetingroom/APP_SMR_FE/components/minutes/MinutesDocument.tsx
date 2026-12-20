import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { MinutesBlock, MinutesDocument as Doc } from '@/types';
import { rf } from '@/utils/responsive';

/**
 * Toàn văn biên bản (chỉ xem) dựng từ các đoạn Thư ký soạn trên web. Đoạn có định dạng (đậm, nghiêng,
 * gạch chân) được giữ lại; màu chữ thì bỏ cho dễ đọc trên điện thoại.
 */

const LIST_MARK = { dash: '-', dot: '•', plus: '+' } as const;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };

function decode(s: string) {
  return s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, k) => ENTITIES[k] ?? _);
}

type Run = { text: string; b: boolean; i: boolean; u: boolean };

/** HTML đã lọc ở máy chủ (chỉ b/i/u/s/br/span) → các đoạn chữ có kiểu. */
function runs(html: string): Run[] {
  const out: Run[] = [];
  const st = { b: 0, i: 0, u: 0 };
  html
    .replace(/<br\s*\/?>/gi, '\n')
    .split(/(<\/?[a-z]+[^>]*>)/i)
    .forEach((part) => {
      const tag = part.match(/^<(\/?)([a-z]+)/i);
      if (tag) {
        const close = tag[1] === '/';
        const name = tag[2].toLowerCase();
        const key = name === 'strong' ? 'b' : name === 'em' ? 'i' : name;
        if (key === 'b' || key === 'i' || key === 'u') st[key] = Math.max(0, st[key] + (close ? -1 : 1));
        return;
      }
      if (part) out.push({ text: decode(part), b: st.b > 0, i: st.i > 0, u: st.u > 0 });
    });
  return out;
}

function parseTable(text: string): string[][] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('|') && !/^\|[\s|:-]+\|$/.test(l))
    .map((l) => l.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()));
}

const CELL_FONT = rf(12);
const CHAR_W = CELL_FONT * 0.56; // bề rộng trung bình 1 ký tự (phông serif) — chỉ để ước lượng
const CELL_PAD = 10; // đệm trái phải + viền của ô

/**
 * Bề rộng từng cột theo nội dung: ít nhất bằng TỪ dài nhất trong cột (không bao giờ cắt giữa từ kiểu
 * "nà/y"), cột nhiều chữ được rộng hơn (tối đa ~30 ký tự một dòng). Vừa khung thì giãn cho đầy; không
 * vừa thì co các cột dài về gần mức tối thiểu; vẫn không vừa thì để bảng cuộn ngang.
 */
function columnWidths(rows: string[][], avail: number): { widths: number[]; scroll: boolean } {
  const n = Math.max(...rows.map((r) => r.length));
  const word = Array(n).fill(0);
  const cell = Array(n).fill(0);
  rows.forEach((r) =>
    r.forEach((c, j) => {
      cell[j] = Math.max(cell[j], c.length);
      c.split(/\s+/).forEach((w) => (word[j] = Math.max(word[j], w.length)));
    }),
  );
  const min = word.map((L) => Math.max(30, L * CHAR_W + CELL_PAD));
  const want = cell.map((L, j) => Math.max(min[j], Math.min(L, 30) * CHAR_W + CELL_PAD));
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  if (sum(want) <= avail) return { widths: want.map((w) => (w * avail) / sum(want)), scroll: false };
  if (sum(min) <= avail) {
    const k = (avail - sum(min)) / (sum(want) - sum(min));
    return { widths: want.map((w, j) => min[j] + (w - min[j]) * k), scroll: false };
  }
  return { widths: min, scroll: true };
}

function Table({ text }: { text: string }) {
  const rows = parseTable(text);
  const [avail, setAvail] = useState(0);
  if (!rows.length) return null;
  const n = Math.max(...rows.map((r) => r.length));
  const { widths, scroll } = avail ? columnWidths(rows, avail - 1) : { widths: null, scroll: false };
  const grid = (
    <View style={s.table}>
      {rows.map((row, i) => (
        <View key={i} style={s.tr}>
          {Array.from({ length: n }, (_, j) => (
            <Text
              key={j}
              style={[
                s.td,
                widths ? { width: widths[j], flex: 0 } : null,
                i === 0 && s.th,
                j === 0 && n > 2 && /^\d*$/.test(row[0] ?? '') && s.center,
              ]}
            >
              {row[j] ?? ''}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
  return (
    <View onLayout={(e) => setAvail(e.nativeEvent.layout.width)}>
      {scroll ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator>
            {grid}
          </ScrollView>
          <Text style={s.scrollHint}>← Kéo ngang để xem hết bảng →</Text>
        </>
      ) : (
        grid
      )}
    </View>
  );
}

function names(b: MinutesBlock, role: string) {
  return [...new Set(b.assignees.filter((a) => a.vai_tro === role).map((a) => a.ho_va_ten))].join(', ');
}

function Rich({ block, style }: { block: MinutesBlock; style: any }) {
  if (!block.html) return <Text style={style}>{block.text}</Text>;
  return (
    <Text style={style}>
      {runs(block.html).map((r, i) => (
        <Text
          key={i}
          style={[r.b && { fontWeight: '700' }, r.i && { fontStyle: 'italic' }, r.u && { textDecorationLine: 'underline' }]}
        >
          {r.text}
        </Text>
      ))}
    </Text>
  );
}

export function MinutesDocument({
  doc,
  focusBlock,
  onBlockLayout,
}: {
  doc: Doc;
  focusBlock?: string | null;
  /** Vị trí từng đoạn trong khung (để cuộn tới đoạn của công việc). */
  onBlockLayout?: (id: string, y: number) => void;
}) {
  const meta = doc.meta ?? {};
  const blocks = doc.blocks ?? [];
  return (
    <View style={s.paper}>
      <Text style={[s.center, s.small, s.upper]}>{meta.co_quan}</Text>
      <Text style={[s.center, s.small, s.bold, s.upper]}>{meta.don_vi}</Text>
      <Text style={[s.center, s.small, s.bold, { marginTop: 6 }]}>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</Text>
      <Text style={[s.center, s.small, s.bold, { textDecorationLine: 'underline' }]}>Độc lập – Tự do – Hạnh phúc</Text>
      {!!meta.dia_danh_ngay && <Text style={[s.right, s.italic, s.small, { marginTop: 8 }]}>{meta.dia_danh_ngay}</Text>}
      <Text style={[s.center, s.bold, s.title]}>{meta.tieu_de}</Text>
      {!!meta.phu_de && <Text style={[s.center, s.bold, { marginBottom: 8 }]}>{meta.phu_de}</Text>}

      {blocks.map((b) => {
        const focus = focusBlock === b.id;
        const isTask = b.loai === 'noi_dung' && b.assignees.length > 0;
        return (
          <View
            key={b.id}
            onLayout={onBlockLayout ? (e) => onBlockLayout(b.id, e.nativeEvent.layout.y) : undefined}
            style={[s.block, focus && s.focus]}
          >
            {b.loai === 'bang' ? (
              <Table text={b.text} />
            ) : b.list ? (
              <View style={s.listRow}>
                <Text style={s.text}>{LIST_MARK[b.list]}</Text>
                <Rich block={b} style={[s.text, { flex: 1 }]} />
              </View>
            ) : (
              <Rich block={b} style={[s.text, b.loai === 'tieu_de' && s.heading, b.loai === 'noi_dung' && s.indent]} />
            )}
            {isTask && (
              <View style={s.task}>
                {!!b.cong_viec && <Text style={s.taskName}>{b.cong_viec}</Text>}
                <Text style={s.taskMeta}>
                  {[names(b, 'R') && `Thực hiện: ${names(b, 'R')}`, names(b, 'A') && `Chịu trách nhiệm: ${names(b, 'A')}`, b.thoi_han && `Hạn ${b.thoi_han.split('-').reverse().join('/')}`]
                    .filter(Boolean)
                    .join('  ·  ')}
                </Text>
              </View>
            )}
          </View>
        );
      })}

      {!!meta.ket_thuc && <Text style={[s.text, s.indent, { marginTop: 8 }]}>{meta.ket_thuc}</Text>}
      <View style={s.sign}>
        {[
          [meta.chuc_danh_trai, meta.ky_trai],
          [meta.chuc_danh_phai, meta.ky_phai],
        ].map(([title, name], i) => (
          <View key={i} style={{ flex: 1 }}>
            <Text style={[s.center, s.bold, s.small, s.upper]}>{title}</Text>
            <Text style={[s.center, s.italic, s.tiny]}>(Ký và ghi rõ họ tên)</Text>
            <View style={{ height: 36 }} />
            <Text style={[s.center, s.bold, s.small]}>{name}</Text>
          </View>
        ))}
      </View>
      {!!meta.noi_nhan && (
        <View style={{ marginTop: 12 }}>
          <Text style={[s.tiny, s.bold, s.italic]}>Nơi nhận:</Text>
          <Text style={s.tiny}>{meta.noi_nhan}</Text>
        </View>
      )}
    </View>
  );
}

const serif = 'serif';
const s = StyleSheet.create({
  paper: { backgroundColor: '#FFFFFF', borderRadius: 10, padding: 14, borderWidth: 1, borderColor: '#E2E8F0' },
  center: { textAlign: 'center', fontFamily: serif, color: '#111' },
  right: { textAlign: 'right', fontFamily: serif, color: '#111' },
  bold: { fontWeight: '700' },
  italic: { fontStyle: 'italic' },
  upper: { textTransform: 'uppercase' },
  small: { fontSize: rf(12) },
  tiny: { fontSize: rf(11), fontFamily: serif, color: '#111' },
  title: { fontSize: rf(16), marginTop: 10 },
  block: { borderRadius: 4, paddingVertical: 1 },
  focus: { backgroundColor: '#FDE68A', marginHorizontal: -4, paddingHorizontal: 4 },
  text: { fontFamily: serif, fontSize: rf(14), lineHeight: rf(21), color: '#111', textAlign: 'justify' },
  heading: { fontWeight: '700', marginTop: 6 },
  indent: {},
  listRow: { flexDirection: 'row', gap: 6, paddingLeft: 10 },
  table: { borderTopWidth: 1, borderLeftWidth: 1, borderColor: '#333', marginVertical: 4 },
  tr: { flexDirection: 'row' },
  td: { flex: 1, borderRightWidth: 1, borderBottomWidth: 1, borderColor: '#333', paddingHorizontal: 4, paddingVertical: 2, fontFamily: serif, fontSize: CELL_FONT, color: '#111' },
  scrollHint: { fontSize: rf(10.5), color: '#94A3B8', textAlign: 'center', marginTop: 2 },
  th: { fontWeight: '700', textAlign: 'center' },
  task: { marginTop: 2, marginBottom: 6, marginLeft: 12, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: '#FFF5F5', borderLeftWidth: 2, borderLeftColor: '#F4A3A3', borderRadius: 4 },
  taskName: { fontSize: rf(12), fontWeight: '700', color: '#AD171C' },
  taskMeta: { fontSize: rf(11), color: '#475569' },
  sign: { flexDirection: 'row', marginTop: 14, gap: 8 },
});
