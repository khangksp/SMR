import type { MinutesBlock } from "@/types";

/**
 * Rút tên việc ngắn và thời hạn từ đoạn giao việc (bằng quy tắc, không dùng AI); kiểm tra luật giao việc
 * (đúng 1 A, ít nhất 1 R). Bản sao từng bước của SMR_BE/app/helpers/TaskText.py — SỬA MỘT BÊN PHẢI SỬA BÊN KIA;
 * SMR_BE/scripts/check_task_text.py chạy cả hai bản trên cùng bộ mẫu và báo chỗ khác nhau.
 */

const MAX_NAME = 75;
const MIN_WORDS = 3;

// ------------------------------------------------------------------ từ điển nhỏ
const LEADS = ["giao nhiệm vụ cho", "giao nhiệm vụ", "giao cho", "giao", "phân công cho", "phân công", "đề nghị", "yêu cầu", "nhờ", "chỉ đạo"];
const HONORIFICS = new Set(["thầy", "cô", "anh", "chị", "ông", "bà", "em", "đ/c", "ths.", "ts.", "pgs.", "gs.", "ks.", "cn.", "ncs.", "ths", "ts", "pgs", "gs", "bs.", "ds.", "đồng"]);
const SURNAMES = new Set(
  "nguyễn trần lê phạm hoàng huỳnh phan vũ võ đặng bùi đỗ hồ ngô dương lý đào vương trịnh đinh lâm phùng mai tô trương hà cao lưu kiều thái tạ châu quách lương tăng từ la lạc mạc ninh nông luyện triệu văn thị".split(" "),
);
const ORG_HEADS = new Set(
  "phòng khoa viện trung tt ban đoàn đội nhóm tổ câu clb hội các mỗi toàn giảng giáo gvcn gv cán nhân sinh văn bộ cá đơn người hai ba những học lãnh thư cố tất cuộc".split(" "),
);
const ORG_NOUNS = ["bộ phận", "phòng", "ban", "trung tâm", "khoa", "văn phòng", "hội đồng", "câu lạc bộ", "clb", "nhóm", "tổ", "đội"];
const ORG_NAME_VERBS = new Set(["đào tạo", "tuyển sinh", "truyền thông", "tổng hợp", "khảo thí", "kế toán", "hành chính"]);
// "nhóm phụ trách …", "bộ phận phụ trách …": người/đơn vị đang được nói tới, chưa phải việc
const RELATIVE_HOLDERS = ["bộ phận", "nhóm", "tổ", "đội", "người", "cán bộ", "giảng viên", "nhân sự", "nhân viên", "cá nhân"];
const NON_VERB_PHRASES = ["trực thuộc", "liên quan", "tuyển sinh", "đầu mối", "hiện hành"];
const NOUN_COMPOUNDS = new Set(["thư ký", "giáo vụ", "học vụ", "kế toán", "văn thư", "cố vấn", "thủ quỹ", "chủ nhiệm", "nội dung", "công tác", "kế hoạch", "báo cáo"]);
const AUX = new Set(["đã", "đang", "sẽ", "phải", "cần", "nên", "được", "hãy", "cũng", "vẫn", "dự", "kiến"]);
const FILLERS = [
  "tiếp tục", "chủ động", "khẩn trương", "tập trung", "chú trọng", "có trách nhiệm", "chịu trách nhiệm chính", "chịu trách nhiệm",
  "trực tiếp", "kịp thời", "nghiêm túc", "thường xuyên", "tích cực", "định hướng", "dự kiến", "sẽ", "cần", "phải", "được giao",
  "đã", "đang", "thường trực", "phụ trách", "có nhiệm vụ",
];
const VERBS = `
xây dựng|tổ chức|triển khai|thực hiện|hoàn thiện|hoàn thành|hoàn tất|rà soát|chuẩn bị|đăng ký|gửi|gởi|nộp|báo cáo|
tổng hợp|lập|soạn thảo|soạn|biên soạn|cập nhật|kiểm tra|theo dõi|giám sát|phối hợp|liên hệ|tham gia|tham mưu|đề xuất|
nghiên cứu|bổ sung|điều chỉnh|sửa chữa|sửa lỗi|sửa|lắp đặt|mua sắm|mua|thiết lập|vận hành|nhắc nhở|hướng dẫn|đôn đốc|
điều phối|phụ trách|chủ trì|tiếp nhận|phê duyệt|duyệt|công bố|thông báo|mời|giới thiệu|quản lý|bảo đảm|đảm bảo|khắc phục|
tách|đổi|viết|thiết kế|chạy|đánh giá|kiểm thử|cài đặt|bàn giao|di dời|sắp xếp|bố trí|dọn dẹp|in ấn|phát hành|phát|
trao|tập huấn|đào tạo|chăm sóc|hỗ trợ|vận động|truyền thông|quảng bá|đăng tải|đăng|sản xuất|chụp|quay|dựng|tính|
thu thập|thanh toán|dự trù|nâng cấp|phát triển|tích hợp|phủ sóng|chia|làm việc|làm|xác nhận|xem xét|trao đổi|
thống nhất|góp ý|kết nối|ký kết|đẩy mạnh|tăng cường|duy trì|mở|giảm|tăng|nâng cao|cải thiện|cải tiến|tối ưu|
chuyển đổi|chuyển|đối chiếu|thẩm định|nghiệm thu|thành lập|kiện toàn|cử|điều động|ban hành|tuyển chọn|phỏng vấn|
hiệu chỉnh|chuẩn hóa|chuẩn hoá|số hóa|số hoá|lưu trữ|sao lưu|bảo trì|bảo dưỡng|gia hạn|tạo|chỉnh sửa|cấu hình|
kiểm kê|thống kê|phân tích|lựa chọn|chọn|đón tiếp|tiếp đón|giảng dạy|ra đề|chấm|coi thi|tham dự|lên kế hoạch|
đưa|áp dụng|ứng dụng|khảo sát|quyết toán|tạm ứng|ký|trình|xin|nhắc|xử lý|giải quyết|phổ biến|quán triệt|tuyên truyền|
kêu gọi|huy động|điều hành|cung cấp|chia sẻ|công khai|cấp|phân bổ|hủy|huỷ|rút kinh nghiệm|họp|gặp|khen thưởng|
xếp loại|phân loại|thu hồi|bồi dưỡng|biên tập|dịch|vẽ|lắp|gắn|di chuyển|tìm kiếm|tìm|liên kết|hợp tác|đặt|mở rộng|
rút ngắn|chấn chỉnh|tiến hành|thử nghiệm|vận dụng|ghi nhận|ghi|lấy|nhận|bảo vệ|trình bày|thuyết trình|tham luận|
làm đầu mối|hoàn chỉnh|kiểm định|đo|đặt mua|giữ|chấm điểm|điểm danh|trực|quét|nhập liệu|nhập|giao lưu|dành|
huấn luyện|nhắn|dạy|tuyển dụng|in|tiếp thu|lắng nghe|tiếp cận|điều chuyển|vận hành thử|nắm bắt|nắm rõ|nắm|
đẩy nhanh|rà|trả lời|trả|đóng góp|xếp lịch|xếp|sắp|in ấn|thử|
`.replace(/\n/g, "");
const VERB_LIST = [...new Set(VERBS.split("|").map((v) => v.trim()).filter(Boolean))].sort(
  (a, b) => b.split(" ").length - a.split(" ").length,
);
const VERB_PAIRS = new Set(VERB_LIST.filter((v) => v.split(" ").length === 2));
const GENERIC_WORDS = new Set("phụ trách và chịu nhiệm điều phối triển khai thực hiện theo dõi làm đầu mối chính toàn bộ".split(" "));
const GENERIC = ["phụ trách", "điều phối", "theo dõi", "làm đầu mối", "triển khai", "thực hiện"];
const W = String.raw`(?![\p{L}\p{N}_])`;
const CONTEXT_RE = new RegExp(
  String.raw`^(về|đối với|riêng|trong|từ|sau|căn cứ|nhân dịp|liên quan đến|trên cơ sở|thực hiện chỉ đạo|thực hiện kế hoạch|` +
    String.raw`theo (?:kế hoạch|chỉ đạo|định hướng|quy định|yêu cầu|đề nghị|thông báo|công văn|đó)|` +
    String.raw`hiện tại|hiện nay|ngoài ra|bên cạnh đó|tiếp theo|cụ thể|trước mắt|thời gian tới|trong thời gian tới|` +
    String.raw`hằng năm|hàng năm|hằng tuần|hàng tuần|hằng tháng|hàng tháng)` +
    W,
  "iu",
);
const ADVERB_CONTEXT = new Set([
  "hiện tại", "hiện nay", "ngoài ra", "bên cạnh đó", "tiếp theo", "cụ thể", "trước mắt", "thời gian tới", "trong thời gian tới",
  "hằng năm", "hàng năm", "hằng tuần", "hàng tuần", "hằng tháng", "hàng tháng",
]);
const TOPIC_WORDS = new Set(["về", "đối với", "riêng", "liên quan đến"]);
const STATUS_RE = new RegExp(String.raw`^(đã|đang|hiện|trước đó|kết quả|tình hình)` + W, "iu");
// các từ cắt dưới đây so đúng chữ thường: giữa câu chúng viết thường, còn "Phòng Đảm bảo Chất lượng" là tên riêng
const HARD_CUT_RE = new RegExp(
  String.raw`\s*(;|\(|\.\s|\.$|:\s|\s(?:hoàn thành|hoàn tất|xong)\s(?:trước|trong|chậm|vào)|` +
    String.raw`\s(?:trước ngày|chậm nhất|hạn chót|thời hạn|trước khi|kể từ|bắt đầu từ|nhằm|để|với mục tiêu|` +
    String.raw`với mục đích|đảm bảo|bảo đảm|góp phần|bao gồm|gồm|cần được|phải được)` +
    W +
    ")",
  "gu",
);
const SOFT_CUT_1 = new RegExp(
  String.raw`\s(?:theo đúng|theo|đồng thời|kèm theo|kèm|gắn với|gắn liền|thông qua|trên cơ sở|thay cho|đã được|` +
    String.raw`được|đã|dành cho|trên địa bàn|trên hạ tầng|trên hệ thống|trên nền tảng|trên môi trường|tại|cho|trong|` +
    String.raw`năm học|đối với|khi|do|với|từ|sang|mà|phục vụ|của|như)\s`,
  "gu",
);
const SOFT_CUT_2 = /\s(?:và|hoặc)\s/gu;
const RELATIVE_CUT_RE = /\s(?:mà|đã được|đã từng|đã|được|hiện đang|đang)\s/gu;
const TRAIL_STOP = new Set(
  "và của cho các để với tại trong theo khi những đã đang về từ đến là có được mà như hoặc hay nhằm bằng trên dưới sau trước ở vào ra lên một mỗi cùng đối thì nếu do vì nên này đó phải cần sẽ dành gồm sang giữa cụ thể đạt".split(" "),
);
const KEEP_ENDINGS = new Set(["hiện tại", "đầu vào", "đầu ra", "trở lên", "trở xuống", "đi vào", "đưa vào", "cập nhật vào", "kèm theo"]);
const GIAO_WORDS = new Set("lưu tiếp dịch thông nhận hàng diện thoa hẹn ước kèo ban hữu tranh".split(" "));
const MODALS = ["có nhiệm vụ", "có trách nhiệm", "chịu trách nhiệm", "cần phải", "cần", "phải"];

