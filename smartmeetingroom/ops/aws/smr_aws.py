"""Quản lý bản chạy trên AWS (vùng Sydney): một máy EC2 + CSDL RDS + kho tệp S3.
Cần: aws CLI, terraform, ssh, hồ sơ khoá AWS tên "smr" (aws configure --profile smr).

    python smr_aws.py khoi-tao     tạo kho trạng thái, khoá ssh, chuẩn bị terraform (chạy một lần trên mỗi máy)
    python smr_aws.py trien-khai   tạo / cập nhật hạ tầng, đưa mã nguồn hiện tại lên máy chủ rồi chạy
    python smr_aws.py trang-thai   địa chỉ web, lệnh ssh, máy nào đang chạy, tín dụng còn lại
    python smr_aws.py tat          tạm dừng máy chủ + CSDL cho đỡ tốn (dữ liệu, địa chỉ web giữ nguyên)
    python smr_aws.py bat          chạy lại
    python smr_aws.py xoa          XOÁ TOÀN BỘ, kể cả dữ liệu trong RDS và S3
"""

import json
import os
import pathlib
import subprocess
import sys
import time
import urllib.request
import zipfile

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[1]
REGION = "ap-southeast-2"
CHUA_CO = "chua-co"
KHOA_SSH = "~/.ssh/smr_ec2"  # để ssh tự mở dấu ~: tên tài khoản Windows có dấu nháy thì đường dẫn đầy đủ làm ssh của Git hiểu sai
SSH_KEY = pathlib.Path(KHOA_SSH).expanduser()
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


def ssh(ip, lenh, check=True):
    """Chạy một lệnh trên máy chủ, in thẳng ra màn hình. Trả về True nếu chạy được."""
    r = subprocess.run(["ssh", "-i", KHOA_SSH, "-o", "StrictHostKeyChecking=accept-new", "-o", "ConnectTimeout=10",
                        "-o", "ServerAliveInterval=30", f"ubuntu@{ip}", lenh])
    if r.returncode and check:
        raise SystemExit(f"Lệnh trên máy chủ hỏng (mã {r.returncode}): {lenh}")
    return r.returncode == 0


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
    if not SSH_KEY.exists():
        SSH_KEY.parent.mkdir(exist_ok=True)
        subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "smr", "-f", str(SSH_KEY)], check=True)
    set_var("ssh_public_key", SSH_KEY.with_suffix(".pub").read_text().strip())


def tep_env(out):
    """Hai tệp cấu hình của máy chủ. Khoá bí mật lấy từ SSM, mã Google và máy chủ TURN lấy từ .env của máy đang chạy lệnh."""
    bi_mat = {p["Name"].split("/")[-1]: p["Value"] for p in aws(
        "ssm", "get-parameters", "--with-decryption", "--names", "/smr/SECRET_KEY", "/smr/JWT_SECRET_KEY", "/smr/DB_PASSWORD")["Parameters"]}
    web = ["https://" + t for t in out["may_chu"]["ten_mien"]]
    may_nay = dotenv(ROOT / ".env")
    compose = {
        "COMPOSE_FILE": "docker-compose.yml:docker-compose.aws.yml",
        "TEN_MIEN": ", ".join(out["may_chu"]["ten_mien"]),
        "WEB_BASE_URL": web[0],
        "DB_HOST": out["db_host"],
        "DB_NAME": "smr_db",
        "DB_PASSWORD": bi_mat["DB_PASSWORD"],
        "VITE_GOOGLE_CLIENT_ID": out["google_client_id"],
        "VITE_ICE_SERVERS": may_nay.get("VITE_ICE_SERVERS", ""),
    }
    be = {
        "SECRET_KEY": bi_mat["SECRET_KEY"],
        "JWT_SECRET_KEY": bi_mat["JWT_SECRET_KEY"],
        "GOOGLE_CLIENT_ID": out["google_client_id"],
        "ROOM_ADMIN_EMAILS": out["room_admin_emails"],
        "SECURITY_ALERT_EMAILS": out["room_admin_emails"],  # thư báo khi tự chặn IP, thao tác nhạy cảm
        "CORS_ORIGINS": ",".join(web),
        "S3_BUCKET": out["kho_tep"],
        "S3_REGION": REGION,
        # Mã cuộc họp gửi sang phần AI Meeting, khác bản chạy trên máy để hai bên không lẫn biên bản.
        "AI_MEETING_ID_PREFIX": "SMR-AWS-",
        # Thông báo đẩy và camera ISRC để TẮT; chỉ khai khi người phụ trách đồng ý.
    }
    be |= {k: v for k, v in dotenv(ROOT / "SMR_BE/.env").items() if k.startswith("MAIL_") and k != "MAIL_OUTBOX_DIR"}
    return {ten: "".join(f"{k}='{v}'\n" for k, v in d.items()) for ten, d in ((".env", compose), ("SMR_BE/.env", be))}


