"""Chuyển luồng camera phòng họp ra trình duyệt.

Trình duyệt không mở được RTSP, và camera chỉ nằm trong mạng LAN của phòng — nên BE đứng giữa:
một tiến trình ffmpeg đọc luồng PHỤ (độ phân giải thấp) của camera qua RTSP, cắt ra từng ảnh JPEG,
rồi chia cho mọi người đang xem qua HTTP `multipart/x-mixed-replace` (MJPEG — thẻ <img> hiểu luôn).

Nguyên tắc với camera thật của trung tâm:
  - CHỈ ĐỌC: chỉ kéo luồng, không gọi lệnh cấu hình/xoay/khởi động lại nào.
  - Một camera ⇒ MỘT kết nối, dù bao nhiêu người xem; chỉ mở khi có người xem và tự đóng sau
    IDLE_SECONDS không còn ai.
  - Tài khoản/mật khẩu camera chỉ nằm trong .env của BE (CAMERA_CREDENTIALS), không bao giờ đi ra
    web; `Room.camera_url` lưu địa chỉ KHÔNG kèm mật khẩu.
"""

import logging
import threading
import time
import urllib.parse

from eventlet import patcher

from config import Config

log = logging.getLogger(__name__)

FPS = 12
WIDTH, HEIGHT = 854, 480  # luồng phụ Dahua là 704×480 bị bóp ngang — kéo lại đúng tỉ lệ 16:9
IDLE_SECONDS = 15
# Camera Dahua tự CHẶN IP nào mở/đóng kết nối dồn dập (chống tấn công) — gặp thật 20/10/2026: thử
# nhiều lần rồi camera ngừng nhận kết nối từ laptop. Nên: lần mở kết nối sau cách lần trước tối thiểu
# MIN_GAP_SECONDS; hỏng (không ra hình) thì KHÔNG tự thử lại, nghỉ hẳn COOLDOWN_SECONDS.
MIN_GAP_SECONDS = 20
COOLDOWN_SECONDS = 120
FIRST_FRAME_TIMEOUT = 8
SOI, EOI = b"\xff\xd8", b"\xff\xd9"


def _orig(name):
    """Module GỐC của thư viện chuẩn (trước khi eventlet vá) — xem CameraRelay._run."""
    return patcher.original(name)


def _credentials():
    """CAMERA_CREDENTIALS="host=tài_khoản:mật_khẩu,host2=..." → {host: (user, password)}."""
    out = {}
    for item in (Config.CAMERA_CREDENTIALS or "").split(","):
        if "=" not in item:
            continue
        host, cred = item.strip().split("=", 1)
        user, _, password = cred.partition(":")
        out[host.strip()] = (user, password)
    return out


def allowed_camera_hosts():
    """Host camera được phép gắn vào phòng: có tài khoản trong CAMERA_CREDENTIALS hoặc khai ở CAMERA_ALLOWED_HOSTS."""
    return set(_credentials()) | set(Config.CAMERA_ALLOWED_HOSTS)


def with_credentials(url):
    """Gắn tài khoản lấy từ .env vào URL camera (chỉ dùng nội bộ, không trả ra ngoài)."""
    parts = urllib.parse.urlsplit(url)
    cred = _credentials().get(parts.hostname or "")
    if not cred or parts.username:
        return url
    user, password = (urllib.parse.quote(x, safe="") for x in cred)
    netloc = f"{user}:{password}@{parts.hostname}" + (f":{parts.port}" if parts.port else "")
    return urllib.parse.urlunsplit(parts._replace(netloc=netloc))


