"""Rút tên việc ngắn và thời hạn từ đoạn giao việc trong biên bản — bằng quy tắc, không dùng AI.

Tên việc = cụm "động từ + việc" ngắn gọn, đọc riêng vẫn hiểu. Các bước:
  1. Chọn câu giao việc trong đoạn (câu có "Giao/Đề nghị/Yêu cầu…"; bỏ câu chỉ tường thuật "Đã…/Hiện…").
  2. Bỏ phần ngữ cảnh đứng đầu: "Về X, giao …", "Đối với X: …", "Trong tuần 10, …", "Theo chỉ đạo của …, …".
  3. Dạng "Nhãn: việc" ("Đoàn Viện: Tổ chức…", "App Sinh viên: hoàn thiện…"): nhãn là người/đơn vị thì bỏ,
     nhãn là sản phẩm/chủ đề thì giữ làm tiền tố "Nhãn: việc".
  4. Bỏ người/đơn vị được giao ("Giao Trung tâm STEAM AI …", "Thầy Phúc có trách nhiệm …"): tìm động từ
     viết thường đầu tiên sau chủ thể (chữ viết hoa là tên riêng: "Phòng Tuyển sinh", "Trung tâm Chuyển đổi số").
  5. Bỏ chữ đệm ("tiếp tục", "chủ động", "phối hợp cùng Phòng X", "chủ trì", "thực hiện việc").
  6. Cắt gọn: dấu câu, cụm thời hạn ("hoàn thành trước…"), cụm mục đích ("nhằm…", "đảm bảo…"); còn dài hơn
     70 ký tự thì cắt ở cụm phụ ("tại…", "năm học…", "khi…"), cuối cùng mới tới "và"; không để chữ nối lửng.
  7. Việc chung chung ("phụ trách", "điều phối, triển khai") thì ghép lại chủ đề ở bước 2.

Chỉ là gợi ý: Thư ký sửa được ở trang Soạn biên bản. Thử trên các đoạn biên bản, kế hoạch, thông báo thật của
Trường: tests/helpers/test_task_text.py. Bản web: SMR_FE/src/utils/taskText.ts (SỬA MỘT BÊN PHẢI SỬA BÊN KIA,
scripts/check_task_text.py so hai bản trên cùng bộ mẫu).
"""

import calendar
import re
import unicodedata
from datetime import date

MAX_NAME = 75
MIN_WORDS = 3

# ------------------------------------------------------------------ từ điển nhỏ
LEADS = ("giao nhiệm vụ cho", "giao nhiệm vụ", "giao cho", "giao", "phân công cho", "phân công", "đề nghị", "yêu cầu",
         "nhờ", "chỉ đạo")
HONORIFICS = {"thầy", "cô", "anh", "chị", "ông", "bà", "em", "đ/c", "ths.", "ts.", "pgs.", "gs.", "ks.", "cn.", "ncs.",
              "ths", "ts", "pgs", "gs", "bs.", "ds.", "đồng"}
SURNAMES = {
    "nguyễn", "trần", "lê", "phạm", "hoàng", "huỳnh", "phan", "vũ", "võ", "đặng", "bùi", "đỗ", "hồ", "ngô", "dương",
    "lý", "đào", "vương", "trịnh", "đinh", "lâm", "phùng", "mai", "tô", "trương", "hà", "cao", "lưu", "kiều", "thái",
    "tạ", "châu", "quách", "lương", "tăng", "từ", "la", "lạc", "mạc", "ninh", "nông", "luyện", "triệu", "văn", "thị",
}
# đầu chủ thể: danh từ chỉ người / đơn vị
ORG_HEADS = {"phòng", "khoa", "viện", "trung", "tt", "ban", "đoàn", "đội", "nhóm", "tổ", "câu", "clb", "hội", "các",
             "mỗi", "toàn", "giảng", "giáo", "gvcn", "gv", "cán", "nhân", "sinh", "văn", "bộ", "cá", "đơn", "người",
             "hai", "ba", "những", "học", "lãnh", "thư", "cố", "tất", "cuộc"}
# danh từ đơn vị: động từ ngay sau là một phần tên khi tiếp theo là tên riêng ("bộ phận phụ trách App X") hoặc là
# tên đơn vị quen thuộc ("phòng đào tạo", "ban truyền thông"); còn lại là động từ thật ("Khoa triển khai …")
ORG_NOUNS = ("bộ phận", "phòng", "ban", "trung tâm", "khoa", "văn phòng", "hội đồng", "câu lạc bộ", "clb", "nhóm",
             "tổ", "đội")
