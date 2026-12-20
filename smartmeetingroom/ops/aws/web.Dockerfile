# Ảnh tầng web trên AWS = trang web đã đóng gói (SMR_FE/Dockerfile → smr-fe) + cổng bảo vệ nginx (gateway/smr).
# Build từ thư mục gốc dự án, xem smr_aws.py dong-goi.
FROM smr-fe
RUN sed 's/listen 80;/listen 127.0.0.1:8081;\n    access_log off;/' /etc/nginx/conf.d/default.conf > /etc/nginx/conf.d/web.conf
COPY gateway/smr /etc/nginx/smr
COPY ops/aws/nginx.conf /etc/nginx/conf.d/default.conf
# Yêu cầu kiểm tra sức khoẻ của Load Balancer đi từ trong VPC thì không tính vào giới hạn tần suất.
RUN sed -i 's/\r$//' /etc/nginx/smr/*.conf /etc/nginx/smr/start.sh /etc/nginx/smr/dynamic-defaults/*.conf \
    && echo '10.20.0.0/16 1;' >> /etc/nginx/smr/whitelist.conf \
    && mkdir -p /var/log/nginx/smr && ln -sf /dev/stdout /var/log/nginx/smr/trap.log
# Cấu hình sai thì hỏng ngay lúc đóng gói chứ không đợi tới lúc chạy.
RUN mkdir -p /etc/nginx/smr-dynamic && cp /etc/nginx/smr/dynamic-defaults/*.conf /etc/nginx/smr-dynamic/ && nginx -t && rm -rf /etc/nginx/smr-dynamic
ENTRYPOINT []
CMD ["/bin/sh", "/etc/nginx/smr/start.sh"]
