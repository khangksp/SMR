import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { WebView, WebViewMessageEvent } from 'react-native-webview';

import { InkPage, InkStroke, PersonalNote } from '@/types';
import { triggerHaptic } from '@/utils/haptics';
import { rf } from '@/utils/responsive';

/**
 * Xem PDF + ghi chú trực tiếp lên trang (riêng từng người): bút vẽ tay, bút tô sáng, tẩy, ghim ghi chú
 * chữ đúng chỗ, hoàn tác. Trang vẽ bằng PDF.js trong WebView; nét vẽ là SVG phủ lên từng trang (nhẹ, nét
 * sắc khi phóng to), toạ độ tương đối 0..1 theo trang. Ở chế độ vẽ: 1 ngón vẽ, 2 ngón cuộn trang.
 * Lưu: mỗi lần vẽ / tẩy / hoàn tác xong, WebView gửi cả trang ra ngoài (`onInkChange`) để lưu máy chủ.
 */

type Tool = 'view' | 'pen' | 'highlighter' | 'eraser' | 'note';
type Icon = keyof typeof MaterialCommunityIcons.glyphMap;

const PEN_COLORS = ['#DC2626', '#2563EB', '#111827'];
const HL_COLORS = ['#FACC15', '#4ADE80', '#F472B6'];
const TOOLS: { key: Tool; label: string; icon: Icon }[] = [
  { key: 'view', label: 'Xem', icon: 'hand-back-right-outline' },
  { key: 'pen', label: 'Bút', icon: 'pen' },
  { key: 'highlighter', label: 'Tô sáng', icon: 'marker' },
  { key: 'eraser', label: 'Tẩy', icon: 'eraser' },
  { key: 'note', label: 'Ghi chú', icon: 'note-plus-outline' },
];
const HINT: Partial<Record<Tool, string>> = {
  pen: 'Vẽ bằng 1 ngón · cuộn trang bằng 2 ngón',
  highlighter: 'Kéo qua dòng chữ để tô sáng · cuộn bằng 2 ngón',
  eraser: 'Chạm hoặc kéo qua nét để xoá · cuộn bằng 2 ngón',
  note: 'Chạm vào chỗ muốn ghim ghi chú',
};

/** JSON nhúng vào <script>: chặn "</script>" trong ghi chú người dùng làm vỡ trang. */
const safeJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');

