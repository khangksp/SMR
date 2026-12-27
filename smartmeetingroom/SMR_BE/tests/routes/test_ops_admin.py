"""Vận hành: ngưỡng bảo mật cố định theo cấu hình, lịch sao lưu đổi trên trang (services/opsSettings.py, opsFiles.py),
trang Sao lưu + nhật ký máy chủ web (routes/ops.py)."""

import os
import time
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

import pytest

from app.models.AuditLog import AuditLog
from app.services import opsFiles, opsSettings, security
from config import Config

ATTACKER = "45.67.89.10"
ADMIN_IP = "45.67.89.1"
REPO = Path(__file__).resolve().parents[3]


def _as(ip):
    return {"X-Real-IP": ip}


@pytest.fixture()
def admin(make_user, monkeypatch):
    monkeypatch.setattr(Config, "ROOM_ADMIN_EMAILS", ["qt_vanhanh@example.com"])
    _, headers = make_user(email="qt_vanhanh@example.com", ho_va_ten="Quan Tri Van Hanh")
    return {**headers, **_as(ADMIN_IP)}


@pytest.fixture()
def dirs(tmp_path, monkeypatch):
    out = {}
    for key, attr in (("gateway", "OPS_GATEWAY_DIR"), ("backup", "OPS_BACKUP_DIR"), ("logs", "OPS_GATEWAY_LOG_DIR")):
        d = tmp_path / key
        d.mkdir()
        monkeypatch.setattr(Config, attr, str(d))
        out[key] = d
    return out


# ---------------------------------------------------------------- cài đặt: chỉ lịch sao lưu đổi trên trang


def test_settings_page_requires_admin(client, admin, make_user):
    _, user_headers = make_user(email="nv@example.com")
    assert client.get("/api/v1/admin/security/settings", headers=user_headers).status_code == 403
    assert client.put("/api/v1/admin/security/settings", json={"backup_hour": 2}, headers=user_headers).status_code == 403
    data = client.get("/api/v1/admin/security/settings", headers=admin).get_json()["data"]
    assert data["values"]["attack_limit"] == Config.SECURITY_ATTACK_LIMIT
    assert data["overridden"] == []
    assert {f["group"] for f in data["fields"]} == {"Sao lưu"}  # ngưỡng bảo mật không hiện trên trang
    assert data["gateway"]["state"] == "off"  # chạy test không có gateway
    assert data["your_ip"] == ADMIN_IP


def test_security_thresholds_are_fixed_in_config(client, admin, monkeypatch):
    for body in ({"attack_limit": 1}, {"whitelist": ["45.67.89.0/24"]}, {"alert_emails": ["a@example.com"]},
                 {"enabled": False}, {"burst_api": 5}, {"digest_hour": 9}):
        r = client.put("/api/v1/admin/security/settings", json=body, headers=admin)
        assert r.status_code == 400, body
        assert "cố định" in r.get_json()["message"]
    assert opsSettings.overridden() == []

    # giá trị cũ còn sót trong CSDL (trước khi bỏ trang Cài đặt) bị bỏ qua
    from app.models import db
    from app.models.SystemSetting import SystemSetting

    db.session.add(SystemSetting(khoa=opsSettings.SETTING_KEY, gia_tri={"attack_limit": 1, "backup_hour": 4}))
    db.session.commit()
    opsSettings.invalidate()
    assert opsSettings.get()["attack_limit"] == Config.SECURITY_ATTACK_LIMIT
    assert opsSettings.get()["backup_hour"] == 4
    assert opsSettings.overridden() == ["backup_hour"]

    # đổi ngưỡng = đổi cấu hình máy chủ
    monkeypatch.setattr(Config, "SECURITY_ATTACK_LIMIT", 1)
    client.get("/api/v1/health?id=1%20UNION%20SELECT%20password%20FROM%20users", headers=_as(ATTACKER))
    assert security.ban_info(ATTACKER) is not None


def test_bad_backup_values_are_rejected_and_nothing_saved(client, admin):
    for body in ({"backup_hour": 24}, {"backup_keep_days": 0}, {"backup_enabled": "yes"}, {"log_keep_days": "x"},
                 {"khong_co": 1}, {}):
        r = client.put("/api/v1/admin/security/settings", json=body, headers=admin)
        assert r.status_code == 400, body
    assert opsSettings.overridden() == []


