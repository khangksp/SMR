# Sử dụng Python base image
FROM python:3.9-slim

# Cài đặt tzdata để thiết lập múi giờ
RUN apt-get update && apt-get install -y tzdata

# Thiết lập múi giờ cho container
RUN ln -sf /usr/share/zoneinfo/Asia/Ho_Chi_Minh /etc/localtime && \
    dpkg-reconfigure -f noninteractive tzdata

# Thiết lập thư mục làm việc bên trong container
WORKDIR /app

# Sao chép file requirements.txt vào container
COPY requirements.txt .

# Cài đặt các thư viện cần thiết
RUN pip install --no-cache-dir -r requirements.txt

# Sao chép toàn bộ mã nguồn vào container
COPY . .

# Đổi PORT nếu service dùng cổng khác
EXPOSE 8041

# Lệnh chạy ứng dụng
CMD ["python", "run.py"]
