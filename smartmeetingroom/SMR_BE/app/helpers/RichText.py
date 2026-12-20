"""Định dạng chữ trong trang Soạn biên bản (đậm, nghiêng, gạch chân, màu chữ, tô sáng).

Trình duyệt gửi đoạn dạng HTML. Chỉ giữ đúng mấy thẻ và kiểu chữ thanh công cụ tạo ra, còn lại bỏ thẻ,
giữ chữ (không bao giờ giữ script, thuộc tính sự kiện, đường dẫn...). Kết quả giữ gần y như trình duyệt
viết ra để sau khi lưu ô đang gõ không bị vẽ lại, con trỏ không nhảy.
"""

import html
import re
from html.parser import HTMLParser

_SIMPLE = {"b": "b", "strong": "b", "i": "i", "em": "i", "u": "u", "s": "s", "strike": "s"}
_BREAK_BLOCKS = {"div", "p", "li"}
_SKIP_CONTENT = {"script", "style", "template", "iframe", "object", "noscript", "title"}
_VALUE = r"#[0-9a-fA-F]{3,8}|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(?:,\s*[\d.]+\s*)?\)|[a-zA-Z]{3,20}"
_STYLE_RULES = {
    "color": re.compile(rf"^(?:{_VALUE})$"),
    "background-color": re.compile(rf"^(?:{_VALUE})$"),
    "font-weight": re.compile(r"^(?:bold|700)$"),
    "font-style": re.compile(r"^italic$"),
    "text-decoration": re.compile(r"^(?:underline|line-through)$"),
    "text-decoration-line": re.compile(r"^(?:underline|line-through)$"),
    # Ba phông chữ trên thanh công cụ (trình duyệt có thể bọc tên trong dấu ngoặc kép)
    "font-family": re.compile(r'^"?(?:Times New Roman|Arial|Calibri)"?$'),
}
_UNSAFE_WORD = re.compile(r"expression|url|javascript", re.IGNORECASE)


def _clean_style(style):
    out = []
    for decl in (style or "").split(";"):
        if ":" not in decl:
            continue
        prop, value = decl.split(":", 1)
        prop, value = prop.strip().lower(), value.strip()
        rule = _STYLE_RULES.get(prop)
        if rule and rule.match(value) and not _UNSAFE_WORD.search(value):
            out.append(f"{prop}: {value};")
    return " ".join(out)


class _Cleaner(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out = []
        self.text = []
        self.stack = []  # thẻ đóng tương ứng (None = thẻ bị bỏ)
        self.skip = 0
        self.has_format = False

    def _line_break(self):
        if self.text and not self.text[-1].endswith("\n"):
            self.out.append("<br>")
            self.text.append("\n")

    def handle_starttag(self, tag, attrs):
        if tag in _SKIP_CONTENT:
            self.skip += 1
            return
        if self.skip:
            return
        attrs = dict(attrs)
        if tag == "br":
            self.out.append("<br>")
            self.text.append("\n")
            return
        if tag in _BREAK_BLOCKS:
            self._line_break()
            self.stack.append(None)
            return
        if tag in _SIMPLE:
            # Trình duyệt hay gắn màu thẳng vào thẻ sẵn có: <u style="color: ...">
            name = _SIMPLE[tag]
            style = _clean_style(attrs.get("style"))
            self.out.append(f'<{name} style="{html.escape(style, quote=True)}">' if style else f"<{name}>")
            self.stack.append(name)
            self.has_format = True
            return
        style = ""
        if tag == "span":
            style = _clean_style(attrs.get("style"))
        elif tag == "font" and attrs.get("color"):
            style = _clean_style(f"color: {attrs['color']}")
        if style:
            self.out.append(f'<span style="{html.escape(style, quote=True)}">')
            self.stack.append("span")
            self.has_format = True
        else:
            self.stack.append(None)

    def handle_startendtag(self, tag, attrs):
        if tag == "br" and not self.skip:
            self.out.append("<br>")
            self.text.append("\n")

    def handle_endtag(self, tag):
        if tag in _SKIP_CONTENT:
            self.skip = max(0, self.skip - 1)
            return
        if self.skip or tag == "br" or not self.stack:
            return
        name = self.stack.pop()
        if name:
            self.out.append(f"</{name}>")

    def handle_data(self, data):
        if self.skip or not data:
            return
        self.out.append(html.escape(data, quote=False).replace("\xa0", "&nbsp;"))
        self.text.append(data.replace("\xa0", " "))


def sanitize(raw):
    """Trả về (html đã lọc hoặc None nếu đoạn không có định dạng nào, chữ thuần)."""
    parser = _Cleaner()
    parser.feed(raw or "")
    parser.close()
    while parser.stack:
        name = parser.stack.pop()
        if name:
            parser.out.append(f"</{name}>")
    text = "".join(parser.text).strip()
    return ("".join(parser.out) if parser.has_format else None), text
