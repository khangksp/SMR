"""Kiểm smr_aws.py với AWS giả, không gọi ra mạng: python -m pytest ops/aws"""

import subprocess
import zipfile

import pytest
import smr_aws as m

OUT = {
    "may_chu": {"id": "i-smr", "ip": "1.2.3.4", "ten_mien": ["1-2-3-4.sslip.io", "1-2-3-4.nip.io"]},
    "kho_tep": "kho", "db_host": "smr-db.rds", "google_client_id": "ma-google", "room_admin_emails": "a@bdu.edu.vn",
}


class FakeAWS:
    def __init__(self, db="available"):
        self.db, self.calls = db, []

    def __call__(self, service, op, *args, **_kw):
        self.calls.append((op, *args))
        if op == "start-db-instance":
            self.db = "available"
        if op == "stop-db-instance":
            self.db = "stopped"
        return {
            "describe-db-instances": {"DBInstances": [{"DBInstanceIdentifier": "todo-db", "DBInstanceStatus": "available"}]
                                      + ([{"DBInstanceIdentifier": "smr-db", "DBInstanceStatus": self.db}] if self.db else [])},
            "get-parameters": {"Parameters": [{"Name": f"/smr/{k}", "Value": f"bi-mat-{k}"} for k in ("SECRET_KEY", "JWT_SECRET_KEY", "DB_PASSWORD")]},
            "get-caller-identity": {"Account": "000000000000"},
        }.get(op, {})

    def ops(self):
        return [c[0] for c in self.calls]


@pytest.fixture
def chay(monkeypatch):
    def dung(**kw):
        fake, tf, lenh = FakeAWS(**kw), [], []
        monkeypatch.setattr(m, "aws", fake)
        monkeypatch.setattr(m, "tf", lambda *a, **_k: tf.append(a))
        monkeypatch.setattr(m, "outputs", lambda: OUT)
        monkeypatch.setattr(m, "ssh", lambda ip, c, check=True: lenh.append((ip, c)) or True)
        monkeypatch.setattr(m, "cho_web", lambda _out: None)
        monkeypatch.setattr(m.time, "sleep", lambda _s: None)
        return fake, tf, lenh

    return dung


def test_goi_len_may_chu_khong_mang_theo_bi_mat_cua_may_nay(chay, monkeypatch, tmp_path):
    chay()
    (tmp_path / "SMR_BE").mkdir()
    for ten, noi_dung in {".gitignore": ".env\n", "docker-compose.yml": "goc", ".env": "DB_PASSWORD=cua-may-nay\nVITE_ICE_SERVERS=[{\"urls\":\"turn:x\"}]\n",
                          "SMR_BE/.env": "MAIL_PASSWORD=khoa-thu\nMAIL_OUTBOX_DIR=x\nDB_PASSWORD=cua-may-nay\nSECRET_KEY=cua-may-nay\n", "SMR_BE/run.py": "x", "ghi-chu-rieng.md": "x"}.items():
        (tmp_path / ten).write_text(noi_dung, encoding="utf-8")
    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True)
    monkeypatch.setattr(m, "ROOT", tmp_path)
    m.dong_goi(tmp_path / "goi.zip", OUT)
    with zipfile.ZipFile(tmp_path / "goi.zip") as z:
        assert sorted(z.namelist()) == [".env", "SMR_BE/.env", "SMR_BE/run.py", "docker-compose.yml"]
        goc, be = z.read(".env").decode(), z.read("SMR_BE/.env").decode()
        assert all(z.getinfo(t).external_attr >> 16 & 0o077 == 0 for t in (".env", "SMR_BE/.env"))  # người khác trên máy không đọc được
    assert "cua-may-nay" not in goc + be
    assert "MAIL_PASSWORD='khoa-thu'" in be and "MAIL_OUTBOX_DIR" not in be  # chỉ riêng phần gửi thư được mang theo
    assert "DB_HOST='smr-db.rds'" in goc and "DB_PASSWORD='bi-mat-DB_PASSWORD'" in goc
    assert """VITE_ICE_SERVERS='[{"urls":"turn:x"}]'""" in goc
    assert "TEN_MIEN='1-2-3-4.sslip.io, 1-2-3-4.nip.io'" in goc and "WEB_BASE_URL='https://1-2-3-4.sslip.io'" in goc
    assert "JWT_SECRET_KEY='bi-mat-JWT_SECRET_KEY'" in be and "S3_BUCKET='kho'" in be


def test_trien_khai_luc_dang_tam_dung_thi_bat_len_roi_moi_dua_ma_len(chay, monkeypatch):
    fake, _tf, lenh = chay(db="stopped")
    monkeypatch.setattr(m, "dong_goi", lambda dich, _out: dich.write_bytes(b"x"))
    monkeypatch.setattr(m.subprocess, "run", lambda a, **_k: lenh.append(a[0]))
    m.trien_khai()
    assert fake.ops().index("start-db-instance") < fake.ops().index("start-instances")
    assert "scp" in lenh and "docker compose up -d" in lenh[-1][1]
    assert not (m.HERE / "ma-nguon.zip").exists()  # gói có mật khẩu CSDL, không được để lại


def test_aws_loi_thi_dung_chu_khong_tuong_la_chua_co_gi(monkeypatch):
    loi = subprocess.CompletedProcess([], 255, "", "ExpiredToken")
    monkeypatch.setattr(m.subprocess, "run", lambda *_a, **_k: loi)
    for ham in (m.db_status, m.bat, m.trien_khai):
        with pytest.raises(SystemExit):
            ham()


def test_bat_khi_chua_dung_gi_thi_bao_ngay(chay):
    chay(db=None)
    with pytest.raises(SystemExit, match="khoi-tao"):
        m.bat()


def test_csdl_hong_thi_khong_cho_mai(chay):
    chay(db="failed")
    with pytest.raises(SystemExit, match="failed"):
        m.bat_db()


def test_tat_dung_ca_may_chu_lan_csdl(chay):
    fake, _tf, _lenh = chay()
    m.tat()
    assert ("stop-instances", "--instance-ids", "i-smr") in fake.calls and fake.db == "stopped"


def test_xoa_bat_csdl_va_go_khoa_truoc_khi_xoa(chay, monkeypatch):
    fake, tf, _lenh = chay(db="stopped")
    monkeypatch.setattr("builtins.input", lambda _q: "XOA")
    m.xoa()
    ops = fake.ops()
    assert ops.index("start-db-instance") < ops.index("modify-db-instance")
    assert any("--no-deletion-protection" in c for c in fake.calls) and tf[-1][0] == "destroy"