function buildHtml(base64: string) {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=4.0, user-scalable=yes">
<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  body { background: #0F172A; padding: 12px 8px 96px; font-family: -apple-system, Roboto, Arial, sans-serif; }
  #status { color: #94A3B8; font-size: 13px; margin-top: 40px; text-align: center; }
  #err { display: none; color: #EF4444; background: #FEF2F2; border: 1px solid #FECACA; border-radius: 8px;
         padding: 14px; margin: 30px auto 0; font-size: 12px; text-align: center; max-width: 90%; }
  #pages { width: 100%; max-width: 750px; margin: 0 auto; }
  .page { position: relative; margin-bottom: 18px; background: #FFF; border-radius: 6px; overflow: hidden;
          box-shadow: 0 4px 16px rgba(0,0,0,0.35); min-height: 120px; }
  .page canvas { display: block; width: 100% !important; height: auto !important; }
  .badge { position: absolute; top: 6px; right: 8px; background: rgba(15,23,42,0.75); color: #FFF;
           padding: 3px 8px; border-radius: 4px; font-size: 10px; font-weight: 700; z-index: 5; pointer-events: none; }
  svg.ink { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; z-index: 8; }
  body.drawing { touch-action: none; }
  body.drawing svg.ink { pointer-events: auto; touch-action: none; }
  /* từng nét KHÔNG làm đích chạm: tẩy/vẽ lại sẽ gỡ nét khỏi trang, mà chạm đang bám vào phần tử đã bị gỡ
     thì các sự kiện sau không tới được document → lần tẩy không bao giờ kết thúc, không lưu */
  svg.ink * { pointer-events: none; }
  .layer { position: absolute; inset: 0; pointer-events: none; z-index: 12; }
  .box { position: absolute; background: rgba(251,191,36,0.45); border: 1.5px solid #D97706; border-radius: 3px; pointer-events: auto; }
  .pin { position: absolute; width: 28px; height: 28px; margin: -26px 0 0 -14px; background: #FEF3C7;
         border: 2px solid #D97706; border-radius: 50% 50% 50% 0; transform: rotate(-45deg);
         box-shadow: 0 3px 8px rgba(0,0,0,0.3); pointer-events: auto; }
  .pin span { display: block; transform: rotate(45deg); text-align: center; line-height: 24px; font-size: 12px; font-weight: 800; color: #B45309; }
  .pop { position: absolute; background: #1E293B; color: #FFF; padding: 8px 12px; border-radius: 8px; z-index: 40;
         box-shadow: 0 6px 20px rgba(0,0,0,0.45); font-size: 12px; line-height: 17px; max-width: 240px; min-width: 150px; pointer-events: auto; }
  .pop .t { white-space: pre-wrap; word-break: break-word; }
  .pop .a { display: flex; justify-content: space-between; margin-top: 6px; padding-top: 6px; border-top: 1px solid #334155; font-size: 11px; }
  .pop .del { color: #FCA5A5; font-weight: 700; }
  .pop .close { color: #94A3B8; }
  .general { background: #FEF3C7; border-top: 2px solid #F59E0B; padding: 8px 12px; }
  .general div { background: #FFF; border-left: 3px solid #D97706; border-radius: 4px; padding: 6px 10px; margin: 4px 0;
                 font-size: 12px; color: #1E293B; white-space: pre-wrap; word-break: break-word; }
</style>
</head>
<body>
<div id="status">Đang dựng các trang tài liệu…</div>
<div id="err"></div>
<div id="pages"></div>
<script>
(function () {
  var NS = 'http://www.w3.org/2000/svg';
  var S = { tool: 'view', color: '#DC2626', notes: [], ink: {}, pages: {}, undo: [] };

  function post(m) { if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(m)); }
  function esc(t) { return String(t || '').replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c]; }); }

  // ---------------------------------------------------------------- nét vẽ (SVG, toạ độ 0..1)
  function pathD(pts, h) {
    if (!pts.length) return '';
    var d = 'M' + (pts[0][0] * 1000).toFixed(1) + ' ' + (pts[0][1] * h).toFixed(1);
    if (pts.length === 1) d += 'l0.1 0';
    for (var i = 1; i < pts.length; i++) d += 'L' + (pts[i][0] * 1000).toFixed(1) + ' ' + (pts[i][1] * h).toFixed(1);
    return d;
  }
  function strokeEl(s, h) {
    var p = document.createElementNS(NS, 'path');
    p.setAttribute('d', pathD(s.points, h));
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', s.color);
    p.setAttribute('stroke-width', (s.width * 1000).toFixed(2));
    p.setAttribute('stroke-linejoin', 'round');
    p.setAttribute('stroke-linecap', s.tool === 'highlighter' ? 'square' : 'round');
    if (s.tool === 'highlighter') { p.setAttribute('stroke-opacity', '0.38'); p.style.mixBlendMode = 'multiply'; }
    return p;
  }
  function drawInk(num) {
    var pg = S.pages[num];
    if (!pg) return;
    while (pg.svg.firstChild) pg.svg.removeChild(pg.svg.firstChild);
    (S.ink[num] || []).forEach(function (s) { pg.svg.appendChild(strokeEl(s, pg.h)); });
  }
  function pushUndo(num) {
    S.undo.push({ page: num, before: (S.ink[num] || []).slice() });
    if (S.undo.length > 60) S.undo.shift();
    post({ type: 'undo', can: true });
  }
  function changed(num) { post({ type: 'ink', page: num, strokes: S.ink[num] || [] }); }

  // khoảng cách điểm → đoạn thẳng, đổi trục y sang cùng đơn vị bề rộng trang (k = cao/rộng)
  function distSeg(p, a, b, k) {
    var px = p[0], py = p[1] * k, ax = a[0], ay = a[1] * k, bx = b[0], by = b[1] * k;
    var dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    var t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
    var x = ax + t * dx - px, y = ay + t * dy - py;
    return Math.sqrt(x * x + y * y);
  }
  function hits(s, p, k) {
    var r = 0.022 + s.width / 2;
    if (s.points.length === 1) return distSeg(p, s.points[0], s.points[0], k) < r;
    for (var i = 1; i < s.points.length; i++) if (distSeg(p, s.points[i - 1], s.points[i], k) < r) return true;
    return false;
  }

  function attach(num) {
    var pg = S.pages[num];
    pg.card.__num = num;
    // Ghim ghi chú: chạm vào trang khi đang chọn công cụ Ghi chú
    pg.card.addEventListener('click', function (e) {
      if (S.tool !== 'note') return;
      var r = pg.card.getBoundingClientRect();
      var x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / pg.canvas.getBoundingClientRect().height;
      if (y > 1) return; // chạm vào khung ghi chú chung dưới trang
      post({ type: 'place-note', page: num, x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) });
    });
  }

  // ---------------------------------------------------------------- vẽ / tẩy / cuộn hai ngón
  // Bắt chạm cho CẢ TÀI LIỆU (không gắn riêng từng trang): trước đây hai ngón đặt vắt qua hai trang thì
  // trang có ngón thứ nhất không biết có ngón thứ hai → vừa cuộn vừa vẽ ra một nét lạc. Giờ: 1 ngón trên
  // trang = vẽ/tẩy; 2 ngón ở bất kỳ đâu = cuộn; sau khi cuộn, ngón còn lại không vẽ tiếp; tẩy kéo qua
  // nhiều trang vẫn xoá được; ghim ghi chú vẫn bấm mở được khi đang cầm bút.
  var T = { owned: false, cur: null, curNum: 0, pan: null, erased: {} };
  function drawingTool() { return S.tool === 'pen' || S.tool === 'highlighter' || S.tool === 'eraser'; }
  function mid(ts) { return { x: (ts[0].clientX + ts[1].clientX) / 2, y: (ts[0].clientY + ts[1].clientY) / 2 }; }
  function pageAt(t) {
    var el = document.elementFromPoint(t.clientX, t.clientY);
    var card = el && el.closest ? el.closest('.page') : null;
    return card && card.__num && S.pages[card.__num] ? card.__num : 0;
  }
  function pagePt(num, t) {
    var r = S.pages[num].svg.getBoundingClientRect();
    return [(t.clientX - r.left) / r.width, (t.clientY - r.top) / r.height];
  }
  function onPage(p) { return p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1; }
  function eraseAt(t) {
    var num = pageAt(t);
    if (!num) return;
    var pg = S.pages[num], p = pagePt(num, t), k = pg.h / 1000;
    var list = S.ink[num] || [], keep = list.filter(function (s) { return !hits(s, p, k); });
    if (keep.length === list.length) return;
    if (!T.erased[num]) { pushUndo(num); T.erased[num] = true; }
    S.ink[num] = keep;
    drawInk(num);
  }
  function dropStroke() {
    if (!T.cur) return;
    var num = T.curNum;
    T.cur = null;
    drawInk(num);
  }

  document.addEventListener('touchstart', function (e) {
    if (!drawingTool()) return;
    if (e.touches.length === e.changedTouches.length) {
      // lần chạm MỚI (mọi ngón trên màn đều vừa đặt xuống — kể cả hai ngón chạm cùng lúc);
      // chạm vào ghim/khung ghi chú thì để nó tự xử lý (mở ghi chú)
      var tg = e.target;
      T.owned = !(tg && tg.closest && tg.closest('.pin, .box, .pop'));
      T.pan = null;
      T.erased = {};
    }
    if (!T.owned) return;
    e.preventDefault();
    if (e.touches.length >= 2) { dropStroke(); T.pan = mid(e.touches); return; }
    var t = e.touches[0];
    if (S.tool === 'eraser') { eraseAt(t); return; }
    var num = pageAt(t);
    if (!num) return; // khe giữa các trang
    var p = pagePt(num, t);
    if (!onPage(p)) return; // khung ghi chú chung dưới trang
    var pg = S.pages[num];
    T.curNum = num;
    T.cur = { tool: S.tool, color: S.color, width: S.tool === 'pen' ? 0.0035 : 0.028, points: [p] };
    T.cur.el = strokeEl(T.cur, pg.h);
    pg.svg.appendChild(T.cur.el);
  }, { passive: false });

  document.addEventListener('touchmove', function (e) {
    if (!drawingTool() || !T.owned) return;
    e.preventDefault();
    if (e.touches.length >= 2) {
      var m = mid(e.touches);
      if (T.pan) window.scrollBy(T.pan.x - m.x, T.pan.y - m.y);
      T.pan = m;
      return;
    }
    if (T.pan) return; // vừa cuộn hai ngón: ngón còn lại không vẽ / tẩy
    var t = e.touches[0];
    if (S.tool === 'eraser') { eraseAt(t); return; }
    if (!T.cur) return;
    var p = pagePt(T.curNum, t), last = T.cur.points[T.cur.points.length - 1];
    if (Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) < 0.0015) return;
    T.cur.points.push([Math.round(p[0] * 10000) / 10000, Math.round(p[1] * 10000) / 10000]);
    T.cur.el.setAttribute('d', pathD(T.cur.points, S.pages[T.curNum].h));
  }, { passive: false });

  function touchEnd(e) {
    if (!T.owned || e.touches.length) return; // còn ngón trên màn: chờ nhấc hết
    T.owned = false;
    T.pan = null;
    Object.keys(T.erased).forEach(function (n) { changed(Number(n)); });
    T.erased = {};
    if (!T.cur) return;
    var num = T.curNum, c = T.cur;
    var s = { tool: c.tool, color: c.color, width: c.width, points: c.points.slice(0, 1500) };
    T.cur = null;
    pushUndo(num);
    S.ink[num] = (S.ink[num] || []).concat([s]);
    drawInk(num);
    changed(num);
  }
  document.addEventListener('touchend', touchEnd);
  document.addEventListener('touchcancel', touchEnd);

  // ---------------------------------------------------------------- ghi chú chữ (ghim / vùng tô)
  function closePops() { document.querySelectorAll('.pop').forEach(function (el) { el.remove(); }); }
  function showPop(pg, note, left, top) {
    closePops();
    var pop = document.createElement('div');
    pop.className = 'pop';
    pop.style.left = Math.min(Math.max(left * 100, 3), 52) + '%';
    pop.style.top = (top > 0.75 ? top * 100 - 16 : top * 100 + 3) + '%';
    pop.innerHTML = '<div class="t">' + esc(note.noi_dung) + '</div><div class="a"><span class="del">Xoá ghi chú</span><span class="close">Đóng</span></div>';
    pop.querySelector('.del').onclick = function (e) { e.stopPropagation(); post({ type: 'delete-note', id: note.id }); closePops(); };
    pop.querySelector('.close').onclick = function (e) { e.stopPropagation(); closePops(); };
    pop.onclick = function (e) { e.stopPropagation(); };
    pg.layer.appendChild(pop);
  }
  function renderNotes(num) {
    var pg = S.pages[num];
    if (!pg) return;
    pg.layer.innerHTML = '';
    if (pg.general) { pg.general.remove(); pg.general = null; }
    var general = [];
    S.notes.forEach(function (n, i) {
      var page = n.page_number ? Number(n.page_number) : 1;
      if (page !== num) return;
      if (n.pos_x === null || n.pos_x === undefined || n.pos_y === null || n.pos_y === undefined) { general.push(n); return; }
      var x = Number(n.pos_x), y = Number(n.pos_y);
      var el = document.createElement('div');
      if (Number(n.width) > 0 && Number(n.height) > 0) {
        el.className = 'box';
        el.style.left = x * 100 + '%'; el.style.top = y * 100 + '%';
        el.style.width = Number(n.width) * 100 + '%'; el.style.height = Number(n.height) * 100 + '%';
      } else {
        el.className = 'pin';
        el.innerHTML = '<span>' + (i + 1) + '</span>';
        el.style.left = x * 100 + '%'; el.style.top = y * 100 + '%';
      }
      el.onclick = function (e) { e.stopPropagation(); showPop(pg, n, x, y); };
      pg.layer.appendChild(el);
    });
    if (general.length) {
      var box = document.createElement('div');
      box.className = 'general';
      box.innerHTML = general.map(function (n) { return '<div>' + esc(n.noi_dung) + '</div>'; }).join('');
      pg.card.appendChild(box);
      pg.general = box;
    }
  }

  // ---------------------------------------------------------------- điều khiển từ app
  window.__smr = {
    setTool: function (tool, color) {
      S.tool = tool;
      if (color) S.color = color;
      document.body.className = tool === 'pen' || tool === 'highlighter' || tool === 'eraser' ? 'drawing' : '';
      closePops();
    },
    setNotes: function (notes) { S.notes = notes || []; Object.keys(S.pages).forEach(function (n) { renderNotes(Number(n)); }); },
    setInk: function (pages) {
      S.ink = {}; S.undo = [];
      (pages || []).forEach(function (p) { S.ink[p.page_number] = p.strokes || []; });
      Object.keys(S.pages).forEach(function (n) { drawInk(Number(n)); });
      post({ type: 'undo', can: false });
    },
    undo: function () {
      var a = S.undo.pop();
      if (!a) return;
      S.ink[a.page] = a.before;
      drawInk(a.page);
      changed(a.page);
      post({ type: 'undo', can: S.undo.length > 0 });
    },
  };
  document.addEventListener('click', function () { closePops(); });

  // ---------------------------------------------------------------- dựng trang PDF
  // Trang đang xem (trang chạm giữa màn hình) → app báo "đang đọc trang mấy" cho nhân vật 3D trong phòng họp
  var lastPage = 0;
  function reportPage() {
    var cards = document.querySelectorAll('.page'), mid = window.innerHeight / 2, cur = 1;
    for (var k = 0; k < cards.length; k++) { if (cards[k].getBoundingClientRect().top <= mid) cur = k + 1; }
    if (cur !== lastPage) { lastPage = cur; post({ type: 'page', page: cur }); }
  }
  window.addEventListener('scroll', function () { clearTimeout(window.__pageTimer); window.__pageTimer = setTimeout(reportPage, 200); }, { passive: true });
  try {
    if (typeof pdfjsLib === 'undefined') throw new Error('Chưa tải được thư viện hiển thị PDF (cần mạng).');
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    var raw = window.atob("${base64}"), bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    pdfjsLib.getDocument({ data: bytes }).promise.then(function (pdf) {
      document.getElementById('status').style.display = 'none';
      var holder = document.getElementById('pages');
      for (var n = 1; n <= pdf.numPages; n++) {
        (function (num) {
          // khung trang dựng theo đúng thứ tự trước, nội dung vẽ sau (getPage xong không theo thứ tự)
          var card = document.createElement('div');
          card.className = 'page';
          holder.appendChild(card);
          pdf.getPage(num).then(function (page) {
            var vp = page.getViewport({ scale: 2.0 });
            var canvas = document.createElement('canvas');
            canvas.width = vp.width; canvas.height = vp.height;
            var h = (1000 * vp.height) / vp.width;
            var svg = document.createElementNS(NS, 'svg');
            svg.setAttribute('class', 'ink');
            svg.setAttribute('viewBox', '0 0 1000 ' + h.toFixed(1));
            svg.setAttribute('preserveAspectRatio', 'none');
            svg.style.height = 'auto';
            var wrap = document.createElement('div');
            wrap.style.position = 'relative';
            wrap.appendChild(canvas);
            svg.style.height = '100%';
            wrap.appendChild(svg);
            var layer = document.createElement('div');
            layer.className = 'layer';
            wrap.appendChild(layer);
            var badge = document.createElement('div');
            badge.className = 'badge';
            badge.textContent = 'Trang ' + num + ' / ' + pdf.numPages;
            wrap.appendChild(badge);
            card.appendChild(wrap);
            S.pages[num] = { card: card, canvas: canvas, svg: svg, layer: layer, h: h, general: null };
            attach(num);
            drawInk(num);
            renderNotes(num);
            page.render({ canvasContext: canvas.getContext('2d'), viewport: vp });
          });
        })(n);
      }
      post({ type: 'loaded', pages: pdf.numPages });
    }).catch(function (err) {
      document.getElementById('status').style.display = 'none';
      var box = document.getElementById('err');
      box.style.display = 'block';
      box.textContent = 'Lỗi hiển thị PDF: ' + (err.message || 'tệp không hợp lệ');
    });
  } catch (e) {
    document.getElementById('status').style.display = 'none';
    var box = document.getElementById('err');
    box.style.display = 'block';
    box.textContent = 'Không thể nạp tệp: ' + e.message;
  }
})();
</script>
</body>
</html>`;
}

/** Mảng rỗng cố định (mặc định khi chỉ xem) — mảng mới mỗi lần dựng sẽ làm effect đồng bộ chạy lại liên tục. */
const NO_NOTES: PersonalNote[] = [];
const NO_INK: InkPage[] = [];

export function PdfAnnotator({
  base64,
  notes = NO_NOTES,
  initialInk = NO_INK,
  onInkChange,
  onPlaceNote,
  onDeleteNote,
  onPageChange,
  readOnly = false,
}: {
  base64: string;
  notes?: PersonalNote[];
  /** Nét vẽ đã lưu lúc mở tài liệu (về sau chỉ WebView giữ, app nhận thay đổi qua onInkChange). */
  initialInk?: InkPage[];
  onInkChange?: (page: number, strokes: InkStroke[]) => void;
  onPlaceNote?: (page: number, x: number, y: number) => void;
  onDeleteNote?: (id: number) => void;
  /** Trang đang xem đổi (cuộn tới trang khác). */
  onPageChange?: (page: number) => void;
  /** Chỉ xem (kho tài liệu cá nhân): ẩn thanh bút / tô / ghi chú. */
  readOnly?: boolean;
}) {
  const web = useRef<WebView>(null);
  const [tool, setTool] = useState<Tool>('view');
  const [penColor, setPenColor] = useState(PEN_COLORS[0]);
  const [hlColor, setHlColor] = useState(HL_COLORS[0]);
  const [canUndo, setCanUndo] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const html = useMemo(() => buildHtml(base64), [base64]);

  const run = (js: string) => web.current?.injectJavaScript(`try { ${js} } catch (e) {} true;`);
  const color = tool === 'highlighter' ? hlColor : penColor;

  // Đồng bộ công cụ / ghi chú / nét đã lưu vào WebView
  useEffect(() => {
    if (loaded) run(`window.__smr.setTool(${safeJson(tool)}, ${safeJson(color)});`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool, color, loaded]);
  useEffect(() => {
    if (loaded) run(`window.__smr.setNotes(${safeJson(notes)});`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes, loaded]);
  // Bản nét mới nhất của cả tài liệu (nét đã lưu + nét vẽ trong phiên). WebView nạp lại (Android thu hồi
  // bộ nhớ, sửa code lúc dev...) thì vẽ lại từ đây, không mất nét vừa vẽ.
  const inkRef = useRef<Record<number, InkStroke[]>>({});
  const pushInk = () =>
    run(`window.__smr.setInk(${safeJson(Object.entries(inkRef.current).map(([p, strokes]) => ({ page_number: Number(p), strokes })))});`);
  useEffect(() => {
    inkRef.current = Object.fromEntries(initialInk.map((p) => [p.page_number, p.strokes]));
    if (loaded) pushInk();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialInk]);
  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(null), 2600);
    return () => clearTimeout(t);
  }, [hint]);

  const onMessage = (e: WebViewMessageEvent) => {
    let m: any;
    try {
      m = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (m.type === 'ink') {
      inkRef.current = { ...inkRef.current, [m.page]: m.strokes };
      onInkChange?.(m.page, m.strokes);
    }
    else if (m.type === 'undo') setCanUndo(!!m.can);
    else if (m.type === 'place-note') onPlaceNote?.(m.page, m.x, m.y);
    else if (m.type === 'delete-note') onDeleteNote?.(m.id);
    else if (m.type === 'page') onPageChange?.(m.page);
  };

  const pick = (t: Tool) => {
    triggerHaptic('light');
    setTool(t);
    setHint(t === 'view' ? null : HINT[t] ?? null);
  };

  return (
    <View style={s.fill}>
      <WebView
        ref={web}
        source={{ html }}
        style={s.web}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        mixedContentMode="always"
        onMessage={onMessage}
        onLoadEnd={() => {
          setLoaded(true);
          // mỗi lần trang nạp xong (cả khi nạp lại) đồng bộ lại công cụ, ghi chú, nét vẽ
          run(`window.__smr.setTool(${safeJson(tool)}, ${safeJson(color)}); window.__smr.setNotes(${safeJson(notes)});`);
          pushInk();
        }}
        startInLoadingState
        renderLoading={() => (
          <View style={s.loading}>
            <ActivityIndicator size="large" color="#FFFFFF" />
          </View>
        )}
      />

      {!!hint && (
        <View style={s.hint} pointerEvents="none">
          <Text style={s.hintText}>{hint}</Text>
        </View>
      )}

      {/* Thanh công cụ nổi ở đáy */}
      {!readOnly && (
      <View style={s.dock} pointerEvents="box-none">
        {(tool === 'pen' || tool === 'highlighter') && (
          <View style={s.colors}>
            {(tool === 'pen' ? PEN_COLORS : HL_COLORS).map((c) => {
              const on = c === color;
              return (
                <TouchableOpacity
                  key={c}
                  onPress={() => {
                    triggerHaptic('light');
                    if (tool === 'pen') setPenColor(c);
                    else setHlColor(c);
                  }}
                  style={[s.swatch, { backgroundColor: c }, on && s.swatchOn]}
                  accessibilityLabel={`Màu ${c}`}
                />
              );
            })}
          </View>
        )}
        <View style={s.bar}>
          {TOOLS.map((t) => {
            const on = tool === t.key;
            return (
              <TouchableOpacity key={t.key} style={[s.btn, on && s.btnOn]} onPress={() => pick(t.key)} activeOpacity={0.7}>
                <MaterialCommunityIcons name={t.icon} size={20} color={on ? '#AD171C' : '#E2E8F0'} />
                <Text style={[s.btnText, on && s.btnTextOn]}>{t.label}</Text>
              </TouchableOpacity>
            );
          })}
          <View style={s.sep} />
          <TouchableOpacity
            style={[s.btn, !canUndo && s.btnOff]}
            disabled={!canUndo}
            onPress={() => {
              triggerHaptic('light');
              run('window.__smr.undo();');
            }}
            activeOpacity={0.7}
          >
            <MaterialCommunityIcons name="undo" size={20} color="#E2E8F0" />
            <Text style={s.btnText}>Hoàn tác</Text>
          </TouchableOpacity>
        </View>
      </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  web: { flex: 1, backgroundColor: '#0F172A' },
  loading: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0F172A' },
  dock: { position: 'absolute', left: 0, right: 0, bottom: 10, alignItems: 'center', gap: 8 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15,23,42,0.94)',
    borderRadius: 18,
    paddingHorizontal: 6,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: '#334155',
  },
  btn: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, paddingVertical: 4, borderRadius: 12, minWidth: 48 },
  btnOn: { backgroundColor: '#FDECEC' },
  btnOff: { opacity: 0.35 },
  btnText: { fontSize: rf(10), color: '#CBD5E1', marginTop: 1, fontWeight: '600' },
  btnTextOn: { color: '#AD171C', fontWeight: '800' },
  sep: { width: 1, height: 28, backgroundColor: '#334155', marginHorizontal: 2 },
  colors: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: 'rgba(15,23,42,0.94)',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: '#334155',
  },
  swatch: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: 'rgba(255,255,255,0.35)' },
  swatchOn: { borderColor: '#FFFFFF', transform: [{ scale: 1.15 }] },
  hint: {
    position: 'absolute',
    top: 10,
    alignSelf: 'center',
    backgroundColor: 'rgba(15,23,42,0.9)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  hintText: { color: '#F8FAFC', fontSize: rf(12), fontWeight: '600' },
});
