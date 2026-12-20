# Máy EC2 tạm để đóng gói ảnh (smr_aws.py dong-goi): tự bật, build, đẩy lên ECR rồi tự xoá.
# Ở đây chỉ giữ sẵn vai trò và nhóm bảo mật, không tốn phí.
resource "aws_iam_role" "builder" {
  name = "smr-builder"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{
    Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "ec2.amazonaws.com" }
  }] })
}

resource "aws_iam_role_policy" "builder" {
  name = "dong-goi"
  role = aws_iam_role.builder.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = "ecr:GetAuthorizationToken", Resource = "*" },
    {
      Effect = "Allow"
      Action = ["ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:CompleteLayerUpload",
      "ecr:GetDownloadUrlForLayer", "ecr:InitiateLayerUpload", "ecr:PutImage", "ecr:UploadLayerPart"]
      Resource = [for r in aws_ecr_repository.repo : r.arn]
    },
    {
      Effect   = "Allow"
      Action   = ["s3:GetObject", "s3:PutObject"]
      Resource = "arn:aws:s3:::smr-terraform-${data.aws_caller_identity.me.account_id}/dong-goi/*"
    },
  ] })
}

resource "aws_iam_instance_profile" "builder" {
  name = "smr-builder"
  role = aws_iam_role.builder.name
}

resource "aws_security_group" "builder" {
  name        = "smr-builder-sg"
  description = "May dong goi tam: chi di ra, khong nhan ket noi vao"
  vpc_id      = aws_vpc.main.id
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
  tags = { Name = "smr-builder-sg" }
}

output "builder_subnet" { value = aws_subnet.public[0].id }
output "builder_sg" { value = aws_security_group.builder.id }
