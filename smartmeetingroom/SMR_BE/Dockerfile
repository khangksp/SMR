# syntax=docker/dockerfile:1
FROM python:3.11-slim

# ffmpeg: services/cameraRelay.py kéo luồng RTSP của camera phòng họp. Layer này nằm trên cùng và
# không phụ thuộc mã nguồn nên chỉ cài đúng một lần.
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt/lists,sharing=locked \
    rm -f /etc/apt/apt.conf.d/docker-clean \
    && apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg curl

# LibreOffice (không giao diện): chuyển biên bản Word sang PDF (services/minutesExport.py).
# fonts-liberation có Liberation Serif/Sans đo chữ y hệt Times New Roman/Arial, fonts-crosextra-carlito
# y hệt Calibri, nên PDF xuống dòng giống bản Word.
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked     --mount=type=cache,target=/var/lib/apt/lists,sharing=locked     apt-get update     && apt-get install -y --no-install-recommends libreoffice-writer-nogui fonts-liberation fonts-crosextra-carlito

WORKDIR /app

# Chỉ copy requirements trước: sửa code Python không làm mất cache bước cài thư viện.
# Sửa requirements.txt thì pip vẫn lấy lại từ cache mount thay vì tải lại.
COPY requirements.txt .
RUN --mount=type=cache,target=/root/.cache/pip \
    pip install -r requirements.txt

COPY . .
RUN sed -i 's/\r$//' docker-entrypoint.sh && chmod +x docker-entrypoint.sh

EXPOSE 5000

ENTRYPOINT ["./docker-entrypoint.sh"]
# Socket.IO cần worker eventlet và CHỈ 1 worker/process (nhiều process phải đi qua Redis message queue).
CMD ["gunicorn", "-k", "eventlet", "-w", "1", "-b", "0.0.0.0:5000", "--timeout", "120", "run:app"]