def test_whitelist_from_config_protects_ip(client, admin, monkeypatch):
    monkeypatch.setattr(Config, "SECURITY_WHITELIST", "45.67.89.0/24, 2001:db8::1")
    assert security.is_whitelisted(ATTACKER)
    r = client.post("/api/v1/admin/security/bans", json={"ip": ATTACKER}, headers=admin)
    assert r.status_code == 400
    for _ in range(Config.SECURITY_TRAP_LIMIT + 1):
        client.get("/api/v1/security/trap", headers={**_as(ATTACKER), "X-Trap-Path": "/.env"})
    assert security.ban_info(ATTACKER) is None


def test_reset_returns_to_config_defaults(client, admin):
    client.put("/api/v1/admin/security/settings", json={"backup_hour": 4, "log_keep_days": 90}, headers=admin)
    r = client.post("/api/v1/admin/security/settings/reset", json={"names": ["backup_hour"]}, headers=admin)
    data = r.get_json()["data"]
    assert data["values"]["backup_hour"] == Config.BACKUP_HOUR
    assert data["values"]["log_keep_days"] == 90
    r = client.post("/api/v1/admin/security/settings/reset", json={}, headers=admin)
    assert r.get_json()["data"]["overridden"] == []
    for names in (["x"], ["attack_limit"]):
        r = client.post("/api/v1/admin/security/settings/reset", json={"names": names}, headers=admin)
        assert r.status_code == 400, names


def test_backup_settings_change_is_logged_and_alerted(client, admin, monkeypatch):
    monkeypatch.setattr(Config, "SECURITY_ALERT_EMAILS", ["truc@example.com"])
    monkeypatch.setattr(Config, "SECURITY_ALERT_MAX_PER_HOUR", 0)  # giới hạn 0 vẫn phải báo tắt tự sao lưu
    with patch("app.helpers.EmailHelper.send_email_async") as send:
        r = client.put("/api/v1/admin/security/settings", json={"backup_enabled": False}, headers=admin)
        assert r.status_code == 200
        assert send.call_count == 1
        assert send.call_args[0][1] == ["truc@example.com"]
    entry = AuditLog.query.filter_by(hanh_dong="security.settings_update_route").one()
    assert entry.mo_ta.startswith("Đổi cài đặt sao lưu: ")
    assert "Tự sao lưu CSDL mỗi đêm" in entry.mo_ta
    assert entry.ip == ADMIN_IP


# ---------------------------------------------------------------- áp sang gateway / dịch vụ sao lưu


def test_sync_writes_gateway_and_backup_files(client, admin, dirs, monkeypatch):
    monkeypatch.setattr(Config, "SECURITY_WHITELIST", "10.1.0.0/16")
    assert opsFiles.sync_all() == []
    gw = dirs["gateway"]
    assert "zone=smr_api:20m  rate=200r/s;" in (gw / "zones.conf").read_text(encoding="utf-8")
    assert "limit_conn smr_conn 1000;" in (gw / "limit_conn.conf").read_text(encoding="utf-8")
    assert "10.1.0.0/16 1;" in (gw / "whitelist.conf").read_text(encoding="utf-8")
    version = (gw / ".version").read_text().strip()

    r = client.put("/api/v1/admin/security/settings",
                   json={"backup_hour": 4, "backup_enabled": False, "log_keep_days": 90}, headers=admin)
    assert r.status_code == 200
    conf = (dirs["backup"] / ".smr-backup.conf").read_text(encoding="utf-8")
    assert "BACKUP_ENABLED=0" in conf and "BACKUP_HOUR=4" in conf and "LOG_KEEP_DAYS=90" in conf

    # gateway chưa báo gì → chưa rõ; báo đúng phiên bản → đã áp dụng; cấu hình đổi → chờ; báo lỗi → hiện lỗi
    assert opsFiles.gateway_status()["state"] == "unknown"
    (gw / ".status").write_text(f"state=ok\nversion={version}\nat={int(time.time())}\nmessage=\n", encoding="utf-8")
    assert opsFiles.gateway_status()["state"] == "ok"
    monkeypatch.setattr(Config, "SECURITY_WHITELIST", "10.2.0.0/16")
    opsFiles.sync_all()
    assert opsFiles.gateway_status()["state"] == "pending"
    new_version = (gw / ".version").read_text().strip()
    (gw / ".status").write_text(f"state=error\nversion={new_version}\nat=1\nmessage=[emerg] hỏng\n", encoding="utf-8")
    st = opsFiles.gateway_status()
    assert st["state"] == "error" and "hỏng" in st["message"]


def test_unchanged_settings_do_not_rewrite_gateway_files(app, dirs):
    opsFiles.sync_all()
    path = dirs["gateway"] / "zones.conf"
    before = path.stat().st_mtime_ns
    time.sleep(0.02)
    opsFiles.sync_all()
    assert path.stat().st_mtime_ns == before