ORG_NAME_VERBS = {"đào tạo", "tuyển sinh", "truyền thông", "tổng hợp", "khảo thí", "kế toán", "hành chính"}
# "nhóm phụ trách …", "bộ phận phụ trách …": người/đơn vị đang được nói tới, chưa phải việc
RELATIVE_HOLDERS = ("bộ phận", "nhóm", "tổ", "đội", "người", "cán bộ", "giảng viên", "nhân sự", "nhân viên", "cá nhân")
NON_VERB_PHRASES = ("trực thuộc", "liên quan", "tuyển sinh", "đầu mối", "hiện hành")
NOUN_COMPOUNDS = {"thư ký", "giáo vụ", "học vụ", "kế toán", "văn thư", "cố vấn", "thủ quỹ", "chủ nhiệm", "nội dung",
                  "công tác", "kế hoạch", "báo cáo"}
AUX = {"đã", "đang", "sẽ", "phải", "cần", "nên", "được", "hãy", "cũng", "vẫn", "dự", "kiến"}
FILLERS = ("tiếp tục", "chủ động", "khẩn trương", "tập trung", "chú trọng", "có trách nhiệm", "chịu trách nhiệm chính",
           "chịu trách nhiệm", "trực tiếp", "kịp thời", "nghiêm túc", "thường xuyên", "tích cực", "định hướng",
           "dự kiến", "sẽ", "cần", "phải", "được giao", "đã", "đang", "thường trực", "phụ trách", "có nhiệm vụ")
VERBS = """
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
""".replace("\n", "")
VERB_LIST = sorted({v.strip() for v in VERBS.split("|") if v.strip()}, key=lambda v: -len(v.split()))
VERB_PAIRS = {v for v in VERB_LIST if len(v.split()) == 2}
GENERIC_WORDS = {"phụ", "trách", "và", "chịu", "nhiệm", "điều", "phối", "triển", "khai", "thực", "hiện", "theo", "dõi",
                 "làm", "đầu", "mối", "chính", "toàn", "bộ"}
GENERIC = ("phụ trách", "điều phối", "theo dõi", "làm đầu mối", "triển khai", "thực hiện")
_W = r"(?![\wÀ-ỹ])"
CONTEXT_RE = re.compile(
    r"^(về|đối với|riêng|trong|từ|sau|căn cứ|nhân dịp|liên quan đến|trên cơ sở|thực hiện chỉ đạo|thực hiện kế hoạch|"
    r"theo (?:kế hoạch|chỉ đạo|định hướng|quy định|yêu cầu|đề nghị|thông báo|công văn|đó)|"
    r"hiện tại|hiện nay|ngoài ra|bên cạnh đó|tiếp theo|cụ thể|trước mắt|thời gian tới|trong thời gian tới|"
    r"hằng năm|hàng năm|hằng tuần|hàng tuần|hằng tháng|hàng tháng)" + _W,
    re.IGNORECASE,
)
ADVERB_CONTEXT = ("hiện tại", "hiện nay", "ngoài ra", "bên cạnh đó", "tiếp theo", "cụ thể", "trước mắt", "thời gian tới",
                  "trong thời gian tới", "hằng năm", "hàng năm", "hằng tuần", "hàng tuần", "hằng tháng", "hàng tháng")
