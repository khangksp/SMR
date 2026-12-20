# ---------------------------------------------------------------- khoá bí mật (SSM Parameter Store, mã hoá)
resource "random_password" "s" {
  for_each = toset(["SECRET_KEY", "JWT_SECRET_KEY", "DB_PASSWORD"])
  length   = each.key == "DB_PASSWORD" ? 32 : 64
  special  = false
}

resource "aws_ssm_parameter" "s" {
  for_each = toset(["SECRET_KEY", "JWT_SECRET_KEY", "DB_PASSWORD"])
  name     = "/smr/${each.key}"
  type     = "SecureString"
  value    = random_password.s[each.key].result
}

# ---------------------------------------------------------------- Amazon RDS for MySQL
resource "aws_db_subnet_group" "db" {
  name       = "smr-db"
  subnet_ids = aws_subnet.data[*].id
}

resource "aws_db_parameter_group" "db" {
  name   = "smr-mysql84"
  family = "mysql8.4"
  parameter {
    name  = "character_set_server"
    value = "utf8mb4"
  }
  parameter {
    name  = "collation_server"
    value = "utf8mb4_unicode_ci"
  }
}

resource "aws_db_instance" "db" {
  identifier     = "smr-db"
  engine         = "mysql"
  engine_version = "8.4"
  # MySQL 8.0 đã hết hỗ trợ thường, chạy tiếp sẽ bị tính phí hỗ trợ kéo dài → dùng 8.4 và tắt hẳn khoản này.
  engine_lifecycle_support = "open-source-rds-extended-support-disabled"
  instance_class           = "db.t4g.micro"
  allocated_storage        = 20
  storage_type             = "gp3"
  storage_encrypted        = true
  db_name                  = "smr_db"
  username                 = "smr"
  password                 = random_password.s["DB_PASSWORD"].result
  parameter_group_name     = aws_db_parameter_group.db.name
  db_subnet_group_name     = aws_db_subnet_group.db.name
  vpc_security_group_ids   = [aws_security_group.db.id]
  publicly_accessible      = false
  multi_az                 = false
  backup_retention_period  = 1             # gói miễn phí chỉ cho giữ 1 ngày
  backup_window            = "18:30-19:00" # 1 giờ 30 sáng giờ Việt Nam
  copy_tags_to_snapshot    = true
  skip_final_snapshot      = true
  deletion_protection      = true # sửa nhầm db_name, username… thì AWS từ chối, không xoá CSDL để tạo lại; lệnh xoa tự gỡ khoá
  apply_immediately        = true
}

# ---------------------------------------------------------------- Amazon S3: tài liệu, ghi âm, biên bản
resource "aws_s3_bucket" "files" {
  bucket = "smr-tep-${data.aws_caller_identity.me.account_id}"
}

resource "aws_s3_bucket_public_access_block" "files" {
  bucket                  = aws_s3_bucket.files.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "files" {
  bucket = aws_s3_bucket.files.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}

# Xoá nhầm thì còn lấy lại được trong 14 ngày.
resource "aws_s3_bucket_versioning" "files" {
  bucket = aws_s3_bucket.files.id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_lifecycle_configuration" "files" {
  bucket = aws_s3_bucket.files.id
  rule {
    id     = "don-ban-cu"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration { noncurrent_days = 14 }
    abort_incomplete_multipart_upload { days_after_initiation = 2 }
  }
  depends_on = [aws_s3_bucket_versioning.files]
}