// ------------------------------------------------------------------ tiện ích (giống hàm Python cùng tên)
const fold = (s: string) => (s || "").normalize("NFC").toLowerCase();
const words = (s: string) => s.split(/\s+/).filter(Boolean);
const STRIP_CHARS = ",.;:!?()[]\"'“”‘’…";
function clean(w: string) {
  let a = 0;
  let b = w.length;
  while (a < b && STRIP_CHARS.includes(w[a])) a++;
  while (b > a && STRIP_CHARS.includes(w[b - 1])) b--;
  return w.slice(a, b);
}
function isCap(w: string) {
  const c = clean(w)[0];
  return Boolean(c) && (/\p{Lu}/u.test(c) || /\d/.test(c));
}
const endsPunct = (w: string) => /[,;:.)]$/.test(w);

function startsWith(ws: string[], i: number, phrase: string) {
  const parts = phrase.split(" ");
  if (i < 0 || i + parts.length > ws.length) return false;
  for (let k = 0; k < parts.length; k++) {
    const w = ws[i + k];
    // cụm nhiều chữ không vắt qua dấu câu: "phụ trách, triển khai" khác "phụ trách triển khai"
    if (k < parts.length - 1 && endsPunct(w)) return false;
    if (fold(clean(w)) !== parts[k]) return false;
  }
  return true;
}

