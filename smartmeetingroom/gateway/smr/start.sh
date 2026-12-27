#!/bin/sh
# Khởi động gateway (docker-compose.yml: command của dịch vụ gateway).
#
# Giới hạn tần suất + IP miễn giới hạn do quản trị viên chọn trên trang (Quản trị → Bảo mật → Cài đặt). BE ghi các
# tệp .conf vào /etc/nginx/smr-dynamic (volume dùng chung), cuối cùng ghi .version. Script này:
#   1. lần đầu (volume trống) chép mặc định từ /etc/nginx/smr/dynamic-defaults;
#   2. kiểm tra cấu hình (nginx -t) — tệp động hỏng thì tạm dùng mặc định để gateway vẫn lên được;
#   3. mỗi 5 giây xem tệp động có đổi không → nginx -t → nạp lại (nginx -s reload). Cấu hình mới lỗi thì nginx giữ
#      nguyên cấu hình cũ đang chạy;
#   4. ghi kết quả ra /etc/nginx/smr-dynamic/.status cho trang quản trị đọc.
set -u

DYN=/etc/nginx/smr-dynamic
DEF=/etc/nginx/smr/dynamic-defaults
STATUS="$DYN/.status"

mkdir -p "$DYN"
for f in "$DEF"/*.conf; do
    name=$(basename "$f")
    [ -f "$DYN/$name" ] || cp "$f" "$DYN/$name"
done

version() { cat "$DYN/.version" 2>/dev/null || echo "default"; }
fingerprint() { cat "$DYN"/*.conf "$DYN/.version" 2>/dev/null | md5sum; }

write_status() {  # write_status <ok|error> <thông báo>
    {
        echo "state=$1"
        echo "version=$(version)"
        echo "at=$(date -u +%s)"
        echo "message=$2"
    } > "$STATUS.tmp" && mv "$STATUS.tmp" "$STATUS"
}

errors_of() {  # rút gọn lỗi nginx -t thành một dòng
    echo "$1" | grep -E "^nginx: \[(emerg|alert|crit)\]" | sed 's/^nginx: //' | head -n 2 | tr '\n' ' '
}

if out=$(nginx -t 2>&1); then
    write_status ok ""
else
    echo "[gateway] cấu hình động lỗi, thử lại với mặc định: $out" >&2
    saved=$(mktemp -d)
    cp "$DYN"/*.conf "$saved"/ 2>/dev/null
    cp "$DEF"/*.conf "$DYN"/
    if nginx -t >/dev/null 2>&1; then
        write_status error "Cài đặt đã lưu không nạp được, gateway đang chạy theo mặc định: $(errors_of "$out")"
    else
        # mặc định cũng lỗi → lỗi nằm ở chỗ khác (vd chưa tìm thấy container api) — trả lại tệp cũ, để nginx tự báo
        cp "$saved"/*.conf "$DYN"/ 2>/dev/null
        write_status error "$(errors_of "$out")"
    fi
    rm -rf "$saved"
fi

watch_dynamic() {
    last=$(fingerprint)
    while sleep 5; do
        cur=$(fingerprint)
        [ "$cur" = "$last" ] && continue
        last="$cur"
        if out=$(nginx -t 2>&1); then
            if nginx -s reload 2>/dev/null; then
                echo "[gateway] đã nạp cài đặt mới ($(version))"
                write_status ok ""
            else
                write_status error "nginx không nạp lại được"
            fi
        else
            echo "[gateway] cài đặt mới lỗi, giữ cấu hình cũ: $out" >&2
            write_status error "Cài đặt mới không hợp lệ, gateway giữ cấu hình cũ: $(errors_of "$out")"
        fi
    done
}

# Nhật ký theo tháng do tiến trình nginx tự tạo; trên Linux thư mục gắn vào thuộc root nên phải trao quyền.
chown nginx /var/log/nginx/smr 2>/dev/null || true
watch_dynamic &
exec nginx -g 'daemon off;'
