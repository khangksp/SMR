# Chạy Smart Meeting Room trên AWS

Vùng Sydney (`ap-southeast-2`), kiến trúc ba tầng, toàn bộ dựng bằng Terraform.

```
Người dùng ─https─► Application Load Balancer ─► smr-web (nginx) ─► smr-api (Flask + Redis) ─► RDS MySQL 8.4
                                                                          └──────────────────► S3 (tài liệu, ghi âm, biên bản)
```

| Tệp | Nội dung |
| --- | --- |
| `network.tf` | VPC, mạng con công khai và riêng, nhóm bảo mật |
| `data.tf` | RDS, kho S3, mật khẩu và khoá (SSM Parameter Store) |
| `app.tf` | ECR, cụm ECS, dịch vụ ứng dụng `smr-api` |
| `web.tf` | dịch vụ web `smr-web` và địa chỉ https (ECS Express Mode tự dựng Load Balancer + chứng chỉ) |
| `builder.tf` | quyền cho máy EC2 tạm dùng để đóng gói |
| `smr_aws.py` | các lệnh hằng ngày |

## Dựng lần đầu

Cần AWS CLI, Terraform, Python 3.10+, rồi khai khoá truy cập:

```
aws configure --profile smr
python smr_aws.py khoi-tao      # lấy mã đăng nhập Google và email quản lý từ SMR_BE/.env của máy này
python smr_aws.py trien-khai    # mạng, RDS, S3 (khoảng 10 phút)
python smr_aws.py dong-goi      # đóng gói mã nguồn, đẩy lên ECR (khoảng 5 phút)
python smr_aws.py bat           # chạy hai dịch vụ, in địa chỉ web (khoảng 5 phút)
```

Sau đó vào Google Cloud Console → Credentials → OAuth client đang dùng, thêm địa chỉ web vào
**Authorized JavaScript origins**. Chưa thêm thì trang vẫn mở được nhưng không đăng nhập được.

## Đưa bản mới lên

`python smr_aws.py dong-goi` rồi `python smr_aws.py trien-khai` (tự lấy bản đóng gói mới nhất trên ECR).

Đừng cập nhật lúc đang có cuộc họp: máy chủ ứng dụng chỉ chạy một bản nên bản cũ tắt trước, mọi người bị ngắt cho tới khi
bản mới chạy xong. Bản mới không chạy nổi thì ECS tự quay về bản cũ.

## Chi phí

Chạy liên tục khoảng 3 USD mỗi ngày. Không dùng thì `python smr_aws.py tat`, cần lại thì `bat`; dữ liệu và địa chỉ web
giữ nguyên. Lúc tạm dừng còn mất khoảng 1 USD mỗi ngày cho Load Balancer, địa chỉ IP và ổ đĩa của RDS.
AWS tự bật lại RDS sau 7 ngày, muốn nghỉ lâu hơn thì `tat` lại. `trang-thai` cho biết dịch vụ nào đang chạy và tín dụng còn lại.

## Đang tắt trên bản này

Gửi email, thông báo Firebase và camera phòng ISRC. Muốn bật thì thêm biến tương ứng vào `app.tf`
(tên biến xem `SMR_BE/.env.example`); mật khẩu và khoá phải đặt qua SSM, không ghi thẳng vào tệp `.tf`.