function verbAt(ws: string[], i: number, lower = false): string | null {
  if (i >= ws.length) return null;
  if (NON_VERB_PHRASES.some((p) => startsWith(ws, i, p))) return null;
  if (lower) {
    if (isCap(ws[i]) && !(i > 0 && ws[i - 1].endsWith(")"))) return null;
    if (i > 0) {
      const prev = fold(clean(ws[i - 1]));
      // chữ sau của động từ hai chữ ("đào tạo", "chuyển đổi"): không phải động từ mới
      if (!endsPunct(ws[i - 1]) && VERB_PAIRS.has(fold(prev + " " + clean(ws[i])))) return null;
      if (NOUN_COMPOUNDS.has(fold(prev + " " + clean(ws[i])))) return null;
      if (
        i > 1 &&
        isCap(ws[i - 2]) &&
        !endsPunct(ws[i - 1]) &&
        (verbAt(ws, i - 2) ?? "").split(" ").length === 2 &&
        [...ORG_NAME_VERBS].some((v) => startsWith(ws, i, v))
      )
        return null; // "Phòng Quản lý đào tạo": sau tên viết hoa hai chữ là phần tên
      const before = fold(ws.slice(Math.max(0, i - 2), i).map(clean).join(" "));
      if (ORG_NOUNS.some((o) => before.endsWith(o)) && !endsPunct(ws[i - 1])) {
        const v = verbAt(ws, i);
        const n = v ? v.split(" ").length : 0;
        const nxt = v && i + n < ws.length ? ws[i + n] : "";
        if (v && (ORG_NAME_VERBS.has(v) || (nxt && isCap(nxt)))) return null;
      }
    }
  }
  for (const v of VERB_LIST) if (startsWith(ws, i, v)) return v;
  return null;
}