TOPIC_WORDS = ("về", "đối với", "riêng", "liên quan đến")
STATUS_RE = re.compile(r"^(đã|đang|hiện|trước đó|kết quả|tình hình)" + _W, re.IGNORECASE)
HARD_CUT_RE = re.compile(
    r"\s*(;|\(|\.\s|\.$|:\s|\s(?:hoàn thành|hoàn tất|xong)\s(?:trước|trong|chậm|vào)|"
    r"\s(?:trước ngày|chậm nhất|hạn chót|thời hạn|trước khi|kể từ|bắt đầu từ|nhằm|để|với mục tiêu|"
    r"với mục đích|đảm bảo|bảo đảm|góp phần|bao gồm|gồm|cần được|phải được)" + _W + ")",
)
# cắt khi còn dài: các cụm phụ trước, "và" sau cùng
SOFT_CUTS = (
    re.compile(r"\s(?:theo đúng|theo|đồng thời|kèm theo|kèm|gắn với|gắn liền|thông qua|trên cơ sở|thay cho|đã được|"
               r"được|đã|dành cho|trên địa bàn|trên hạ tầng|trên hệ thống|trên nền tảng|trên môi trường|tại|cho|trong|"
               r"năm học|đối với|khi|do|với|từ|sang|mà|phục vụ|của|như)\s"),
    re.compile(r"\s(?:và|hoặc)\s"),
)
# mệnh đề phụ bổ nghĩa ("… trường THPT mà Viện đã kết nối", "… đã được BGH phê duyệt"): cắt ở chỗ xuất hiện đầu tiên
RELATIVE_CUT_RE = re.compile(r"\s(?:mà|đã được|đã từng|đã|được|hiện đang|đang)\s")
# các từ cắt trên đều so đúng chữ thường: giữa câu chúng viết thường, còn "Phòng Đảm bảo Chất lượng" là tên riêng
TRAIL_STOP = {
    "và", "của", "cho", "các", "để", "với", "tại", "trong", "theo", "khi", "những", "đã", "đang", "về", "từ", "đến",
    "là", "có", "được", "mà", "như", "hoặc", "hay", "nhằm", "bằng", "trên", "dưới", "sau", "trước", "ở", "vào", "ra",
    "lên", "một", "mỗi", "cùng", "đối", "thì", "nếu", "do", "vì", "nên", "này", "đó", "phải", "cần", "sẽ",
    "dành", "gồm", "sang", "giữa", "cụ", "thể", "đạt",
}


def _fold(s):
    return unicodedata.normalize("NFC", s or "").casefold()


def _clean(w):
    return w.strip(",.;:!?()[]\"'“”‘’…")


def _is_cap(w):
    w = _clean(w)
    return bool(w) and (w[0].isupper() or w[0].isdigit())


def _starts_with(words, i, phrase):
    parts = phrase.split()
    if i < 0 or i + len(parts) > len(words):
        return False
    for k, p in enumerate(parts):
        w = words[i + k]
        # cụm nhiều chữ không vắt qua dấu câu: "phụ trách, triển khai" khác "phụ trách triển khai"
        if k < len(parts) - 1 and re.search(r"[,;:.)]$", w):
            return False
        if _fold(_clean(w)) != p:
            return False
    return True


def _verb_at(words, i, lower=False):
    """Cụm động từ bắt đầu tại words[i]. lower=True (giữa câu): chữ viết hoa là tên riêng, không phải động từ;
    chữ nằm trong tên ghép ("Chuyển đổi số", "thư ký", "phòng đào tạo") cũng không phải động từ."""
    if i >= len(words):
        return None
    if any(_starts_with(words, i, p) for p in NON_VERB_PHRASES):
        return None
    if lower:
        if _is_cap(words[i]) and not (i > 0 and words[i - 1].endswith(")")):
            return None
        if i > 0:
            prev = _fold(_clean(words[i - 1]))
            if not re.search(r"[,;:.)]$", words[i - 1]) and _fold(prev + " " + _clean(words[i])) in VERB_PAIRS:
                return None  # chữ sau của động từ hai chữ ("đào tạo", "chuyển đổi"): không phải động từ mới
            if _fold(prev + " " + _clean(words[i])) in NOUN_COMPOUNDS:
                return None
            if (i > 1 and _is_cap(words[i - 2]) and not re.search(r"[,;:.)]$", words[i - 1])
                    and (_verb_at(words, i - 2) or "").count(" ") == 1
                    and any(_starts_with(words, i, v) for v in ORG_NAME_VERBS)):
                return None  # "Phòng Quản lý đào tạo": sau tên viết hoa hai chữ là phần tên
            before = _fold(" ".join(_clean(x) for x in words[max(0, i - 2): i]))
            if before.endswith(ORG_NOUNS) and not re.search(r"[,;:.)]$", words[i - 1]):
                v = _verb_at(words, i)
                nxt = words[i + len(v.split())] if v and i + len(v.split()) < len(words) else ""
                if v and (v in ORG_NAME_VERBS or (nxt and _is_cap(nxt))):
                    return None  # "Phòng đào tạo", "Ban truyền thông", "bộ phận phụ trách App X"
    for v in VERB_LIST:
        if _starts_with(words, i, v):
            return v
    return None


