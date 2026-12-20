resource "aws_vpc" "main" {
  cidr_block           = "10.20.0.0/16"
  enable_dns_support   = true
  enable_dns_hostnames = true
  tags                 = { Name = "smr-vpc" }
}

resource "aws_internet_gateway" "igw" {
  vpc_id = aws_vpc.main.id
  tags   = { Name = "smr-igw" }
}

# Hai mạng con công khai (ALB + ECS) và hai mạng con riêng (RDS) ở hai vùng sẵn sàng khác nhau.
resource "aws_subnet" "public" {
  count                   = 2
  vpc_id                  = aws_vpc.main.id
  cidr_block              = "10.20.${count.index + 1}.0/24"
  availability_zone       = local.azs[count.index]
  map_public_ip_on_launch = true
  tags                    = { Name = "smr-public-${count.index + 1}" }
}

resource "aws_subnet" "data" {
  count             = 2
  vpc_id            = aws_vpc.main.id
  cidr_block        = "10.20.${count.index + 11}.0/24"
  availability_zone = local.azs[count.index]
  tags              = { Name = "smr-data-${count.index + 1}" }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.igw.id
  }
  tags = { Name = "smr-public-rt" }
}

resource "aws_route_table_association" "public" {
  count          = 2
  subnet_id      = aws_subnet.public[count.index].id
  route_table_id = aws_route_table.public.id
}

# Mạng con dữ liệu chỉ có đường nội bộ, không ra và không nhận từ Internet.
resource "aws_route_table" "data" {
  vpc_id = aws_vpc.main.id
  tags   = { Name = "smr-data-rt" }
}

resource "aws_route_table_association" "data" {
  count          = 2
  subnet_id      = aws_subnet.data[count.index].id
  route_table_id = aws_route_table.data.id
}

# Đường nội bộ tới S3, miễn phí.
resource "aws_vpc_endpoint" "s3" {
  vpc_id          = aws_vpc.main.id
  service_name    = "com.amazonaws.${var.region}.s3"
  route_table_ids = [aws_route_table.public.id]
  tags            = { Name = "smr-s3" }
}

# ------------------------------------------------ nhóm bảo mật: mỗi tầng chỉ nhận từ tầng ngay trước nó
resource "aws_security_group" "web" {
  name        = "smr-web-sg"
  description = "Tang web: nhan dien de tang ung dung cho vao"
  vpc_id      = aws_vpc.main.id
  # Luật nhận cổng 80 từ Load Balancer do ECS Express Mode tự gắn bằng nhóm bảo mật riêng của nó.
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
  tags = { Name = "smr-web-sg" }
}

resource "aws_security_group" "app" {
  name        = "smr-app-sg"
  description = "Tang ung dung: chi nhan tu tang web"
  vpc_id      = aws_vpc.main.id
  ingress {
    from_port       = 5000
    to_port         = 5000
    protocol        = "tcp"
    security_groups = [aws_security_group.web.id]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
  tags = { Name = "smr-app-sg" }
}

resource "aws_security_group" "db" {
  name        = "smr-db-sg"
  description = "Tang du lieu: chi nhan MySQL tu tang ung dung"
  vpc_id      = aws_vpc.main.id
  ingress {
    from_port       = 3306
    to_port         = 3306
    protocol        = "tcp"
    security_groups = [aws_security_group.app.id]
  }
  tags = { Name = "smr-db-sg" }
}