def test_default_gateway_files_match_settings_defaults():
    """gateway/smr/dynamic-defaults (gateway dùng khi chưa có gì từ BE) phải khớp mặc định trên trang."""
    cfg = opsSettings.defaults()
    cfg["whitelist"] = []
    for name, text in opsFiles.render_gateway(cfg).items():
        assert (REPO / "gateway" / "smr" / "dynamic-defaults" / name).read_text(encoding="utf-8") == text, name


# ---------------------------------------------------------------- trang Sao lưu


def _fake_backups(d):
    (d / "smr_db_20261205_0200.sql.gz").write_bytes(b"cu")
    (d / "smr_db_20261206_020011.sql.gz").write_bytes(b"moi hon")
    (d / "smr_db_20261206_101500_truoc-khoi-phuc.sql.gz").write_bytes(b"an toan")
    (d / "smr_db_20261206_0300.sql.gz.part").write_bytes(b"dang ghi")
    (d / "ghi-chu.txt").write_text("khong phai ban sao luu", encoding="utf-8")


def _backup_alive(d, state="idle"):
    (d / ".status").write_text(f"state={state}\nat={int(time.time())}\nlast_ok_at={int(time.time())}\n"
                               "last_ok_file=smr_db_20261206_020011.sql.gz\n", encoding="utf-8")


def test_backup_page_lists_and_runs(client, admin, dirs, make_user):
    _fake_backups(dirs["backup"])
    _, user_headers = make_user(email="nv@example.com")
    assert client.get("/api/v1/admin/backups", headers=user_headers).status_code == 403

    data = client.get("/api/v1/admin/backups", headers=admin).get_json()["data"]
    assert [b["name"] for b in data["backups"]] == [
        "smr_db_20261206_101500_truoc-khoi-phuc.sql.gz", "smr_db_20261206_020011.sql.gz",
        "smr_db_20261205_0200.sql.gz"]
    assert data["backups"][0]["kind"] == "truoc_khoi_phuc"
    assert data["status"]["state"] == "down"  # chưa có .status

    assert client.post("/api/v1/admin/backups", headers=admin).status_code == 202
    assert (dirs["backup"] / ".run-now").exists()
    assert client.post("/api/v1/admin/backups", headers=admin).status_code == 400  # đã có yêu cầu chờ
    assert AuditLog.query.filter_by(hanh_dong="ops.backup_run_route").count() == 1


def test_backup_download_and_delete(client, admin, dirs, monkeypatch):
    _fake_backups(dirs["backup"])
    monkeypatch.setattr(Config, "SECURITY_ALERT_EMAILS", ["trucvanhanh@example.com"])
    with patch("app.helpers.EmailHelper.send_email_async") as send:
        r = client.get("/api/v1/admin/backups/smr_db_20261206_020011", headers=admin)
        assert r.status_code == 200
        assert r.data == b"moi hon"
        assert "attachment" in r.headers["Content-Disposition"]
        assert send.call_count == 1  # tải cả CSDL về là thao tác nhạy cảm
    entry = AuditLog.query.filter_by(hanh_dong="ops.backup_download_route").one()
    assert "smr_db_20261206_020011" in entry.mo_ta

    for bad in ("ghi-chu", "smr_db_20261206_0300.sql.gz.part", "smr_db_khong_co", "smr_db_1_2"):
        assert client.get(f"/api/v1/admin/backups/{bad}", headers=admin).status_code == 404, bad

    assert client.delete("/api/v1/admin/backups/smr_db_20261205_0200", headers=admin).status_code == 200
    assert not (dirs["backup"] / "smr_db_20261205_0200.sql.gz").exists()
    assert client.delete("/api/v1/admin/backups/ghi-chu", headers=admin).status_code == 404
    assert (dirs["backup"] / "ghi-chu.txt").exists()
    # tải / xoá nhiều lần không bị tính là dò quét
    assert security.ban_info(ADMIN_IP) is None
    assert not [e for e in security.recent_events() if e.get("ip") == ADMIN_IP]