class CameraRelay:
    """Một camera = một relay = một tiến trình ffmpeg, sống khi còn người xem."""

    def __init__(self, url):
        self.url = url
        self.frame = None
        self.frame_no = 0
        self.viewers = 0
        self.last_used = 0.0
        self.error = None
        self._proc = None
        self._running = False
        self._lock = threading.Lock()
        self._last_connect = 0.0
        self._next_allowed = 0.0

    # ------------------------------------------------------------------ vòng đời
    # Đọc ống ffmpeg trên một LUỒNG HỆ ĐIỀU HÀNH THẬT (module gốc, không qua eventlet): trên Windows
    # eventlet không đọc ống kiểu không chặn được — read() chờ đủ 64KB mới trả về, 5 giây ra 1 khung.
    # Luồng thật chỉ ghi `self.frame`; phía phục vụ người xem vẫn là green thread của eventlet.
    def _ensure_running(self):
        with self._lock:
            self.last_used = time.time()
            if self._running:
                return
            if time.time() < self._next_allowed:
                self.error = "Camera tạm không kết nối được, thử lại sau ít phút."
                return
            self._running = True
        _orig("threading").Thread(target=self._run, name="camera-relay", daemon=True).start()

    def _idle(self):
        return self.viewers <= 0 and time.time() - self.last_used > IDLE_SECONDS

    def _run(self):
        """Một phiên đọc camera: mở MỘT kết nối, đọc tới khi hết người xem hoặc camera ngắt.
        Ngắt giữa chừng sau khi đã ra hình thì nối lại đúng một lần; còn lại là dừng + nghỉ."""
        os_ = _orig("os")
        subprocess = _orig("subprocess")
        sleep = _orig("time").sleep
        reconnects_left = 1
        try:
            while not self._idle():
                gap = self._last_connect + MIN_GAP_SECONDS - time.time()
                if gap > 0:
                    sleep(gap)
                self._last_connect = time.time()
                log.info("camera-relay: mở kết nối RTSP tới %s", self.url.split("@")[-1].split("/")[2] if "//" in self.url else self.url)
                cmd = [
                    "ffmpeg", "-loglevel", "error", "-rtsp_transport", "tcp", "-timeout", "8000000",
                    "-i", with_credentials(self.url),
                    "-an", "-vf", f"fps={FPS},scale={WIDTH}:{HEIGHT}", "-q:v", "7", "-f", "mjpeg", "pipe:1",
                ]
                try:
                    self._proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
                except FileNotFoundError:
                    self.error = "Máy chủ chưa cài ffmpeg."
                    return
                fd = self._proc.stdout.fileno()
                buf = b""
                got_any = False
                while not self._idle():
                    chunk = os_.read(fd, 65536)  # trả về ngay khi có dữ liệu, không chờ đủ
                    if not chunk:
                        break
                    buf += chunk
                    while True:
                        start = buf.find(SOI)
                        end = buf.find(EOI, start + 2) if start >= 0 else -1
                        if start < 0 or end < 0:
                            break
                        self.frame = buf[start : end + 2]
                        self.frame_no += 1
                        got_any = True
                        self.error = None
                        buf = buf[end + 2 :]
                    if len(buf) > 4_000_000:  # rác/không thấy ảnh — bỏ để khỏi phình bộ nhớ
                        buf = b""
                self._stop_proc()
                if self._idle():
                    break
                if not got_any or reconnects_left <= 0:
                    # Không ra hình (camera chặn/mất mạng/sai tài khoản): KHÔNG thử lại dồn dập.
                    self.error = "Không đọc được hình từ camera."
                    self._next_allowed = time.time() + COOLDOWN_SECONDS
                    log.warning("camera-relay: không đọc được camera, nghỉ %ss", COOLDOWN_SECONDS)
                    break
                reconnects_left -= 1
        finally:
            self._stop_proc()
            self.frame = None  # hình cũ không dùng lại cho lần mở sau
            with self._lock:
                self._running = False

    def _stop_proc(self):
        proc, self._proc = self._proc, None
        if proc and proc.poll() is None:
            try:
                proc.terminate()
                proc.wait(timeout=3)
            except Exception:
                pass

    # ------------------------------------------------------------------ dùng
    def snapshot(self):
        """Ảnh mới nhất; chưa có thì bật luồng và chờ ảnh đầu tiên một chút."""
        import eventlet

        self._ensure_running()
        deadline = time.time() + FIRST_FRAME_TIMEOUT
        while self.frame is None and time.time() < deadline:
            eventlet.sleep(0.1)
        return self.frame

    def stream(self):
        """Generator MJPEG cho Response — mỗi ảnh mới gửi một lần."""
        import eventlet

        self.viewers += 1
        self._ensure_running()
        last = -1
        started = time.time()
        try:
            while True:
                self.last_used = time.time()
                # Camera không lên hình (đang nghỉ sau lỗi) → đóng luồng để trang biết mà báo, thay vì
                # để ô hình đen mãi.
                if not self._running and self.frame is None and time.time() - started > 1:
                    return
                if self.frame_no != last and self.frame is not None:
                    last = self.frame_no
                    frame = self.frame
                    yield (
                        b"--frame\r\nContent-Type: image/jpeg\r\nContent-Length: "
                        + str(len(frame)).encode()
                        + b"\r\n\r\n"
                        + frame
                        + b"\r\n"
                    )
                eventlet.sleep(1 / (FPS * 2))
        finally:
            self.viewers -= 1
            self.last_used = time.time()


_relays = {}


def get_relay(url):
    relay = _relays.get(url)
    if relay is None:
        relay = _relays[url] = CameraRelay(url)
    return relay