def _find_sep(s):
    """Vị trí dấu phẩy / hai chấm đầu tiên nằm ngoài ngoặc đơn, ngoặc kép; không có thì None."""
    depth = 0
    for i, ch in enumerate(s):
        if ch in "(“":
            depth += 1
        elif ch in ")”" and depth:
            depth -= 1
        elif ch == '"':
            depth = 0 if depth else 1
        elif ch in ",:" and not depth and (i + 1 == len(s) or s[i + 1] == " "):
            return i
    return None


def _filler_at(words, i, depth=0):
    for f in FILLERS:
        n = len(f.split())
        if not _starts_with(words, i, f) or (i > 0 and _is_cap(words[i])):
            continue
        if _verb_at(words, i + n, lower=True) or (depth < 2 and _filler_at(words, i + n, depth + 1)):
            return f
    return None


def _skip_paren(words, i):
    """words[i] mở ngoặc: trả chỉ số ngay sau chữ đóng ngoặc."""
    while i < len(words) - 1 and not re.search(r"\)[,;:.]?$", words[i]):
        i += 1
    return i + 1


# ------------------------------------------------------------------ các bước
def _strip_bullet(s):
    s = re.sub(r"^[\s.,;:]+", "", s)
    s = re.sub(r"^\s*(điều|khoản|mục)\s+\d+[.:]\s+", "", s, flags=re.IGNORECASE)
    return re.sub(r"^\s*([-+•*–]|\(?\d{1,2}[.)]|\d+(\s*\.\s*\d+)+\.?|[a-zđ][.)])\s+", "", s)


# từ giao việc: đầu câu / sau dấu câu; sau liên từ ("nên giao …") chỉ nhận "giao", "phân công" (vì "yêu cầu",
# "đề nghị" sau "và" thường là danh từ: "… phù hợp với định hướng chung và yêu cầu vận hành")
_LEAD_IN_RE = re.compile(
    r"(^|[,:;]\s*|(?:^|\s)(?:nên|vì vậy|do đó|đồng thời|và|thống nhất)\s+(?=giao|phân công))(" + "|".join(LEADS) + r")\s",
    re.IGNORECASE,
)


_ABBR_RE = re.compile(r"(^|[\s(])(ths|ts|pgs|gs|ks|cn|ncs|bs|ds|tp|th|st|p|q|tt|đ/c|v\.v)\.$", re.IGNORECASE)


def _sentences(s):
    out = []
    for part in re.split(r"(?<=[.!?])\s+(?=[A-ZĐÀ-Ỹ])", s):
        if out and _ABBR_RE.search(out[-1]):
            out[-1] += " " + part
        elif part.strip():
            out.append(part.strip())
    return out


GIAO_WORDS = {"lưu", "tiếp", "dịch", "thông", "nhận", "hàng", "diện", "thoa", "hẹn", "ước", "kèo", "ban", "hữu", "tranh"}


def _lead_match(sent):
    """Từ giao việc thật trong câu (bỏ "yêu cầu chuyên môn", "đề nghị của …" là danh từ; "giao lưu", "giao tiếp"…)."""
    for m in _LEAD_IN_RE.finditer(sent):
        lead = _fold(m.group(2))
        after = sent[m.end():].split()
        if not after:
            continue
        if lead == "giao" and _fold(_clean(after[0])) in GIAO_WORDS:
            continue
        if lead.startswith(("giao", "phân công")):
            return m
        a0 = _fold(_clean(after[0]))
        if a0 == "cho" and len(after) > 1:
            after, a0 = after[1:], _fold(_clean(after[1]))
        if _is_cap(after[0]) or a0 in HONORIFICS or a0 in ORG_HEADS or _verb_at(after, 0):
            return m
    return None


def _pick_clause(s):
    """Câu giao việc: câu đầu tiên có từ giao việc; không có thì bỏ các câu tường thuật đứng đầu."""
    sentences = _sentences(s)
    for sent in sentences:
        m = _lead_match(sent)
        if m:
            # "Đối với X: … Giao …", "Về X, giao …": giữ cả câu để bước sau lấy chủ đề X
            if m.start(2) == 0 or CONTEXT_RE.match(sent):
                return sent
            return sent[m.start(2):]
    for sent in sentences:
        if not STATUS_RE.match(sent) and not re.match(r"(tuy nhiên|song|nhưng)\b", sent, re.IGNORECASE):
            return sent
    return sentences[0] if sentences else s


