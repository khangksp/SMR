"""Quản lý bản chạy trên AWS (vùng Sydney). Cần: aws CLI, terraform, hồ sơ khoá AWS tên "smr" (aws configure --profile smr).

    python smr_aws.py khoi-tao     tạo kho trạng thái + chuẩn bị terraform (chạy một lần trên mỗi máy)
    python smr_aws.py dong-goi     đóng gói mã nguồn hiện tại thành ảnh, đẩy lên ECR (máy EC2 tạm, tự xoá khi xong)
    python smr_aws.py trien-khai   tạo / cập nhật hạ tầng và chạy ảnh mới nhất
    python smr_aws.py trang-thai   địa chỉ web, dịch vụ nào đang chạy, tín dụng còn lại
    python smr_aws.py tat          tạm dừng máy chủ + CSDL cho đỡ tốn (dữ liệu giữ nguyên)
    python smr_aws.py bat          chạy lại
    python smr_aws.py xoa          XOÁ TOÀN BỘ, kể cả dữ liệu trong RDS và S3
"""

import json
import os
import pathlib
import shlex
import subprocess
import sys
import time
import urllib.request
import zipfile

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[1]
REGION = "ap-southeast-2"
BUILD_TYPE = "m7i-flex.large"
CHUA_CO = "chua-co"  # trùng giá trị mặc định của image_tag trong main.tf
ENV = {**os.environ, "AWS_PROFILE": os.environ.get("AWS_PROFILE", "smr"), "AWS_REGION": REGION, "AWS_PAGER": ""}


def aws(*args, check=True, region=REGION):
    r = subprocess.run(["aws", *args, "--region", region, "--output", "json"], env=ENV, capture_output=True, encoding="utf-8")
    if r.returncode and check:
        raise SystemExit(r.stderr.strip())
    if r.returncode:
        return None
    return json.loads(r.stdout) if r.stdout.strip() else {}


def tf(*args, capture=False):
    r = subprocess.run(["terraform", *args], cwd=HERE, env=ENV, capture_output=capture, encoding="utf-8")
    if r.returncode:
        raise SystemExit(r.stderr if capture else r.returncode)
    return r.stdout


def outputs():
    return {k: v["value"] for k, v in json.loads(tf("output", "-json", capture=True)).items()}


def account():
    return aws("sts", "get-caller-identity")["Account"]


def bucket():
    return f"smr-terraform-{account()}"


def dotenv(path):
    out = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            k, sep, v = line.partition("=")
            if sep and not k.strip().startswith("#"):
                out[k.strip()] = v.strip().strip("'\"") if v.strip()[:1] in "'\"" else v.strip()
    return out


def set_var(name, value):
    (HERE / f"{name}.auto.tfvars").write_text(f"{name} = {json.dumps(value, ensure_ascii=False)}\n", encoding="utf-8")


def khoi_tao():
    b = bucket()
    if aws("s3api", "head-bucket", "--bucket", b, check=False) is None:
        aws("s3api", "create-bucket", "--bucket", b, "--create-bucket-configuration", f"LocationConstraint={REGION}")
        aws("s3api", "put-public-access-block", "--bucket", b, "--public-access-block-configuration",
            "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true")
        aws("s3api", "put-bucket-versioning", "--bucket", b, "--versioning-configuration", "Status=Enabled")
    tf("init", "-input=false", "-reconfigure", f"-backend-config=bucket={b}")
    be, root = dotenv(ROOT / "SMR_BE/.env"), dotenv(ROOT / ".env")
    if be:
        set_var("google_client_id", root.get("VITE_GOOGLE_CLIENT_ID") or be.get("GOOGLE_CLIENT_ID", ""))
        set_var("room_admin_emails", be.get("ROOM_ADMIN_EMAILS", ""))