/** Vị trí dấu phẩy / hai chấm đầu tiên nằm ngoài ngoặc đơn, ngoặc kép; không có thì -1. */
function findSep(s: string) {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "(" || ch === "“") depth++;
    else if ((ch === ")" || ch === "”") && depth) depth--;
    else if (ch === '"') depth = depth ? 0 : 1;
    else if ((ch === "," || ch === ":") && !depth && (i + 1 === s.length || s[i + 1] === " ")) return i;
  }
  return -1;
}

function fillerAt(ws: string[], i: number, depth = 0): string | null {
  for (const f of FILLERS) {
    const n = f.split(" ").length;
    if (!startsWith(ws, i, f) || (i > 0 && isCap(ws[i]))) continue;
    if (verbAt(ws, i + n, true) || (depth < 2 && fillerAt(ws, i + n, depth + 1))) return f;
  }
  return null;
}

function skipParen(ws: string[], i: number) {
  while (i < ws.length - 1 && !/\)[,;:.]?$/.test(ws[i])) i++;
  return i + 1;
}

// ------------------------------------------------------------------ các bước
function stripBullet(s: string) {
  s = s.replace(/^[\s.,;:]+/, "");
  s = s.replace(/^\s*(điều|khoản|mục)\s+\d+[.:]\s+/iu, "");
  return s.replace(/^\s*([-+•*–]|\(?\d{1,2}[.)]|\d+(\s*\.\s*\d+)+\.?|[a-zđ][.)])\s+/u, "");
}

