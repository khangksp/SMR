"""Gỡ phần GỬI tiếng/hình khỏi bản mô tả kết nối WebRTC (SDP) của người chưa được phép nói.

Tiếng và hình đi thẳng giữa các trình duyệt, máy chủ chỉ chuyển tín hiệu kết nối. Vì vậy chặn ở đây: đổi hướng
"gửi và nhận" thành "chỉ nhận" trước khi chuyển đi → máy bên kia không mở đường nhận tiếng/hình của người đó, dù họ
có sửa trang web để tự bật mic. Vẫn chuyển tín hiệu (không bỏ hẳn) để kết nối nghe người khác nói không bị kẹt."""

import re

_RECEIVE_ONLY = {"a=sendrecv": "a=recvonly", "a=sendonly": "a=inactive"}
_DIRECTIONS = ("a=sendrecv", "a=sendonly", "a=recvonly", "a=inactive")


def strip_outgoing_media(sdp: str) -> str:
    # Tách theo MỌI kiểu xuống dòng: trình duyệt đọc được cả "\n" lẫn "\r\n", trộn hai kiểu để giấu dòng hướng
    # gửi thì ở đây vẫn phải thấy.
    lines = re.split(r"\r\n|\n|\r", sdp)
    out: list[str] = []
    session_direction = "a=sendrecv"  # mặc định của chuẩn SDP khi không ghi hướng
    in_media = False  # đang ở trong một mục m=audio / m=video
    has_direction = True
    in_session = True

    def close_section():
        # mục tiếng/hình không ghi hướng = theo hướng chung của phiên → phải ghi rõ ra là không gửi
        if in_media and not has_direction:
            at = len(out)
            while at > 0 and out[at - 1] == "":
                at -= 1
            out.insert(at, _RECEIVE_ONLY.get(session_direction, session_direction))

    for line in lines:
        key = line.strip().lower()
        if key.startswith("m="):
            close_section()
            in_session = False
            in_media = key.startswith(("m=audio", "m=video"))
            has_direction = not in_media
        elif key in _DIRECTIONS:
            if in_session:
                session_direction = key
                line = _RECEIVE_ONLY.get(key, line)
            elif in_media:
                has_direction = True
                line = _RECEIVE_ONLY.get(key, line)
        out.append(line)
    close_section()
    return "\r\n".join(out)