USER_DATA = """#!/bin/bash
exec > /var/log/smr.log 2>&1
set -x
export HOME=/root
finish() {{ aws s3 cp /var/log/smr.log {s3}/log.txt; echo "$1" | aws s3 cp - {s3}/ket-qua.txt; shutdown -h now; }}
trap 'finish loi; exit 1' ERR
shutdown -h +60
dnf install -y -q docker unzip
systemctl start docker
docker buildx version || {{ mkdir -p /root/.docker/cli-plugins
  curl -fsSL https://github.com/docker/buildx/releases/download/v0.19.3/buildx-v0.19.3.linux-amd64 -o /root/.docker/cli-plugins/docker-buildx
  chmod +x /root/.docker/cli-plugins/docker-buildx; }}
mkdir /src && cd /src
aws s3 cp {s3}/src.zip . && unzip -q src.zip
set +x; . ./_build.env; set -x
export DOCKER_BUILDKIT=1
aws ecr get-login-password --region {region} | docker login -u AWS --password-stdin {ecr}
docker build -q -t {ecr}/smr-api:{tag} SMR_BE
set +x
docker build -q -t smr-fe --build-arg VITE_GOOGLE_CLIENT_ID="$VITE_GOOGLE_CLIENT_ID" --build-arg VITE_ICE_SERVERS="$VITE_ICE_SERVERS" SMR_FE
set -x
docker build -q -t {ecr}/smr-web:{tag} -f ops/aws/web.Dockerfile .
docker push -q {ecr}/smr-api:{tag}
docker push -q {ecr}/smr-web:{tag}
docker images
finish xong
"""


def dong_goi():
    acc, out = account(), outputs()
    tag = time.strftime("%Y%m%d-%H%M%S")
    s3 = f"s3://smr-terraform-{acc}/dong-goi/{tag}"
    # Chỉ lấy tệp git đang theo dõi + tệp mới chưa bị .gitignore → .env, secrets/, uploads/ không bao giờ lọt vào.
    files = subprocess.run(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "SMR_BE", "SMR_FE", "gateway", "ops/aws"],
                           cwd=ROOT, capture_output=True, encoding="utf-8", check=True).stdout.split("\0")
    src = HERE / "src.zip"
    root_env = dotenv(ROOT / ".env")
    with zipfile.ZipFile(src, "w", zipfile.ZIP_DEFLATED) as z:
        for f in filter(None, files):
            if (ROOT / f).is_file():
                z.write(ROOT / f, f)
        z.writestr("_build.env", "".join(f"{k}={shlex.quote(root_env.get(k, ''))}\n" for k in ("VITE_GOOGLE_CLIENT_ID", "VITE_ICE_SERVERS")))
    print(f"Gói mã nguồn {src.stat().st_size / 1e6:.1f} MB → đang tải lên…", flush=True)
    subprocess.run(["aws", "s3", "cp", str(src), f"{s3}/src.zip", "--only-show-errors", "--region", REGION], env=ENV, check=True)
    src.unlink()
    ami = aws("ssm", "get-parameter", "--name", "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64")["Parameter"]["Value"]
    ud = HERE / "user-data.zip"  # đuôi .zip để .gitignore bỏ qua; xoá ngay sau khi dùng
    ud.write_text(USER_DATA.format(s3=s3, region=REGION, ecr=f"{acc}.dkr.ecr.{REGION}.amazonaws.com", tag=tag), encoding="utf-8", newline="\n")
    try:
        inst = aws("ec2", "run-instances", "--image-id", ami, "--instance-type", BUILD_TYPE, "--subnet-id", out["builder_subnet"],
                   "--security-group-ids", out["builder_sg"], "--iam-instance-profile", "Name=smr-builder",
                   "--instance-initiated-shutdown-behavior", "terminate", "--user-data", f"file://{ud.as_posix()}",
                   "--metadata-options", "HttpTokens=required",
                   "--block-device-mappings", '[{"DeviceName":"/dev/xvda","Ebs":{"VolumeSize":30,"VolumeType":"gp3","DeleteOnTermination":true}}]',
                   "--tag-specifications", "ResourceType=instance,Tags=[{Key=Name,Value=smr-dong-goi},{Key=Project,Value=smr}]")["Instances"][0]["InstanceId"]
    finally:
        ud.unlink()
    print(f"Máy đóng gói {inst} đang chạy (khoảng 5–10 phút)…", flush=True)
    for _ in range(120):
        time.sleep(15)
        r = subprocess.run(["aws", "s3", "cp", f"{s3}/ket-qua.txt", "-", "--region", REGION], env=ENV, capture_output=True, encoding="utf-8")
        if r.returncode == 0:
            break
    else:
        raise SystemExit("Quá 30 phút chưa xong, xem máy " + inst)
    log = subprocess.run(["aws", "s3", "cp", f"{s3}/log.txt", "-", "--region", REGION], env=ENV, capture_output=True, encoding="utf-8").stdout
    subprocess.run(["aws", "s3", "rm", f"{s3}/src.zip", "--only-show-errors", "--region", REGION], env=ENV)
    if r.stdout.strip() != "xong":
        raise SystemExit("Đóng gói lỗi:\n" + log[-4000:])
    print("Xong, nhãn ảnh", tag)


