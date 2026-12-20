# ---------------------------------------------------------------- kho ảnh + nhật ký
resource "aws_ecr_repository" "repo" {
  for_each             = toset(["web", "api"])
  name                 = "smr-${each.key}"
  image_tag_mutability = "IMMUTABLE"
  force_delete         = true
}

resource "aws_ecr_lifecycle_policy" "repo" {
  for_each   = aws_ecr_repository.repo
  repository = each.value.name
  policy = jsonencode({ rules = [{
    rulePriority = 1
    selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 3 }
    action       = { type = "expire" }
  }] })
}

resource "aws_cloudwatch_log_group" "logs" {
  for_each          = toset(["web", "api"])
  name              = "/smr/${each.key}"
  retention_in_days = 14
}

# ---------------------------------------------------------------- quyền (IAM)
data "aws_iam_policy_document" "ecs" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

# Vai trò lúc khởi động: kéo ảnh từ ECR, ghi nhật ký, đọc khoá bí mật.
resource "aws_iam_role" "exec" {
  name               = "smr-ecs-exec"
  assume_role_policy = data.aws_iam_policy_document.ecs.json
}

resource "aws_iam_role_policy_attachment" "exec" {
  role       = aws_iam_role.exec.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_role_policy" "exec_ssm" {
  name = "doc-khoa-bi-mat"
  role = aws_iam_role.exec.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{
    Effect   = "Allow"
    Action   = "ssm:GetParameters"
    Resource = [for p in aws_ssm_parameter.s : p.arn]
  }] })
}

# Vai trò của máy chủ ứng dụng: chỉ đọc, ghi, xoá tệp trong kho của mình.
resource "aws_iam_role" "app" {
  name               = "smr-app"
  assume_role_policy = data.aws_iam_policy_document.ecs.json
}

resource "aws_iam_role_policy" "app" {
  name = "kho-tep"
  role = aws_iam_role.app.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], Resource = "${aws_s3_bucket.files.arn}/*" },
    { Effect = "Allow", Action = "s3:ListBucket", Resource = aws_s3_bucket.files.arn },
  ] })
}

# ---------------------------------------------------------------- ECS Fargate
resource "aws_ecs_cluster" "main" {
  name = "smr"
}

# Tên nội bộ api.smr.local để tầng web tìm ra tầng ứng dụng, kể cả khi máy chủ được thay bản mới.
resource "aws_service_discovery_private_dns_namespace" "ns" {
  name = "smr.local"
  vpc  = aws_vpc.main.id
}

resource "aws_service_discovery_service" "api" {
  name = "api"
  dns_config {
    namespace_id = aws_service_discovery_private_dns_namespace.ns.id
    dns_records {
      ttl  = 5
      type = "A"
    }
  }
  health_check_custom_config {}
  lifecycle { ignore_changes = [health_check_custom_config] } # AWS không trả lại khối này, nếu không bỏ qua thì lần nào cũng đòi tạo lại
}

locals {
  log = { for k in ["api"] : k => {
    logDriver = "awslogs"
    options = {
      awslogs-group         = aws_cloudwatch_log_group.logs[k].name
      awslogs-region        = var.region
      awslogs-stream-prefix = k
    }
  } }
}

resource "aws_ecs_task_definition" "api" {
  count                    = local.co_anh ? 1 : 0
  family                   = "smr-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 2048
  execution_role_arn       = aws_iam_role.exec.arn
  task_role_arn            = aws_iam_role.app.arn
  container_definitions = jsonencode([
    {
      name             = "redis"
      image            = "public.ecr.aws/docker/library/redis:7-alpine"
      essential        = true
      command          = ["redis-server", "--save", "", "--appendonly", "no", "--bind", "127.0.0.1"]
      logConfiguration = local.log["api"]
    },
    {
      name         = "api"
      image        = "${aws_ecr_repository.repo["api"].repository_url}:${var.image_tag}"
      essential    = true
      portMappings = [{ containerPort = 5000 }]
      dependsOn    = [{ containerName = "redis", condition = "START" }]
      environment = [for k, v in {
        ENVIRONMENT            = "production"
        WEB_BASE_URL           = local.url
        CORS_ORIGINS           = local.url
        DB_HOST                = aws_db_instance.db.address
        DB_PORT                = "3306"
        DB_USER                = aws_db_instance.db.username
        DB_NAME                = aws_db_instance.db.db_name
        REDIS_HOST             = "127.0.0.1"
        SOCKETIO_MESSAGE_QUEUE = "redis://127.0.0.1:6379/0"
        UPLOAD_DIR             = "/data/uploads"
        S3_BUCKET              = aws_s3_bucket.files.bucket
        S3_REGION              = var.region
        GOOGLE_CLIENT_ID       = var.google_client_id
        ROOM_ADMIN_EMAILS      = var.room_admin_emails
        # Mã cuộc họp gửi sang phần AI Meeting — khác bản chạy trên máy để hai bên không lẫn biên bản.
        AI_MEETING_ID_PREFIX = "SMR-AWS-"
        # Gửi thư, thông báo đẩy và camera ISRC để TẮT; chỉ khai khi người phụ trách đồng ý.
        MAIL_USERNAME             = ""
        FIREBASE_CREDENTIALS_FILE = ""
        CAMERA_CREDENTIALS        = ""
      } : { name = k, value = v }]
      secrets = [for k, p in aws_ssm_parameter.s : { name = k, valueFrom = p.arn }]
      healthCheck = {
        command     = ["CMD-SHELL", "curl -fsS http://127.0.0.1:5000/api/v1/health || exit 1"]
        interval    = 15
        timeout     = 5
        retries     = 5
        startPeriod = 180
      }
      logConfiguration = local.log["api"]
    },
  ])
}

resource "aws_ecs_service" "api" {
  count           = local.co_anh ? 1 : 0
  name            = "smr-api"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.api[0].arn
  launch_type     = "FARGATE"
  desired_count   = var.chay ? 1 : 0
  # Luôn chỉ MỘT bản chạy: việc hẹn giờ (nhắc họp, tự kết thúc) và trạng thái phòng nằm trong một tiến trình.
  deployment_minimum_healthy_percent = 0
  deployment_maximum_percent         = 100
  deployment_circuit_breaker { # bản mới không chạy nổi thì tự quay về bản cũ
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets          = aws_subnet.public[*].id
    security_groups  = [aws_security_group.app.id]
    assign_public_ip = true # gọi Google và AI Meeting; nhóm bảo mật không cho ai ngoài tầng web gọi vào
  }
  service_registries {
    registry_arn = aws_service_discovery_service.api.arn
  }
}
