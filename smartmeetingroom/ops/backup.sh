#!/bin/sh
# Sao lưu CSDL (dịch vụ "backup" trong docker-compose.yml). Quản lý trên trang: Quản trị → Sao lưu.
#
#   - Cài đặt (bật/tắt, giờ sao lưu, số ngày giữ) do BE ghi ra /backups/.smr-backup.conf theo trang quản trị; chưa
#     có tệp đó thì theo biến môi trường BACKUP_HOUR / BACKUP_KEEP_DAYS / LOG_KEEP_DAYS.
#   - Mỗi ngày đúng giờ đã chọn (giờ Việt Nam): mysqldump → /backups/smr_db_YYYYMMDD_HHMMSS.sql.gz. Giữ số ngày đã
#     chọn, cũ hơn tự xoá. Nhật ký nginx (logs/gateway) quá số ngày giữ nhật ký cũng tự xoá.
#   - Trang quản trị bấm "Sao lưu ngay" → BE tạo /backups/.run-now; bấm "Khôi phục" → /backups/.restore-request
#     (dòng đầu là tên bản sao lưu). Script xem mỗi 10 giây, làm xong ghi kết quả ra /backups/.status.
#   - Khôi phục: LUÔN sao lưu dữ liệu hiện tại trước (…_truoc-khoi-phuc.sql.gz), được rồi mới nạp bản đã chọn.
#   - /backups nên là ổ khác / ổ mạng (đặt BACKUP_DIR trong .env), không nằm chung ổ với CSDL.
#
# Chạy tay một lần:  docker compose run --rm backup --once
set -u

DIR=/backups
CONF="$DIR/.smr-backup.conf"
STATUS="$DIR/.status"
RUN_NOW="$DIR/.run-now"
RESTORE="$DIR/.restore-request"
LAST_DAILY="$DIR/.last-daily"

num() {  # num <khoá> <mặc định> — đọc một số nguyên từ tệp cài đặt
    v=""
    [ -f "$CONF" ] && v=$(sed -n "s/^$1=\([0-9][0-9]*\)[[:space:]]*\$/\1/p" "$CONF" | head -n 1)
    echo "${v:-$2}"
}

load_settings() {
    ENABLED=$(num BACKUP_ENABLED 1)
    HOUR=$(num BACKUP_HOUR "${BACKUP_HOUR:-2}")
    KEEP=$(num BACKUP_KEEP_DAYS "${BACKUP_KEEP_DAYS:-14}")
    LOG_KEEP=$(num LOG_KEEP_DAYS "${LOG_KEEP_DAYS:-400}")
}

STATE=idle; ACTION=""; DETAIL=""
LAST_OK_AT=""; LAST_OK_FILE=""; LAST_ERR_AT=""; LAST_ERR=""
[ -f "$STATUS" ] && {
    LAST_OK_AT=$(sed -n 's/^last_ok_at=//p' "$STATUS" | head -n 1)
    LAST_OK_FILE=$(sed -n 's/^last_ok_file=//p' "$STATUS" | head -n 1)
    LAST_ERR_AT=$(sed -n 's/^last_error_at=//p' "$STATUS" | head -n 1)
    LAST_ERR=$(sed -n 's/^last_error=//p' "$STATUS" | head -n 1)
}

write_status() {  # trang quản trị đọc tệp này (services/opsFiles.py)
    {
        echo "state=$STATE"
        echo "action=$ACTION"
        echo "detail=$DETAIL"
        echo "at=$(date +%s)"
        echo "last_ok_at=$LAST_OK_AT"
        echo "last_ok_file=$LAST_OK_FILE"
        echo "last_error_at=$LAST_ERR_AT"
        echo "last_error=$LAST_ERR"
    } > "$STATUS.tmp" && mv "$STATUS.tmp" "$STATUS"
}

ok() {  # ok <thông báo>
    STATE=idle; ACTION=""; DETAIL="$1"
    LAST_OK_AT=$(date +%s)
    echo "[backup] $(date '+%F %T') $1"
    write_status
}

fail() {  # fail <thông báo>
    STATE=idle; ACTION=""; DETAIL=""
    LAST_ERR_AT=$(date +%s); LAST_ERR="$1"
    echo "[backup] $(date '+%F %T') LỖI: $1" >&2
    write_status
}

