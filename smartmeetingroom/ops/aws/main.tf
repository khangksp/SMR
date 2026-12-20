# Hạ tầng AWS của Phòng họp thông minh — vùng Sydney (ap-southeast-2), kiến trúc ba tầng.
#
#   Người dùng → Application Load Balancer (HTTPS, tên miền do ECS Express Mode cấp)
#     Tầng web       : ECS Fargate, nginx (trang web + cổng bảo vệ), cổng 80
#     Tầng ứng dụng  : ECS Fargate, Flask + Socket.IO (kèm Redis), cổng 5000
#     Tầng dữ liệu   : Amazon RDS for MySQL (mạng con riêng), Amazon S3 (tệp tải lên)
#
# Cách dùng: xem README.md
terraform {
  required_version = ">= 1.10"
  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 6.0" }
    random = { source = "hashicorp/random", version = "~> 3.6" }
  }
  # Trạng thái để trên S3 (kho riêng tư, có lưu phiên bản) nên mất máy vẫn quản lý và xoá được hạ tầng.
  # Tên kho truyền lúc init: -backend-config="bucket=smr-terraform-<mã tài khoản>"
  backend "s3" {
    key          = "smr/terraform.tfstate"
    region       = "ap-southeast-2"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Project = "smr", ManagedBy = "terraform" }
  }
}

data "aws_caller_identity" "me" {}
data "aws_availability_zones" "az" {
  state = "available"
  filter {
    name   = "opt-in-status"
    values = ["opt-in-not-required"]
  }
}

locals {
  azs = slice(data.aws_availability_zones.az.names, 0, 2)
  # Lần chạy đầu chưa có ảnh trên ECR thì chỉ dựng mạng, CSDL, kho tệp; có ảnh rồi mới bật hai dịch vụ.
  co_anh = var.image_tag != "chua-co"
  url    = local.co_anh ? "https://${trimprefix(aws_ecs_express_gateway_service.web[0].ingress_paths[0].endpoint, "https://")}" : ""
}

variable "region" { default = "ap-southeast-2" }
variable "image_tag" {
  description = "Nhãn ảnh trên ECR (smr_aws.py tự điền)"
  default     = "chua-co"
}
# Hai biến dưới không có mặc định: thiếu thì Terraform dừng lại, chứ không âm thầm chạy bản không ai đăng nhập được.
variable "google_client_id" {
  description = "Mã đăng nhập Google. Chạy smr_aws.py khoi-tao trên máy có SMR_BE/.env để tự điền"
}
variable "room_admin_emails" {
  description = "Email quản lý phòng họp, cách nhau dấu phẩy. Chạy smr_aws.py khoi-tao trên máy có SMR_BE/.env để tự điền"
}
variable "chay" {
  description = "false = tạm dừng hai dịch vụ ECS để tiết kiệm tín dụng"
  type        = bool
  default     = true
}

output "dia_chi_web" { value = local.url }
output "rds" { value = aws_db_instance.db.identifier }
output "kho_tep" { value = aws_s3_bucket.files.bucket }
output "vpc" { value = aws_vpc.main.id }
