# db/init — bản dump MySQL

Đặt file dump `.sql` của cơ sở dữ liệu `smr_db` vào đây (ví dụ `smr_db.sql`). Khi chạy
`docker compose up` lần đầu (volume DB còn trống), MySQL tự nạp mọi file `.sql` / `.sql.gz` trong thư mục
này theo thứ tự tên. Đã có dữ liệu thì bỏ qua — muốn nạp lại: `docker compose down -v` rồi `up`.

Tạo dump từ máy đang có dữ liệu (Windows, MySQL 8.0):

```powershell
& "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqldump.exe" -u root -p smr_db `
  --single-transaction --routines --triggers --default-character-set=utf8mb4 `
  --result-file="db\init\smr_db.sql"
```

- Dump **một** database theo tên (`smr_db`), không dùng `--databases` / `--all-databases` — để file không
  có lệnh `USE`, nạp được vào DB có tên bất kỳ.
- Dùng `--result-file`, **không** dùng `>` trong PowerShell (sẽ lưu UTF-16, MySQL nạp lỗi).
- Dump chứa dữ liệu cá nhân (họ tên, email) — chỉ đưa lên repo **riêng tư**.
