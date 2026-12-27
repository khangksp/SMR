# Chạy Smart Meeting Room trên AWS

Vùng Sydney (`ap-southeast-2`). Một máy chủ EC2 vào được bằng ssh, cơ sở dữ liệu và kho tệp dùng dịch vụ riêng của AWS.

```
Người dùng ─https─► EC2 (Docker Compose): Caddy ─► nginx ─► Flask + Redis ─► RDS MySQL 8.4
                                                                    └──────► S3 (tài liệu, ghi âm, biên bản)
```

| Tệp | Nội dung |
| --- | --- |
| `network.tf` | VPC, mạng con công khai và riêng, nhóm bảo mật |
| `data.tf` | RDS, kho S3, mật khẩu và khoá (SSM Parameter Store) |
| `may_chu.tf` | máy EC2, địa chỉ IP cố định, khoá ssh, quyền đọc ghi kho S3 |
| `Caddyfile`, `../../docker-compose.aws.yml` | phần chỉ dùng trên máy chủ: https và nối sang RDS |
| `smr_aws.py` | các lệnh hằng ngày |

## Dựng lần đầu

Cần AWS CLI, Terraform, Python 3.10+, ssh, rồi khai khoá truy cập:

```
aws configure --profile smr
python smr_aws.py khoi-tao      # tạo khoá ssh, lấy mã đăng nhập Google và email quản lý từ SMR_BE/.env của máy này
python smr_aws.py trien-khai    # dựng hạ tầng, đưa mã nguồn lên, chạy, in địa chỉ web (khoảng 15 phút)
```

Sau đó vào Google Cloud Console → Credentials → OAuth client đang dùng, thêm hai địa chỉ web (`…sslip.io` và `…nip.io`)
vào **Authorized JavaScript origins**. Có tên miền riêng (ví dụ DuckDNS) thì trỏ về IP máy chủ, ghi
`ten_mien_rieng = ["ten.duckdns.org"]` vào `ten_mien_rieng.auto.tfvars`, chạy lại `trien-khai` và thêm cả tên đó. Chưa thêm thì trang vẫn mở được nhưng không đăng nhập được.

## Vào máy chủ

`python smr_aws.py trang-thai` in sẵn lệnh ssh. Mã nguồn nằm ở thư mục `smr`:

```
ssh -i ~/.ssh/smr_ec2 ubuntu@<ip>
cd smr
docker compose ps                # các phần đang chạy
docker compose logs -f api       # nhật ký máy chủ ứng dụng
docker compose restart api       # chạy lại riêng máy chủ ứng dụng
```

Khoá nằm ở `~/.ssh/smr_ec2` trên máy đã chạy `khoi-tao`. Giữ kỹ tệp này: ai có nó là vào được máy chủ.

## Đưa bản mới lên

`python smr_aws.py trien-khai`: lấy mã nguồn đang có trên máy này (không cần commit), đóng gói ngay trên máy chủ rồi chạy.
`.env`, `secrets/`, `uploads/` của máy này không được đưa lên.

Đừng cập nhật lúc đang có cuộc họp: bản cũ tắt trước, mọi người bị ngắt khoảng nửa phút.

## Chi phí

Chạy liên tục khoảng 1,6 USD mỗi ngày. Không dùng thì `python smr_aws.py tat`, cần lại thì `bat`; dữ liệu và địa chỉ web
giữ nguyên. Lúc tạm dừng còn mất khoảng 0,3 USD mỗi ngày cho địa chỉ IP và ổ đĩa.
AWS tự bật lại RDS sau 7 ngày, muốn nghỉ lâu hơn thì `tat` lại. `trang-thai` cho biết máy nào đang chạy và tín dụng còn lại.

## Đang tắt trên bản này

Gửi email, thông báo Firebase và camera phòng ISRC. Muốn bật thì thêm biến tương ứng vào hàm `tep_env` của `smr_aws.py`
(tên biến xem `SMR_BE/.env.example`); mật khẩu và khoá phải đặt qua SSM, không ghi thẳng vào mã nguồn.