def ban_moi_nhat():
    """Nhãn ảnh mới nhất trên ECR, hỏi thẳng AWS nên máy nào chạy cũng như nhau. smr-web được đẩy sau cùng, có nó là đủ cả hai."""
    if not any(r["repositoryName"] == "smr-web" for r in aws("ecr", "describe-repositories")["repositories"]):
        return CHUA_CO
    ids = aws("ecr", "list-images", "--repository-name", "smr-web", "--filter", "tagStatus=TAGGED")["imageIds"]
    return max((i["imageTag"] for i in ids), default=CHUA_CO)  # nhãn là ngày giờ đóng gói nên lớn nhất = mới nhất


def trien_khai(chay=None):
    if chay is None:  # đang tạm dừng thì vẫn để tạm dừng
        chay = db_status() not in ("stopping", "stopped")
    tag = ban_moi_nhat()
    tf("apply", "-input=false", "-auto-approve", f"-var=image_tag={tag}", f"-var=chay={json.dumps(chay)}")
    if tag != CHUA_CO:
        cho_lau(outputs()["vpc"])


def cho_lau(vpc):
    """Load Balancer mặc định cắt kết nối sau 60 giây không có dữ liệu, mà AI soạn biên bản mất 1–2 phút → cho chờ bằng nginx."""
    for _ in range(30):
        lbs = [b for b in aws("elbv2", "describe-load-balancers")["LoadBalancers"] if b["VpcId"] == vpc and b["State"]["Code"] == "active"]
        if lbs:
            break
        time.sleep(10)
    else:
        raise SystemExit("Đã triển khai nhưng 5 phút chưa thấy Load Balancer. Chạy lại trien-khai để đặt thời gian chờ 300 giây.")
    for b in lbs:
        aws("elbv2", "modify-load-balancer-attributes", "--load-balancer-arn", b["LoadBalancerArn"],
            "--attributes", "Key=idle_timeout.timeout_seconds,Value=300")


def db_status():
    dbs = aws("rds", "describe-db-instances")["DBInstances"]
    return next((d["DBInstanceStatus"] for d in dbs if d["DBInstanceIdentifier"] == "smr-db"), CHUA_CO)


def cho_db(can):
    for _ in range(90):
        tt = db_status()
        if tt == can:
            return
        time.sleep(20)
    raise SystemExit(f"Đợi 30 phút mà CSDL vẫn ở trạng thái {tt}, xem trang RDS trên AWS.")


def bat_db():
    if db_status() == "stopping":
        print("CSDL đang dừng dở, đợi…", flush=True)
        cho_db("stopped")
    if db_status() == "stopped":
        aws("rds", "start-db-instance", "--db-instance-identifier", "smr-db")
        print("Đang bật CSDL (vài phút)…", flush=True)
    cho_db("available")


