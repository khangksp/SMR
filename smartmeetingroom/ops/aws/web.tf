# Tầng web + địa chỉ https cho người dùng: ECS Express Mode.
# ECS tự dựng Application Load Balancer, cấp tên miền https://….on.aws kèm chứng chỉ (micro, chia sẻ màn hình và đăng
# nhập Google chỉ chạy trên https) rồi chuyển yêu cầu vào container nginx. Socket.IO (WebSocket) đi qua cùng địa chỉ.
resource "aws_iam_role" "infra" {
  name = "smr-ecs-infra"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{
    Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "ecs.amazonaws.com" }
  }] })
}

resource "aws_iam_role_policy_attachment" "infra" {
  role       = aws_iam_role.infra.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSInfrastructureRoleforExpressGatewayServices"
}

resource "aws_ecs_express_gateway_service" "web" {
  count                   = local.co_anh ? 1 : 0
  cluster                 = aws_ecs_cluster.main.name
  service_name            = "smr-web"
  cpu                     = "256"
  memory                  = "512"
  health_check_path       = "/favicon.svg"
  execution_role_arn      = aws_iam_role.exec.arn
  infrastructure_role_arn = aws_iam_role.infra.arn

  primary_container {
    image          = "${aws_ecr_repository.repo["web"].repository_url}:${var.image_tag}"
    container_port = 80
    aws_logs_configuration = [{
      log_group         = aws_cloudwatch_log_group.logs["web"].name
      log_stream_prefix = "web"
    }]
    environment {
      name  = "TZ"
      value = "Asia/Ho_Chi_Minh"
    }
  }

  network_configuration = [{
    subnets         = aws_subnet.public[*].id
    security_groups = [aws_security_group.web.id]
  }]

  scaling_target = [{
    min_task_count            = var.chay ? 1 : 0 # tạm dừng thì về 0, địa chỉ web vẫn giữ nguyên
    max_task_count            = 1
    auto_scaling_metric       = "AVERAGE_CPU"
    auto_scaling_target_value = 70
  }]

  depends_on = [aws_iam_role_policy_attachment.infra, aws_iam_role_policy_attachment.exec]
}