const LEAD_IN_RE = new RegExp(
  String.raw`(^|[,:;]\s*|(?:^|\s)(?:nên|vì vậy|do đó|đồng thời|và|thống nhất)\s+(?=giao|phân công))(` + LEADS.join("|") + String.raw`)\s`,
  "giu",
);
const ABBR_RE = /(^|[\s(])(ths|ts|pgs|gs|ks|cn|ncs|bs|ds|tp|th|st|p|q|tt|đ\/c|v\.v)\.$/iu;

function sentences(s: string) {
  const out: string[] = [];
  for (const part of s.split(/(?<=[.!?])\s+(?=[A-ZĐÀ-Ỹ])/u)) {
    if (out.length && ABBR_RE.test(out[out.length - 1])) out[out.length - 1] += " " + part;
    else if (part.trim()) out.push(part.trim());
  }
  return out;
}

type Lead = { start: number; start2: number; end: number; sep: string; lead: string };

function leadMatch(sent: string): Lead | null {
  LEAD_IN_RE.lastIndex = 0;
  for (const m of sent.matchAll(LEAD_IN_RE)) {
    const start = m.index ?? 0;
    const L: Lead = { start, start2: start + m[1].length, end: start + m[0].length, sep: m[1], lead: fold(m[2]) };
    let after = words(sent.slice(L.end));
    if (!after.length) continue;
    if (L.lead === "giao" && GIAO_WORDS.has(fold(clean(after[0])))) continue;
    if (L.lead.startsWith("giao") || L.lead.startsWith("phân công")) return L;
    let a0 = fold(clean(after[0]));
    if (a0 === "cho" && after.length > 1) {
      after = after.slice(1);
      a0 = fold(clean(after[0]));
    }
    if (isCap(after[0]) || HONORIFICS.has(a0) || ORG_HEADS.has(a0) || verbAt(after, 0)) return L;
  }
  return null;
}

function pickClause(s: string) {
  const ss = sentences(s);
  for (const sent of ss) {
    const m = leadMatch(sent);
    if (m) {
      // "Đối với X: … Giao …", "Về X, giao …": giữ cả câu để bước sau lấy chủ đề X
      if (m.start2 === 0 || CONTEXT_RE.test(sent)) return sent;
      return sent.slice(m.start2);
    }
  }
  for (const sent of ss) if (!STATUS_RE.test(sent) && !/^(tuy nhiên|song|nhưng)(?![\p{L}\p{N}_])/iu.test(sent)) return sent;
  return ss.length ? ss[0] : s;
}

function stripContext(s: string): [string, string, boolean] {
  let topic = "";
  let asLabel = false;
  for (let it = 0; it < 2; it++) {
    const m = CONTEXT_RE.exec(s);
    if (!m) break;
    const tail = s.slice(m[0].length);
    let lead = leadMatch(tail);
    const cut = findSep(tail);
    if (cut >= 0 && tail[cut] === ":" && (!lead || cut < lead.start)) lead = null; // "Đối với X: …"
    let head: string;
    let rest: string;
    let sep: string;
    if (lead && lead.sep.trim()) {
      [head, rest, sep] = [tail.slice(0, lead.start), tail.slice(lead.start2), lead.sep];
    } else if (cut >= 0) {
      [head, rest, sep] = [tail.slice(0, cut), tail.slice(cut + 1).trimStart(), tail[cut]];
    } else break;
    // trạng từ ("Hiện tại, …") phải có dấu phẩy ngay sau; mệnh đề ngữ cảnh không quá 60 chữ
    if (words(head).length > (ADVERB_CONTEXT.has(fold(m[1])) ? 4 : 60)) break;
    if (words(rest).length < MIN_WORDS) break;
    if (TOPIC_WORDS.has(fold(m[1]))) {
      topic = head.replace(/^[ ,:]+|[ ,:]+$/g, "");
      asLabel = sep.trim().startsWith(":") && words(topic).length <= 7;
    }
    s = rest;
  }
  return [s, topic, asLabel];
}

function isPersonLabel(ws: string[]) {
  const lw = ws.map((w) => fold(clean(w)));
  if (!lw.length) return false;
  return (
    HONORIFICS.has(lw[0]) ||
    ORG_HEADS.has(lw[0]) ||
    LEADS.some((ld) => startsWith(ws, 0, ld)) ||
    (SURNAMES.has(lw[0]) && ws.every(isCap) && ws.length >= 2 && ws.length <= 5)
  );
}

function stripLabel(s: string): [string, string] {
  const m = /^([^:;.]{2,70}?)\s*(\([^)]*\))?\s*:\s+(\S.*)$/u.exec(s);
  if (!m) return [s, ""];
  const label = m[1].trim();
  const rest = m[3].trim();
  const ws = words(label);
  if (ws.length > 9 || words(rest).length < 2) return [s, ""];
  const rw = words(rest);
  const restIsTask = Boolean(verbAt(rw, 0) || fillerAt(rw, 0) || (AUX.has(fold(clean(rw[0]))) && verbAt(rw, 1)));
  // nhãn tự nó là một việc ("Triển khai yêu cầu của Nhà trường về …: giải thích"): chính nhãn là tên việc
  if (!restIsTask && verbAt(ws, 0) && !LEADS.some((ld) => startsWith(ws, 0, ld)) && ws.length >= MIN_WORDS) return [label, ""];
  return [rest, isPersonLabel(ws) ? "" : label];
}

function leadEnd(ws: string[]) {
  if (ws.length > 1 && fold(clean(ws[0])) === "giao" && GIAO_WORDS.has(fold(clean(ws[1])))) return 0;
  for (const ld of LEADS) {
    if (startsWith(ws, 0, ld)) {
      let n = ld.split(" ").length;
      if (n < ws.length && fold(clean(ws[n])) === "cho") n++;
      return n;
    }
  }
  return 0;
}

function stripSubject(ws: string[], afterLead: boolean) {
  if (!ws.length) return ws;
  if (!afterLead) {
    if (verbAt(ws, 0)) return ws;
    const first = fold(clean(ws[0]));
    if (!(isCap(ws[0]) || HONORIFICS.has(first) || ORG_HEADS.has(first))) return ws;
  }
  let depth = 0;
  outer: for (let p = 1; p < Math.min(ws.length - 2, 22); p++) {
    const prev = ws[p - 1];
    depth += (prev.match(/\(/g)?.length ?? 0) - (prev.match(/\)/g)?.length ?? 0);
    if (/[;:]$/.test(prev) || (depth <= 0 && prev.endsWith(","))) break;
    for (const mod of MODALS) {
      const n = mod.split(" ").length;
      if (!startsWith(ws, p, mod)) continue;
      const nxt = p + n < ws.length ? ws[p + n] : "";
      if ((verbAt(ws, p + n, true) || fillerAt(ws, p + n) || ["có", "đạt"].includes(fold(clean(nxt)))) && ws.length - p - n >= MIN_WORDS)
        return ws.slice(p + n);
      continue outer;
    }
  }
  const limit = Math.min(ws.length, 16);
  let i = 0;
  while (i < limit) {
    if (ws[i].startsWith("(") && i > 0) {
      i = skipParen(ws, i); // cụm trong ngoặc thuộc chủ thể: (Phụ trách chính: Cô …)
      continue;
    }
    if (i > 0 && (fillerAt(ws, i) || verbAt(ws, i, true))) {
      const v = verbAt(ws, i, true);
      const n = v ? v.split(" ").length : 0;
      // "Nội dung truyền thông phải …": sau "động từ" là trợ từ thì đó là danh từ của chủ thể
      const nxt = v && i + n < ws.length ? fold(clean(ws[i + n])) : "";
      if (v && AUX.has(nxt) && !fillerAt(ws, i)) {
        i += n;
        continue;
      }
      const near = ws.slice(Math.max(0, i - 2), i).map((x) => fold(clean(x)));
      if (v && near.includes("có") && !afterLead) {
        i += n;
        continue;
      }
      if (v === "phụ trách" && RELATIVE_HOLDERS.some((h) => near.join(" ").endsWith(h))) {
        i += 2;
        continue;
      }
      const rest = ws.slice(i);
      return rest.length >= 2 ? rest : ws;
    }
    if (/[;:.]$/.test(ws[i]) && !ABBR_RE.test(ws[i])) return ws; // hết mệnh đề, chưa thấy động từ
    i++;
  }
  return ws;
}