def _strip_context(s):
    """'Về X, giao …' → 'giao …'. Trả (phần còn lại, chủ đề X, X có đứng như tiêu đề không ("Đối với X: …"))."""
    topic, as_label = "", False
    for _ in range(2):
        m = CONTEXT_RE.match(s)
        if not m:
            break
        tail = s[m.end():]
        lead = _lead_match(tail)
        cut = _find_sep(tail)
        if cut is not None and tail[cut] == ":" and (not lead or cut < lead.start()):
            lead = None  # "Đối với X: …": chủ đề dừng ở dấu hai chấm
        if lead and lead.group(1).strip():  # "Về X, Y, giao …": chủ đề kéo tới ngay trước từ giao việc
            head, rest, sep = tail[: lead.start()], tail[lead.start(2):], lead.group(1)
        elif cut is not None:
            head, rest, sep = tail[:cut], tail[cut + 1:].lstrip(), tail[cut]
        else:
            break
        # trạng từ ("Hiện tại, …") phải có dấu phẩy ngay sau; mệnh đề ngữ cảnh không quá 60 chữ
        if len(head.split()) > (4 if _fold(m.group(1)) in ADVERB_CONTEXT else 60):
            break
        if len(rest.split()) < MIN_WORDS:
            break
        if _fold(m.group(1)) in TOPIC_WORDS:
            topic = head.strip(" ,:")
            as_label = sep.strip().startswith(":") and len(topic.split()) <= 7
        s = rest
    return s, topic, as_label


def _is_person_label(words):
    lw = [_fold(_clean(w)) for w in words]
    if not lw:
        return False
    return (
        lw[0] in HONORIFICS
        or lw[0] in ORG_HEADS
        or any(_starts_with(words, 0, ld) for ld in LEADS)
        or (lw[0] in SURNAMES and all(_is_cap(w) for w in words) and 2 <= len(words) <= 5)
    )


def _strip_label(s):
    """'Nhãn: việc'. Trả (việc, nhãn chủ đề hoặc '')."""
    m = re.match(r"^([^:;.]{2,70}?)\s*(\([^)]*\))?\s*:\s+(\S.*)$", s)
    if not m:
        return s, ""
    label, rest = m.group(1).strip(), m.group(3).strip()
    words = label.split()
    if len(words) > 9 or len(rest.split()) < 2:
        return s, ""
    rw = rest.split()
    rest_is_task = bool(_verb_at(rw, 0) or _filler_at(rw, 0) or (_fold(_clean(rw[0])) in AUX and _verb_at(rw, 1)))
    # nhãn tự nó là một việc ("Triển khai yêu cầu của Nhà trường về …: giải thích"): chính nhãn là tên việc
    if (not rest_is_task and _verb_at(words, 0) and not any(_starts_with(words, 0, ld) for ld in LEADS)
            and len(words) >= MIN_WORDS):
        return label, ""
    return rest, ("" if _is_person_label(words) else label)


def _lead_end(words):
    if len(words) > 1 and _fold(_clean(words[0])) == "giao" and _fold(_clean(words[1])) in GIAO_WORDS:
        return 0
    for ld in LEADS:
        if _starts_with(words, 0, ld):
            n = len(ld.split())
            if n < len(words) and _fold(_clean(words[n])) == "cho":
                n += 1
            return n
    return 0