dump() {  # dump [hậu tố tên tệp] — đặt DUMPED=<đường dẫn> nếu thành công
    DUMPED=""
    out="$DIR/smr_db_$(date +%Y%m%d_%H%M%S)${1:-}.sql.gz"
    tmp="$out.part"
    rc_file="$tmp.rc"
    echo "[backup] $(date '+%F %T') sao lưu ${DB_NAME} → $(basename "$out")"
    # MYSQL_PWD lấy từ môi trường — mật khẩu không hiện trong danh sách tiến trình. Mã lỗi của mysqldump ghi ra
    # tệp riêng: sh không có pipefail, nhìn mã lỗi của gzip thì không biết mysqldump hỏng giữa chừng.
    ( mysqldump -h db -u root --single-transaction --quick --routines --events --triggers \
        --default-character-set=utf8mb4 "${DB_NAME}"; echo $? > "$rc_file" ) | gzip -6 > "$tmp"
    gz=$?
    rc=$(cat "$rc_file" 2>/dev/null || echo 1)
    rm -f "$rc_file"
    if [ "$rc" = "0" ] && [ "$gz" = "0" ] && [ -s "$tmp" ]; then
        mv "$tmp" "$out"
        DUMPED="$out"
        LAST_OK_FILE=$(basename "$out")
        return 0
    fi
    rm -f "$tmp"
    return 1
}

cleanup() {
    find "$DIR" -maxdepth 1 -name 'smr_db_*.sql.gz' -mtime "+${KEEP}" -print -delete || true
    find "$DIR" -maxdepth 1 -name 'smr_db_*.part' -mmin +240 -delete 2>/dev/null || true
    if [ -d /gateway-logs ]; then
        find /gateway-logs -maxdepth 1 -name '*.log' -mtime "+${LOG_KEEP}" -print -delete || true
    fi
}

run_backup() {  # run_backup <lý do>
    STATE=running; ACTION=backup; DETAIL="$1"; write_status
    if dump; then
        cleanup
        ok "Đã sao lưu: $(basename "$DUMPED")"
        return 0
    fi
    fail "Sao lưu thất bại ($1) — xem nhật ký: docker compose logs backup"
    return 1
}

restore() {  # restore <tên bản sao lưu>
    name="$1"
    case "$name" in
        smr_db_*.sql.gz) ;;
        *) fail "Tên bản sao lưu không hợp lệ: $name"; return 1 ;;
    esac
    if [ "$(basename "$name")" != "$name" ]; then
        fail "Tên bản sao lưu không hợp lệ: $name"; return 1
    fi
    src="$DIR/$name"
    if [ ! -f "$src" ]; then
        fail "Không thấy bản sao lưu $name"; return 1
    fi
    STATE=running; ACTION=restore; DETAIL="Kiểm tra tệp $name"; write_status
    if ! gzip -t "$src" 2>/dev/null; then
        fail "Tệp $name bị hỏng, không khôi phục"; return 1
    fi
    DETAIL="Sao lưu dữ liệu hiện tại trước khi khôi phục"; write_status
    if ! dump "_truoc-khoi-phuc"; then
        fail "Không sao lưu được dữ liệu hiện tại nên CHƯA khôi phục (dữ liệu vẫn nguyên)"; return 1
    fi
    safety=$(basename "$DUMPED")
    DETAIL="Đang nạp $name (bản an toàn: $safety)"; write_status
    rc_file="$DIR/.restore.rc"
    ( gzip -dc "$src"; echo $? > "$rc_file" ) | mysql -h db -u root --default-character-set=utf8mb4 "${DB_NAME}"
    my=$?
    rc=$(cat "$rc_file" 2>/dev/null || echo 1)
    rm -f "$rc_file"
    if [ "$rc" = "0" ] && [ "$my" = "0" ]; then
        ok "Đã khôi phục từ $name. Dữ liệu trước khi khôi phục lưu ở $safety"
        return 0
    fi
    fail "Khôi phục từ $name thất bại giữa chừng — nạp lại bản an toàn $safety để về như trước"
    return 1
}

load_settings

if [ "${1:-}" = "--once" ]; then
    run_backup "Chạy tay (--once)"
    exit $?
fi

echo "[backup] sẵn sàng — tự sao lưu: $([ "$ENABLED" = "1" ] && echo "lúc ${HOUR}h, giữ ${KEEP} ngày" || echo "TẮT")"
write_status
tick=0
while true; do
    load_settings
    if [ -f "$RESTORE" ]; then
        name=$(head -n 1 "$RESTORE" | tr -d '\r\n\t ')
        rm -f "$RESTORE"
        restore "$name" || true
    elif [ -f "$RUN_NOW" ]; then
        rm -f "$RUN_NOW"
        run_backup "Theo yêu cầu trên trang quản trị" || true
    fi
    today=$(date +%F)
    if [ "$ENABLED" = "1" ] && [ "$(date +%-H)" = "$HOUR" ] && [ "$(cat "$LAST_DAILY" 2>/dev/null)" != "$today" ]; then
        echo "$today" > "$LAST_DAILY"
        run_backup "Sao lưu hằng ngày" || true
    fi
    tick=$((tick + 1))
    if [ $((tick % 6)) -eq 0 ]; then  # báo "còn sống" mỗi phút
        write_status
    fi
    sleep 10
done