def test_restore_needs_typed_confirmation_and_live_service(client, admin, dirs, monkeypatch):
    _fake_backups(dirs["backup"])
    name = "smr_db_20261206_020011.sql.gz"
    url = "/api/v1/admin/backups/smr_db_20261206_020011/restore"
    assert client.post(url, json={"confirm": "ok"}, headers=admin).status_code == 400
    r = client.post(url, json={"confirm": name}, headers=admin)
    assert r.status_code == 400 and "không chạy" in r.get_json()["message"]

    _backup_alive(dirs["backup"], state="running")
    assert client.post(url, json={"confirm": name}, headers=admin).status_code == 400  # đang bận

    _backup_alive(dirs["backup"])
    monkeypatch.setattr(Config, "SECURITY_ALERT_EMAILS", ["trucvanhanh@example.com"])
    monkeypatch.setattr(Config, "SECURITY_ALERT_MAX_PER_HOUR", 0)
    with patch("app.helpers.EmailHelper.send_email_async") as send:
        r = client.post(url, json={"confirm": name}, headers=admin)
        assert r.status_code == 202
        assert send.call_count == 1  # khôi phục luôn báo, bất kể giới hạn mỗi giờ
    assert (dirs["backup"] / ".restore-request").read_text(encoding="utf-8").splitlines()[0] == name
    assert r.get_json()["data"]["pending_restore"] == name
    assert client.post(url, json={"confirm": name}, headers=admin).status_code == 400  # đã có yêu cầu chờ
    # bản đang chờ khôi phục thì không xoá được
    assert client.delete("/api/v1/admin/backups/smr_db_20261206_020011", headers=admin).status_code == 400


def test_backup_page_when_not_connected(client, admin):
    data = client.get("/api/v1/admin/backups", headers=admin).get_json()["data"]
    assert data["backups"] is None and data["logs"] is None
    assert data["status"]["state"] == "off"
    assert client.post("/api/v1/admin/backups", headers=admin).status_code == 400


# ---------------------------------------------------------------- nhật ký máy chủ web


def test_server_logs_list_tail_download(client, admin, dirs):
    lines = [f'45.67.89.{i % 3} - [07/Dec/2026:10:00:{i:02d} +0700] "GET /api/v1/x HTTP/1.1" 200 1' for i in range(30)]
    (dirs["logs"] / "access-2026-12.log").write_text("\n".join(lines) + "\n", encoding="utf-8")
    (dirs["logs"] / "trap.log").write_text("x\n", encoding="utf-8")
    (dirs["logs"] / "khac.txt").write_text("x\n", encoding="utf-8")

    data = client.get("/api/v1/admin/backups", headers=admin).get_json()["data"]
    assert sorted(x["name"] for x in data["logs"]) == ["access-2026-12.log", "trap.log"]

    r = client.get("/api/v1/admin/server-logs/access-2026-12.log/tail?lines=5", headers=admin)
    got = r.get_json()["data"]
    assert got["lines"] == lines[-5:] and got["truncated"] is False
    r = client.get("/api/v1/admin/server-logs/access-2026-12.log/tail?q=45.67.89.2", headers=admin)
    assert len(r.get_json()["data"]["lines"]) == 10

    r = client.get("/api/v1/admin/server-logs/access-2026-12.log", headers=admin)
    assert r.status_code == 200 and r.data.startswith(b"45.67.89.0")
    assert AuditLog.query.filter_by(hanh_dong="ops.server_log_download_route").count() == 1
    assert client.get("/api/v1/admin/server-logs/khac.txt", headers=admin).status_code == 404
    assert client.get("/api/v1/admin/server-logs/khac.txt/tail", headers=admin).status_code == 404


def test_tail_reads_only_end_of_big_file(app, dirs, monkeypatch):
    monkeypatch.setattr(opsFiles, "TAIL_MAX_BYTES", 100)
    (dirs["logs"] / "access-2026-11.log").write_text("".join(f"dong {i:04d}\n" for i in range(200)), encoding="utf-8")
    got = opsFiles.tail_log("access-2026-11.log", 3)
    assert got["truncated"] is True
    assert got["lines"] == ["dong 0197", "dong 0198", "dong 0199"]


# ---------------------------------------------------------------- thư tóm tắt theo giờ trong cấu hình


def test_digest_runs_once_at_configured_hour(app, monkeypatch):
    from app.scheduler.security_scheduler import run_digest_if_due

    monkeypatch.setattr(Config, "SECURITY_DIGEST_HOUR", 9)
    at_9_vn = datetime(2026, 12, 7, 2, 1, tzinfo=timezone.utc)
    with patch.object(security, "daily_digest", return_value=True) as digest:
        assert run_digest_if_due(datetime(2026, 12, 7, 0, 1, tzinfo=timezone.utc)) is False  # 7h VN
        assert run_digest_if_due(at_9_vn) is True
        assert run_digest_if_due(at_9_vn) is False  # cùng ngày không gửi lại
        assert digest.call_count == 1


def test_env_file_is_not_needed_for_paths(app):
    """Chạy dev không Docker (không đặt OPS_*): trang vẫn chạy, chỉ báo chưa nối."""
    assert os.environ.get("OPS_GATEWAY_DIR") in (None, "")
    assert opsFiles.sync_all() == []