def _strip_subject(words, after_lead):
    """Bỏ chủ thể (người/đơn vị) đứng trước động từ (hoặc chữ đệm "tiếp tục", "chủ động"…) đầu tiên.
    Sau từ giao việc chắc chắn có chủ thể; đầu câu thì chủ thể phải bắt đầu bằng tên riêng / danh xưng / đơn vị."""
    if not words:
        return words
    if not after_lead:
        if _verb_at(words, 0):
            return words
        first = _fold(_clean(words[0]))
        if not (_is_cap(words[0]) or first in HONORIFICS or first in ORG_HEADS):
            return words
    depth = 0
    for p in range(1, min(len(words) - 2, 22)):
        prev = words[p - 1]
        depth += prev.count("(") - prev.count(")")
        if re.search(r"[;:]$", prev) or (depth <= 0 and prev.endswith(",")):
            break
        for mod in ("có nhiệm vụ", "có trách nhiệm", "chịu trách nhiệm", "cần phải", "cần", "phải"):
            n = len(mod.split())
            if not _starts_with(words, p, mod):
                continue
            nxt = words[p + n] if p + n < len(words) else ""
            if (_verb_at(words, p + n, lower=True) or _filler_at(words, p + n)
                    or _fold(_clean(nxt)) in ("có", "đạt")) and len(words) - p - n >= MIN_WORDS:
                return words[p + n:]
            break
    limit = min(len(words), 16)
    i = 0
    while i < limit:
        if words[i].startswith("(") and i > 0:  # cụm trong ngoặc thuộc chủ thể: (Phụ trách chính: Cô …)
            i = _skip_paren(words, i)
            continue
        if i > 0 and (_filler_at(words, i) or _verb_at(words, i, lower=True)):
            v = _verb_at(words, i, lower=True)
            # "Nội dung truyền thông phải …": sau "động từ" là trợ từ thì đó là danh từ của chủ thể
            nxt = _fold(_clean(words[i + len(v.split())])) if v and i + len(v.split()) < len(words) else ""
            if v and nxt in AUX and not _filler_at(words, i):
                i += len(v.split())
                continue
            near = [_fold(_clean(x)) for x in words[max(0, i - 2): i]]
            if v and "có" in near and not after_lead:
                i += len(v.split())
                continue
            if v == "phụ trách" and " ".join(near).endswith(RELATIVE_HOLDERS):
                i += 2
                continue
            rest = words[i:]
            return rest if len(rest) >= 2 else words
        if re.search(r"[;:.]$", words[i]) and not _ABBR_RE.search(words[i]):  # hết mệnh đề, chưa thấy động từ
            return words
        i += 1
    return words


def _strip_org_run(words, j):
    """Từ words[j]: bỏ tên đơn vị/người ("Phòng Tuyển sinh", "Trung tâm Hạ tầng số và Câu lạc bộ") tới động từ
    viết thường kế tiếp. Trả chỉ số động từ hoặc -1."""
    if _verb_at(words, j, lower=True):
        return j
    k, limit = j, min(len(words), j + 14)
    while k < limit:
        if words[k].startswith("("):
            k = _skip_paren(words, k)
            continue
        if k > j and _fold(_clean(words[k])) in ("để", "nhằm") and _verb_at(words, k + 1, lower=True):
            return k + 1
        if k > j and _verb_at(words, k, lower=True):
            return k
        if re.search(r"[;:.]$", words[k]) and not _ABBR_RE.search(words[k]):
            return -1
        k += 1
    return -1


def _strip_fillers(words):
    for _ in range(6):
        if len(words) < 2:
            break
        f = _filler_at(words, 0)
        if f:
            words = words[len(f.split()):]
            continue
        # "phối hợp (cùng|với|giữa) Phòng X (để) làm Y", "chủ trì (cùng Phòng X) làm Y", "làm việc với Phòng X làm Y"
        hit = False
        for v in ("phối hợp", "chủ trì", "làm việc", "cùng với", "cùng"):
            if not _starts_with(words, 0, v):
                continue
            j = len(v.split())
            if j < len(words) and _fold(_clean(words[j])) in ("cùng", "với", "giữa"):
                j += 1
            if v == "chủ trì" and _verb_at(words, j, lower=True):
                k = j
            else:
                k = _strip_org_run(words, j)
            if k > 0 and len(words) - k >= 2:
                words, hit = words[k:], True
            break
        if hit:
            continue
        # "thực hiện (việc) rà soát …" → "rà soát …"
        for v in ("thực hiện việc", "tiến hành", "thực hiện"):
            n = len(v.split())
            if _starts_with(words, 0, v) and len(words) > n + 1 and _verb_at(words, n, lower=True):
                words, hit = words[n:], True
                break
        if not hit:
            break
    return words


KEEP_ENDINGS = {"hiện tại", "đầu vào", "đầu ra", "trở lên", "trở xuống", "đi vào", "đưa vào", "cập nhật vào", "kèm theo"}


