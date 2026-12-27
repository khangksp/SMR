# Hạ tầng AWS của Phòng họp thông minh — vùng Sydney (ap-southeast-2), kiến trúc ba tầng.
#
#   Người dùng → máy chủ EC2, vào được bằng ssh, chạy Docker Compose
#     Tầng web       : Caddy (https) → nginx (trang web + cổng bảo vệ)
#     Tầng ứng dụng  : Flask + Socket.IO, kèm Redis
#   Tầng dữ liệu     : Amazon RDS for MySQL (mạng con riêng), Amazon S3 (tệp tải lên)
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
}

variable "region" { default = "ap-southeast-2" }
# Hai biến dưới không có mặc định: thiếu thì Terraform dừng lại, chứ không âm thầm chạy bản không ai đăng nhập được.
variable "google_client_id" {
  description = "Mã đăng nhập Google. Chạy smr_aws.py khoi-tao trên máy có SMR_BE/.env để tự điền"
}
variable "room_admin_emails" {
  description = "Email quản lý phòng họp, cách nhau dấu phẩy. Chạy smr_aws.py khoi-tao trên máy có SMR_BE/.env để tự điền"
}
variable "ten_mien_rieng" {
  description = "Tên miền tự đăng ký đã trỏ về IP máy chủ, không bắt buộc. Khai trong ten_mien_rieng.auto.tfvars"
  type        = list(string)
  default     = []
}
variable "ssh_public_key" {
  description = "Khoá công khai để ssh vào máy EC2. Lệnh khoi-tao tự tạo cặp khoá ~/.ssh/smr_ec2 và điền vào đây"
}

output "kho_tep" { value = aws_s3_bucket.files.bucket }
