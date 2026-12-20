"""Kiểm smr_aws.py với AWS giả, không gọi ra mạng: python -m pytest ops/aws"""

import shutil
import subprocess

import pytest
import smr_aws as m


class FakeAWS:
    def __init__(self, db="available", tags=("20261217-082600", "20261217-090000", "20261216-235959")):
        self.db, self.tags, self.calls = db, tags, []

    def __call__(self, service, op, *args, **_kw):
        self.calls.append((op, *args))
        if op == "start-db-instance":
            self.db = "available"
        if op == "stop-db-instance":
            self.db = "stopped"
        return {
            "describe-db-instances": {"DBInstances": [{"DBInstanceIdentifier": "todo-db", "DBInstanceStatus": "available"}]
                                      + ([{"DBInstanceIdentifier": "smr-db", "DBInstanceStatus": self.db}] if self.db else [])},
            "describe-repositories": {"repositories": [{"repositoryName": "todo-be"}] + ([{"repositoryName": "smr-web"}] if self.tags is not None else [])},
            "list-images": {"imageIds": [{"imageTag": t} for t in self.tags or ()]},
            "describe-load-balancers": {"LoadBalancers": [
                {"VpcId": "vpc-smr", "LoadBalancerArn": "lb-smr", "State": {"Code": "active"}},
                {"VpcId": "vpc-khac", "LoadBalancerArn": "lb-khac", "State": {"Code": "active"}}]},
            "get-caller-identity": {"Account": "000000000000"},
        }.get(op, {})

    def ops(self):
        return [c[0] for c in self.calls]


@pytest.fixture
def chay(monkeypatch):
    def dung(**kw):
        fake, tf = FakeAWS(**kw), []
        monkeypatch.setattr(m, "aws", fake)
        monkeypatch.setattr(m, "tf", lambda *a, **_k: tf.append(a))
        monkeypatch.setattr(m, "outputs", lambda: {"vpc": "vpc-smr", "kho_tep": "kho"})
        monkeypatch.setattr(m.time, "sleep", lambda _s: None)
        return fake, tf

    return dung


def test_trien_khai_lay_ban_moi_nhat_va_chi_doi_load_balancer_cua_minh(chay):
    fake, tf = chay()
    m.trien_khai()
    assert "-var=image_tag=20261217-090000" in tf[0] and "-var=chay=true" in tf[0]
    doi = [c for c in fake.calls if c[0] == "modify-load-balancer-attributes"]
    assert len(doi) == 1 and "lb-smr" in doi[0] and "Key=idle_timeout.timeout_seconds,Value=300" in doi[0]


@pytest.mark.parametrize("tags", [None, ()])
def test_lan_dau_chua_co_ban_dong_goi(chay, tags):
    fake, tf = chay(db=None, tags=tags)
    m.trien_khai()
    assert "-var=image_tag=chua-co" in tf[0] and "describe-load-balancers" not in fake.ops()


def test_dang_tam_dung_thi_trien_khai_khong_tu_bat(chay):
    _fake, tf = chay(db="stopped")
    m.trien_khai()
    assert "-var=chay=false" in tf[0]


def test_aws_loi_thi_dung_chu_khong_tuong_la_chua_co_gi(monkeypatch):
    loi = subprocess.CompletedProcess([], 255, "", "ExpiredToken")
    monkeypatch.setattr(m.subprocess, "run", lambda *_a, **_k: loi)
    for ham in (m.db_status, m.ban_moi_nhat, m.trien_khai, m.bat):
        with pytest.raises(SystemExit, match="ExpiredToken"):
            ham()


def test_bat_khi_chua_dung_gi_thi_bao_ngay(chay):
    _fake, tf = chay(db=None, tags=None)
    with pytest.raises(SystemExit, match="khoi-tao"):
        m.bat()
    assert tf == []


def test_csdl_hong_thi_khong_cho_mai(chay):
    chay(db="failed")
    with pytest.raises(SystemExit, match="failed"):
        m.bat_db()


def test_xoa_bat_csdl_va_go_khoa_truoc_khi_xoa(chay, monkeypatch):
    fake, tf = chay(db="stopped")
    monkeypatch.setattr("builtins.input", lambda _q: "XOA")
    m.xoa()
    ops = fake.ops()
    assert ops.index("start-db-instance") < ops.index("modify-db-instance")
    assert any("--no-deletion-protection" in c for c in fake.calls) and tf[-1][0] == "destroy"


BASH = shutil.which("bash") or ""


@pytest.mark.skipif(not BASH or "system32" in BASH.lower(), reason="cần bash thật, không phải WSL")
def test_dong_goi_hong_thi_khong_bao_xong():
    trap = next(d for d in m.USER_DATA.splitlines() if d.startswith("trap"))
    r = subprocess.run([BASH, "-c", f"finish() {{ echo $1; }}\n{trap}\nfalse\nfinish xong"], capture_output=True, text=True)
    assert r.stdout.split() == ["loi"]