def tat():
    trien_khai(False)
    aws("ecs", "update-service", "--cluster", "smr", "--service", "smr-web", "--desired-count", "0")
    if db_status() == "available":
        aws("rds", "stop-db-instance", "--db-instance-identifier", "smr-db")
    print("Đã tạm dừng. Lưu ý: AWS tự bật lại RDS sau 7 ngày.")


def bat():
    if CHUA_CO in (db_status(), ban_moi_nhat()):
        raise SystemExit("Trên AWS chưa có CSDL hoặc chưa có bản đóng gói. Chạy khoi-tao, trien-khai, dong-goi trước (xem README.md).")
    bat_db()
    trien_khai(True)
    aws("ecs", "update-service", "--cluster", "smr", "--service", "smr-web", "--desired-count", "1")
    web = outputs()["dia_chi_web"]
    print("Đang chờ web lên (2–5 phút)…", flush=True)
    for _ in range(60):
        try:
            with urllib.request.urlopen(web + "/api/v1/health", timeout=10) as r:
                if r.status == 200:
                    return print("Đã chạy:", web)
        except OSError:
            pass
        time.sleep(10)
    raise SystemExit("Quá 10 phút web chưa trả lời, xem nhật ký /smr/api và /smr/web trong CloudWatch Logs.")


def trang_thai():
    out = outputs()
    print("Web :", out["dia_chi_web"])
    print("RDS :", db_status())
    for s in aws("ecs", "describe-services", "--cluster", "smr", "--services", "smr-web", "smr-api")["services"]:
        print(f"{s['serviceName']:8}: chạy {s['runningCount']}/{s['desiredCount']}")
    plan = aws("freetier", "get-account-plan-state", region="us-east-1", check=False)
    if plan:
        print("Tín dụng còn:", plan.get("accountPlanRemainingCredits", {}).get("amount"), "USD, hạn", plan.get("accountPlanExpirationDate"))


def xoa():
    if input("Gõ XOA để xoá toàn bộ hạ tầng và dữ liệu trên AWS: ") != "XOA":
        raise SystemExit("Đã huỷ.")
    b = outputs()["kho_tep"]
    while True:  # kho có lưu phiên bản nên phải xoá từng phiên bản
        page = aws("s3api", "list-object-versions", "--bucket", b, "--max-items", "500")
        objs = [{"Key": o["Key"], "VersionId": o["VersionId"]} for o in page.get("Versions", []) + page.get("DeleteMarkers", [])]
        if not objs:
            break
        tmp = HERE / "xoa.zip"
        tmp.write_text(json.dumps({"Objects": objs, "Quiet": True}), encoding="utf-8")
        aws("s3api", "delete-objects", "--bucket", b, "--delete", f"file://{tmp.as_posix()}")
        tmp.unlink()
    if db_status() != CHUA_CO:  # CSDL có khoá chống xoá; đang tạm dừng thì phải bật lên mới gỡ khoá được
        bat_db()
        aws("rds", "modify-db-instance", "--db-instance-identifier", "smr-db", "--no-deletion-protection", "--apply-immediately")
    tf("destroy", "-input=false", "-auto-approve", "-var=google_client_id=", "-var=room_admin_emails=")
    print(f"Đã xoá. Còn kho trạng thái {bucket()}, xoá tay trên trang AWS nếu không dùng nữa.")


CMDS = {"khoi-tao": khoi_tao, "dong-goi": dong_goi, "trien-khai": trien_khai, "trang-thai": trang_thai, "tat": tat, "bat": bat, "xoa": xoa}
if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] not in CMDS:
        raise SystemExit(__doc__)
    sys.stdout.reconfigure(encoding="utf-8")
    CMDS[sys.argv[1]]()