def _tidy(words):
    while words and (_fold(_clean(words[-1])) in TRAIL_STOP or not _clean(words[-1])):
        if len(words) >= 2 and _fold(_clean(words[-2]) + " " + _clean(words[-1])) in KEEP_ENDINGS:
            break
        words = words[:-1]
    for k in (1, 2):  # "… an ninh trật tự và tham gia" → bỏ "và tham gia"
        if len(words) > k + 3 and _fold(_clean(words[-k - 1])) in ("và", "hoặc") and _verb_at(words, len(words) - k) \
                and len(_verb_at(words, len(words) - k).split()) == k:
            words = words[: -k - 1]
            break
    s = " ".join(words).strip().rstrip(",.;:!?–- ")
    s = re.sub(r"\s+([,.;:])", r"\1", s)
    head, sep, last = s.rpartition(",")
    if sep and len(last.split()) == 1 and len(head.split()) >= MIN_WORDS and _verb_at(last.split(), 0, lower=True):
        s = head  # đoạn cuối sau dấu phẩy chỉ còn một chữ ("… cho micro mới, thử"): bỏ
    if s.count("(") > s.count(")"):
        s = s[: s.rfind("(")].rstrip()
    if s.count("“") > s.count("”"):
        s += "”"
    return s


def _shorten(s):
    # cắt cứng ở dấu câu, cụm thời hạn, cụm mục đích; phía trước chưa tới 2 chữ thì tới chỗ cắt sau
    pos = 0
    while True:
        m = HARD_CUT_RE.search(s, pos)
        if not m:
            break
        if len(s[: m.start()].split()) >= 2:
            s = s[: m.start()]
            break
        pos = m.end()
    if len(s) <= MAX_NAME:
        return s
    # còn dài: mệnh đề phụ → cụm phụ (tại…, năm học…, khi…) hoặc dấu phẩy, lấy chỗ xa nhất còn trong giới hạn
    # → "và" → cắt theo chữ
    enough = MAX_NAME // 2
    rel = [m.start() for m in RELATIVE_CUT_RE.finditer(s) if len(s[: m.start()].split()) >= 4]
    if rel and enough <= rel[0] <= MAX_NAME:
        return s[: rel[0]]
    cuts = [m.start() for m in SOFT_CUTS[0].finditer(s) if 30 <= m.start() <= MAX_NAME and len(s[: m.start()].split()) >= 4]
    cuts += [m.start() for m in re.finditer(r",\s+", s) if 20 <= m.start() <= MAX_NAME and len(s[: m.start()].split()) >= MIN_WORDS]
    if cuts:
        return s[: max(cuts)]
    cuts = [m.start() for m in SOFT_CUTS[1].finditer(s) if enough <= m.start() <= MAX_NAME]
    if cuts:
        return s[: cuts[-1]]
    return s[:MAX_NAME].rsplit(" ", 1)[0] + "…"


def _is_generic(core):
    words = [_fold(_clean(w)) for w in core.split() if _clean(w)]
    return bool(words) and all(w in GENERIC_WORDS for w in words)


def suggest_task_name(text):
    raw = re.sub(r"\s+", " ", unicodedata.normalize("NFC", text or "")).strip()
    if not raw:
        return ""
    s = _strip_bullet(raw)
    if s.endswith(":"):
        if ": " not in s[:-1] and len(s) <= 120:  # đề mục ("Công tác khảo thí, thi cử và học vụ:"), không phải việc
            return _tidy(s.split())
        s = re.sub(r",?\s*(cụ thể|như sau|sau đây|bao gồm|gồm)?\s*:$", "", s, flags=re.IGNORECASE)
    s = _pick_clause(s)
    s, topic, topic_label = _strip_context(s)
    s, label = _strip_label(s)
    if topic_label and not label:
        label, topic = topic[:1].upper() + topic[1:], ""
    words = s.split()
    n = _lead_end(words)
    words = _strip_fillers(_strip_subject(words[n:], after_lead=bool(n)))
    core = _tidy(_shorten(" ".join(words)).split())
    # việc chung chung ("phụ trách và chịu trách nhiệm điều phối, triển khai") thì ghép chủ đề đã bỏ ở bước 2
    if topic and (len(core.split()) <= 2 or _is_generic(core)):
        clause = _fold(s)
        verb = next((v for v in GENERIC if v in clause), None) or _verb_at(core.split(), 0) or "thực hiện"
        core = _tidy(_shorten(f"{verb} {topic}").split())
    elif topic and not label and len(core.split()) <= 10 and len(topic.split()) <= 8:
        label = topic[:1].upper() + topic[1:]
    if label:
        if not core:
            core = label
        elif len(label) + len(core) + 2 <= MAX_NAME + 20:
            head = core[:1].lower() + core[1:] if _verb_at(core.split(), 0) or _filler_at(core.split(), 0) else core
            core = f"{label}: {head}"
    if len(core.split()) < 2:  # quy tắc cắt quá tay: dùng câu gốc cắt gọn
        core = _tidy(_shorten(_pick_clause(_strip_bullet(raw))).split()) or _tidy(_strip_bullet(raw).split())
    return (core[:1].upper() + core[1:]).strip()