function stripOrgRun(ws: string[], j: number) {
  if (verbAt(ws, j, true)) return j;
  let k = j;
  const limit = Math.min(ws.length, j + 14);
  while (k < limit) {
    if (ws[k].startsWith("(")) {
      k = skipParen(ws, k);
      continue;
    }
    if (k > j && ["để", "nhằm"].includes(fold(clean(ws[k]))) && verbAt(ws, k + 1, true)) return k + 1;
    if (k > j && verbAt(ws, k, true)) return k;
    if (/[;:.]$/.test(ws[k]) && !ABBR_RE.test(ws[k])) return -1;
    k++;
  }
  return -1;
}

function stripFillers(ws: string[]) {
  for (let round = 0; round < 6; round++) {
    if (ws.length < 2) break;
    const f = fillerAt(ws, 0);
    if (f) {
      ws = ws.slice(f.split(" ").length);
      continue;
    }
    // "phối hợp (cùng|với|giữa) Phòng X (để) làm Y", "chủ trì (cùng Phòng X) làm Y", "làm việc với Phòng X làm Y"
    let hit = false;
    for (const v of ["phối hợp", "chủ trì", "làm việc", "cùng với", "cùng"]) {
      if (!startsWith(ws, 0, v)) continue;
      let j = v.split(" ").length;
      if (j < ws.length && ["cùng", "với", "giữa"].includes(fold(clean(ws[j])))) j++;
      const k = v === "chủ trì" && verbAt(ws, j, true) ? j : stripOrgRun(ws, j);
      if (k > 0 && ws.length - k >= 2) {
        ws = ws.slice(k);
        hit = true;
      }
      break;
    }
    if (hit) continue;
    // "thực hiện (việc) rà soát …" → "rà soát …"
    for (const v of ["thực hiện việc", "tiến hành", "thực hiện"]) {
      const n = v.split(" ").length;
      if (startsWith(ws, 0, v) && ws.length > n + 1 && verbAt(ws, n, true)) {
        ws = ws.slice(n);
        hit = true;
        break;
      }
    }
    if (!hit) break;
  }
  return ws;
}

function tidy(ws: string[]) {
  ws = [...ws];
  while (ws.length && (TRAIL_STOP.has(fold(clean(ws[ws.length - 1]))) || !clean(ws[ws.length - 1]))) {
    if (ws.length >= 2 && KEEP_ENDINGS.has(fold(clean(ws[ws.length - 2]) + " " + clean(ws[ws.length - 1])))) break;
    ws.pop();
  }
  for (const k of [1, 2]) {
    // "… an ninh trật tự và tham gia" → bỏ "và tham gia"
    const v = ws.length > k + 3 ? verbAt(ws, ws.length - k) : null;
    if (v && ["và", "hoặc"].includes(fold(clean(ws[ws.length - k - 1]))) && v.split(" ").length === k) {
      ws = ws.slice(0, ws.length - k - 1);
      break;
    }
  }
  let s = ws.join(" ").trim().replace(/[,.;:!?–\- ]+$/u, "");
  s = s.replace(/\s+([,.;:])/g, "$1");
  const comma = s.lastIndexOf(",");
  if (comma >= 0 && words(s.slice(comma + 1)).length === 1 && words(s.slice(0, comma)).length >= MIN_WORDS && verbAt(words(s.slice(comma + 1)), 0, true))
    s = s.slice(0, comma); // đoạn cuối sau dấu phẩy chỉ còn một chữ ("… cho micro mới, thử"): bỏ
  if ((s.match(/\(/g)?.length ?? 0) > (s.match(/\)/g)?.length ?? 0)) s = s.slice(0, s.lastIndexOf("(")).trimEnd();
  if ((s.match(/“/g)?.length ?? 0) > (s.match(/”/g)?.length ?? 0)) s += "”";
  return s;
}

