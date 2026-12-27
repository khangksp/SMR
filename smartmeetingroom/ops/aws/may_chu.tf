# Một máy EC2 chạy tầng web và tầng ứng dụng bằng Docker Compose (docker-compose.yml + docker-compose.aws.yml).
# Vào máy: ssh -i ~/.ssh/smr_ec2 ubuntu@<ip>  (python smr_aws.py trang-thai in sẵn lệnh)
data "aws_ssm_parameter" "ubuntu" {
  name = "/aws/service/canonical/ubuntu/server/24.04/stable/current/amd64/hvm/ebs-gp3/ami-id"
}

resource "aws_key_pair" "ssh" {
  key_name   = "smr"
  public_key = var.ssh_public_key
}

resource "aws_security_group" "may_chu" {
  name        = "smr-may-chu-sg"
  description = "May chu SMR: web tu Internet, ssh chi vao duoc bang khoa"
  vpc_id      = aws_vpc.main.id
  dynamic "ingress" {
    for_each = [22, 80, 443]
    content {
      from_port   = ingress.value
      to_port     = ingress.value
      protocol    = "tcp"
      cidr_blocks = ["0.0.0.0/0"]
    }
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
  tags = { Name = "smr-may-chu-sg" }
}

# Quyền của máy chủ: chỉ đọc, ghi, xoá tệp trong kho S3 của mình, không cần để khoá AWS trên máy.
resource "aws_iam_role" "may_chu" {
  name = "smr-may-chu"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{
    Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "ec2.amazonaws.com" }
  }] })
}

resource "aws_iam_role_policy" "may_chu" {
  name = "kho-tep"
  role = aws_iam_role.may_chu.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], Resource = "${aws_s3_bucket.files.arn}/*" },
    { Effect = "Allow", Action = "s3:ListBucket", Resource = aws_s3_bucket.files.arn },
  ] })
}

resource "aws_iam_instance_profile" "may_chu" {
  name = "smr-may-chu"
  role = aws_iam_role.may_chu.name
}

resource "aws_instance" "may_chu" {
  ami                    = data.aws_ssm_parameter.ubuntu.insecure_value
  instance_type          = "t3.small"
  subnet_id              = aws_subnet.public[0].id
  vpc_security_group_ids = [aws_security_group.may_chu.id]
  key_name               = aws_key_pair.ssh.key_name
  iam_instance_profile   = aws_iam_instance_profile.may_chu.name
  # 4 GB bộ nhớ ảo vì máy chỉ có 2 GB, đóng gói trang web cần nhiều hơn. Nhật ký container kiểu "local" tự xoay vòng.
  user_data = <<-E
    #!/bin/bash
    set -e
    fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
    echo '/swapfile none swap sw 0 0' >> /etc/fstab
    mkdir -p /etc/docker && echo '{"log-driver": "local"}' > /etc/docker/daemon.json
    apt-get update
    DEBIAN_FRONTEND=noninteractive apt-get install -y docker.io docker-compose-v2 docker-buildx unzip
    usermod -aG docker ubuntu
  E
  metadata_options {
    http_tokens                 = "required"
    http_put_response_hop_limit = 2 # container lấy quyền S3 qua thêm một chặng mạng
  }
  root_block_device {
    volume_size = 30
    volume_type = "gp3"
    encrypted   = true
  }
  tags = { Name = "smr-may-chu" }
  lifecycle { ignore_changes = [ami, user_data] } # có bản Ubuntu mới thì không tự dựng lại máy đang chạy
}

# IP cố định: tắt rồi bật lại máy thì địa chỉ web không đổi.
resource "aws_eip" "may_chu" {
  instance = aws_instance.may_chu.id
  domain   = "vpc"
  tags     = { Name = "smr-may-chu" }
}

output "may_chu" {
  value = {
    id = aws_instance.may_chu.id
    ip = aws_eip.may_chu.public_ip
    # Tên miền miễn phí trỏ sẵn về IP nằm trong tên. Chạy cả hai: một dịch vụ hỏng thì còn dịch vụ kia.
    # Tên đầu tiên là địa chỉ chính (đường dẫn trong thư mời, mã QR).
    ten_mien = concat(var.ten_mien_rieng, [for d in ["sslip.io", "nip.io"] : "${replace(aws_eip.may_chu.public_ip, ".", "-")}.${d}"])
  }
}
output "db_host" { value = aws_db_instance.db.address }
output "google_client_id" { value = var.google_client_id }
output "room_admin_emails" { value = var.room_admin_emails }