# ------------------------------------------------------------------ thời hạn
_DATE = r"(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{4}|\d{2}))?"
_DATE_WORDS = r"(\d{1,2})\s+tháng\s+(\d{1,2})(?:\s*(?:năm|,)\s*(\d{4}))?"
_KEY = r"(?:trước|chậm nhất|hạn chót|thời hạn|hạn|đến|tới|xong|hoàn thành|hoàn tất)"
_DEADLINE_RE = re.compile(
    _KEY + r"\s*:?\s*(?:là\s+|vào\s+)?(?:ngày\s+)?(?:" + _DATE_WORDS + "|" + _DATE + ")", re.IGNORECASE
)
_LABEL_DEADLINE_RE = re.compile(
    r"(?:thời hạn|hạn chót|hạn)[^.:;\n]{0,40}:\s*(?:ngày\s+)?(?:" + _DATE_WORDS + "|" + _DATE + ")", re.IGNORECASE
)
_MONTH_RE = re.compile(
    r"(trước|trong|hết|cuối|thời hạn|hạn)\s*:?\s*tháng\s+(\d{1,2})\s*(?:/|năm)\s*(\d{4})", re.IGNORECASE
)
_ANY_DATE_RE = re.compile(r"ngày\s+(?:" + _DATE_WORDS + "|" + _DATE + ")", re.IGNORECASE)
_START_RE = re.compile(r"(từ|kể từ|bắt đầu|bắt đầu từ|sau)\s*:?\s*$", re.IGNORECASE)


def _to_date(d, m, y, ref):
    try:
        day, month = int(d), int(m)
        if y and len(y) == 4:
            return date(int(y), month, day)
        if y:  # năm 2 chữ số: "15/12/26"; chữ bị cắt cụt ("27/04/20…") ra năm đã qua thì bỏ năm
            out = date(2000 + int(y), month, day)
            if out >= date(ref.year - 1, 1, 1):
                return out
        out = date(ref.year, month, day)
        return out if out >= ref else date(ref.year + 1, month, day)
    except (TypeError, ValueError):
        return None


def _groups(m):
    g = m.groups()
    return (g[0], g[1], g[2]) if g[0] else (g[3], g[4], g[5])


def find_deadline(text, ref=None):
    """Hạn ghi trong đoạn. Ưu tiên "trước ngày / hạn / chậm nhất / hoàn thành …" (cả dạng "ngày 15 tháng 12 năm
    2026"); "trong tháng 01/2026" → ngày cuối tháng, "trước tháng 05/2026" → ngày cuối tháng trước đó; không có thì
    lấy "ngày dd/mm" đầu tiên (bỏ ngày bắt đầu "từ ngày …"). Không ghi năm thì lấy năm của ngày họp."""
    ref = ref or date.today()
    text = unicodedata.normalize("NFC", text or "")
    for rx in (_DEADLINE_RE, _LABEL_DEADLINE_RE):
        for m in rx.finditer(text):
            found = _to_date(*_groups(m), ref)
            if found:
                return found
    for m in _MONTH_RE.finditer(text):
        month, year = int(m.group(2)), int(m.group(3))
        if not 1 <= month <= 12:
            continue
        if _fold(m.group(1)) == "trước":
            month, year = (12, year - 1) if month == 1 else (month - 1, year)
        return date(year, month, calendar.monthrange(year, month)[1])
    for m in _ANY_DATE_RE.finditer(text):
        if _START_RE.search(text[max(0, m.start() - 15): m.start()]):
            continue
        found = _to_date(*_groups(m), ref)
        if found:
            return found
    return None