const positions = (rx: RegExp, s: string) => [...s.matchAll(rx)].map((m) => m.index ?? 0);

function shorten(s: string) {
  // cắt cứng ở dấu câu, cụm thời hạn, cụm mục đích; phía trước chưa tới 2 chữ thì tới chỗ cắt sau
  for (const m of s.matchAll(HARD_CUT_RE)) {
    const at = m.index ?? 0;
    if (words(s.slice(0, at)).length >= 2) {
      s = s.slice(0, at);
      break;
    }
  }
  if (s.length <= MAX_NAME) return s;
  // còn dài: mệnh đề phụ → cụm phụ (tại…, năm học…, khi…) hoặc dấu phẩy, lấy chỗ xa nhất trong giới hạn → "và" → theo chữ
  const enough = Math.floor(MAX_NAME / 2);
  const rel = positions(RELATIVE_CUT_RE, s).filter((p) => words(s.slice(0, p)).length >= 4);
  if (rel.length && enough <= rel[0] && rel[0] <= MAX_NAME) return s.slice(0, rel[0]);
  const cuts = [
    ...positions(SOFT_CUT_1, s).filter((p) => p >= 30 && p <= MAX_NAME && words(s.slice(0, p)).length >= 4),
    ...positions(/,\s+/g, s).filter((p) => p >= 20 && p <= MAX_NAME && words(s.slice(0, p)).length >= MIN_WORDS),
  ];
  if (cuts.length) return s.slice(0, Math.max(...cuts));
  const ands = positions(SOFT_CUT_2, s).filter((p) => enough <= p && p <= MAX_NAME);
  if (ands.length) return s.slice(0, ands[ands.length - 1]);
  const head = s.slice(0, MAX_NAME);
  const sp = head.lastIndexOf(" ");
  return (sp > 0 ? head.slice(0, sp) : head) + "…";
}

function isGeneric(core: string) {
  const ws = words(core).map(clean).filter(Boolean).map(fold);
  return ws.length > 0 && ws.every((w) => GENERIC_WORDS.has(w));
}

const capFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function suggestTaskName(text: string) {
  const raw = (text || "").normalize("NFC").replace(/\s+/g, " ").trim();
  if (!raw) return "";
  let s = stripBullet(raw);
  if (s.endsWith(":")) {
    if (!s.slice(0, -1).includes(": ") && s.length <= 120) return tidy(words(s)); // đề mục, không phải việc
    s = s.replace(/,?\s*(cụ thể|như sau|sau đây|bao gồm|gồm)?\s*:$/iu, "");
  }
  s = pickClause(s);
  let topic: string;
  let topicLabel: boolean;
  [s, topic, topicLabel] = stripContext(s);
  let label: string;
  [s, label] = stripLabel(s);
  if (topicLabel && !label) [label, topic] = [capFirst(topic), ""];
  let ws = words(s);
  const n = leadEnd(ws);
  ws = stripFillers(stripSubject(ws.slice(n), Boolean(n)));
  let core = tidy(words(shorten(ws.join(" "))));
  // việc chung chung ("phụ trách và chịu trách nhiệm điều phối, triển khai") thì ghép chủ đề đã bỏ ở bước 2
  if (topic && (words(core).length <= 2 || isGeneric(core))) {
    const clause = fold(s);
    const verb = GENERIC.find((v) => clause.includes(v)) ?? verbAt(words(core), 0) ?? "thực hiện";
    core = tidy(words(shorten(`${verb} ${topic}`)));
  } else if (topic && !label && words(core).length <= 10 && words(topic).length <= 8) {
    label = capFirst(topic);
  }
  if (label) {
    if (!core) core = label;
    else if (label.length + core.length + 2 <= MAX_NAME + 20) {
      const head = verbAt(words(core), 0) || fillerAt(words(core), 0) ? core.charAt(0).toLowerCase() + core.slice(1) : core;
      core = `${label}: ${head}`;
    }
  }
  if (words(core).length < 2) core = tidy(words(shorten(pickClause(stripBullet(raw))))) || tidy(words(stripBullet(raw)));
  return capFirst(core).trim();
}