def dong_goi(dich, out):
    # Chỉ lấy tệp git đang theo dõi + tệp mới chưa bị .gitignore → .env, secrets/, uploads/ của máy này không bao giờ lọt vào.
    files = subprocess.run(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "SMR_BE", "SMR_FE", "gateway", "ops",
                            "docker-compose.yml", "docker-compose.aws.yml"], cwd=ROOT, capture_output=True, encoding="utf-8", check=True).stdout.split("\0")
    with zipfile.ZipFile(dich, "w", zipfile.ZIP_DEFLATED) as z:
        for f in filter(None, files):
            if (ROOT / f).is_file():
                z.write(ROOT / f, f)
        for ten, noi_dung in tep_env(out).items():
            z.writestr(ten, noi_dung)  # tạo bằng writestr thì giải nén ra chỉ chủ máy đọc được (600)


def trien_khai():
    tf("apply", "-input=false", "-auto-approve")
    out = outputs()
    ip = out["may_chu"]["ip"]
    bat_db()
    bat_may(out)
    print("Đợi máy chủ sẵn sàng…", flush=True)
    ssh(ip, "cloud-init status --wait >/dev/null; docker compose version")
    goi = HERE / "ma-nguon.zip"
    try:
        dong_goi(goi, out)
        print(f"Đưa mã nguồn lên ({goi.stat().st_size / 1e6:.1f} MB)…", flush=True)
        # đứng ở HERE rồi đưa tên tệp: có scp hiểu "D:\\..." là máy tên D
        subprocess.run(["scp", "-q", "-i", KHOA_SSH, goi.name, f"ubuntu@{ip}:"], cwd=HERE, check=True)
    finally:
        goi.unlink(missing_ok=True)
    print("Đóng gói và chạy (lần đầu khoảng 10 phút)…", flush=True)
    ssh(ip, "unzip -qo ma-nguon.zip -d smr && rm ma-nguon.zip && cd smr && docker compose build -q"
            " && docker compose up -d --remove-orphans && docker compose restart gateway"  # nginx nhớ IP của container cũ, không chạy lại là 502
            " && docker image prune -f >/dev/null")
    cho_web(out)


def cho_web(out):
    web = "https://" + out["may_chu"]["ten_mien"][0]
    for _ in range(60):
        try:
            with urllib.request.urlopen(web + "/api/v1/health", timeout=10) as r:
                if r.status == 200:
                    return print("Đã chạy:", web)
        except OSError:
            pass
        time.sleep(5)
    raise SystemExit("Quá 5 phút web chưa trả lời. Vào máy xem: " + lenh_ssh(out) + " rồi gõ: cd smr && docker compose logs")


def lenh_ssh(out):
    return f"ssh -i {KHOA_SSH} ubuntu@{out['may_chu']['ip']}"


def bat_may(out):
    aws("ec2", "start-instances", "--instance-ids", out["may_chu"]["id"])  # đang chạy sẵn thì AWS bỏ qua
    for _ in range(60):
        if ssh(out["may_chu"]["ip"], "true", check=False):
            return
        time.sleep(5)
    raise SystemExit("Quá 5 phút chưa ssh vào máy chủ được.")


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
    aws("ec2", "stop-instances", "--instance-ids", outputs()["may_chu"]["id"])
    if db_status() == "available":
        aws("rds", "stop-db-instance", "--db-instance-identifier", "smr-db")
    print("Đã tạm dừng. Lưu ý: AWS tự bật lại RDS sau 7 ngày.")


def bat():
    if db_status() == CHUA_CO:
        raise SystemExit("Trên AWS chưa có gì. Chạy khoi-tao rồi trien-khai trước (xem README.md).")
    out = outputs()
    bat_db()
    bat_may(out)  # Docker tự chạy lại các dịch vụ khi máy bật
    cho_web(out)


def trang_thai():
    out = outputs()
    print("Web :", " hoặc ".join("https://" + t for t in out["may_chu"]["ten_mien"]))
    print("Vào :", lenh_ssh(out), "(mã nguồn ở thư mục smr)")
    may = aws("ec2", "describe-instances", "--instance-ids", out["may_chu"]["id"])["Reservations"][0]["Instances"][0]
    print("EC2 :", may["State"]["Name"], may["InstanceType"])
    print("RDS :", db_status())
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
    tf("destroy", "-input=false", "-auto-approve", "-var=google_client_id=", "-var=room_admin_emails=", "-var=ssh_public_key=")
    print(f"Đã xoá. Còn kho trạng thái {bucket()}, xoá tay trên trang AWS nếu không dùng nữa.")


CMDS = {"khoi-tao": khoi_tao, "trien-khai": trien_khai, "trang-thai": trang_thai, "tat": tat, "bat": bat, "xoa": xoa}
if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] not in CMDS:
        raise SystemExit(__doc__)
    sys.stdout.reconfigure(encoding="utf-8")
    CMDS[sys.argv[1]]()