// ------------------------------------------------------------------ thời hạn
const DATE = String.raw`(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{4}|\d{2}))?`;
const DATE_WORDS = String.raw`(\d{1,2})\s+tháng\s+(\d{1,2})(?:\s*(?:năm|,)\s*(\d{4}))?`;
const KEY = String.raw`(?:trước|chậm nhất|hạn chót|thời hạn|hạn|đến|tới|xong|hoàn thành|hoàn tất)`;
const DEADLINE_RE = new RegExp(KEY + String.raw`\s*:?\s*(?:là\s+|vào\s+)?(?:ngày\s+)?(?:` + DATE_WORDS + "|" + DATE + ")", "giu");
const LABEL_DEADLINE_RE = new RegExp(
  String.raw`(?:thời hạn|hạn chót|hạn)[^.:;\n]{0,40}:\s*(?:ngày\s+)?(?:` + DATE_WORDS + "|" + DATE + ")",
  "giu",
);
const MONTH_RE = /(trước|trong|hết|cuối|thời hạn|hạn)\s*:?\s*tháng\s+(\d{1,2})\s*(?:\/|năm)\s*(\d{4})/giu;
const ANY_DATE_RE = new RegExp(String.raw`ngày\s+(?:` + DATE_WORDS + "|" + DATE + ")", "giu");
const START_RE = /(từ|kể từ|bắt đầu|bắt đầu từ|sau)\s*:?\s*$/iu;

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function makeDate(y: number, m: number, d: number) {
  const out = new Date(y, m - 1, d);
  return out.getFullYear() === y && out.getMonth() === m - 1 && out.getDate() === d ? out : null;
}

function toDate(d: string, m: string, y: string | undefined, ref: Date) {
  const day = Number(d);
  const month = Number(m);
  if (y && y.length === 4) return makeDate(Number(y), month, day);
  if (y) {
    // năm 2 chữ số: "15/12/26"; chữ bị cắt cụt ("27/04/20…") ra năm đã qua thì bỏ năm
    const out = makeDate(2000 + Number(y), month, day);
    if (!out) return null;
    if (out >= new Date(ref.getFullYear() - 1, 0, 1)) return out;
  }
  const start = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
  const out = makeDate(ref.getFullYear(), month, day);
  if (!out) return null;
  return out >= start ? out : makeDate(ref.getFullYear() + 1, month, day);
}

const groups = (m: RegExpMatchArray): [string, string, string | undefined] =>
  m[1] ? [m[1], m[2], m[3]] : [m[4], m[5], m[6]];

/** Hạn ghi trong đoạn, dạng YYYY-MM-DD; không có thì null. Xem find_deadline ở BE. */
export function findDeadline(text: string, ref = new Date()): string | null {
  text = (text || "").normalize("NFC");
  for (const rx of [DEADLINE_RE, LABEL_DEADLINE_RE]) {
    for (const m of text.matchAll(rx)) {
      const found = toDate(...groups(m), ref);
      if (found) return iso(found);
    }
  }
  for (const m of text.matchAll(MONTH_RE)) {
    let month = Number(m[2]);
    let year = Number(m[3]);
    if (month < 1 || month > 12) continue;
    if (fold(m[1]) === "trước") [month, year] = month === 1 ? [12, year - 1] : [month - 1, year];
    return iso(new Date(year, month, 0));
  }
  for (const m of text.matchAll(ANY_DATE_RE)) {
    const at = m.index ?? 0;
    if (START_RE.test(text.slice(Math.max(0, at - 15), at))) continue;
    const found = toDate(...groups(m), ref);
    if (found) return iso(found);
  }
  return null;
}

/** Đoạn vừa có người nhận việc mà chưa đặt tên việc / hạn: điền gợi ý rút từ đoạn. */
export function withTaskFields(b: MinutesBlock): MinutesBlock {
  if (!b.assignees.length) return b;
  const cong_viec = b.cong_viec?.trim() ? b.cong_viec : suggestTaskName(b.text);
  const thoi_han = b.thoi_han || findDeadline(b.text);
  return cong_viec === b.cong_viec && thoi_han === b.thoi_han ? b : { ...b, cong_viec, thoi_han };
}

/** Lỗi giao việc của một đoạn: thiếu R, thiếu A, hoặc nhiều hơn một A. Rỗng = hợp lệ / không giao việc. */
export function taskProblem(b: MinutesBlock): string {
  if (b.loai !== "noi_dung" || !b.assignees.length) return "";
  const accountable = new Set(b.assignees.filter((a) => a.vai_tro === "A").map((a) => a.user_id));
  const miss: string[] = [];
  if (!b.assignees.some((a) => a.vai_tro === "R")) miss.push("chưa có người thực hiện (R)");
  if (!accountable.size) miss.push("chưa có người chịu trách nhiệm (A)");
  else if (accountable.size > 1) miss.push("chỉ được một người chịu trách nhiệm (A)");
  return miss.join(", ");
}
