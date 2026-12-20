"""Thư tới tên miền dành riêng ".invalid" (tài khoản thử đo tải) không bao giờ được gửi."""
from app.helpers import EmailHelper


def test_invalid_domain_recipients_are_dropped(app, monkeypatch):
    queued = []
    monkeypatch.setattr(EmailHelper, "is_mail_configured", lambda: True)
    monkeypatch.setattr(EmailHelper.socketio, "start_background_task", lambda *a, **k: queued.append(a[3]))
    with app.app_context():
        assert EmailHelper.send_email_async("Thử", ["a@smr-test.invalid", "B@X.INVALID"], "nội dung") is False
        assert EmailHelper.send_email_async("Thử", ["a@smr-test.invalid", "that@bdu.edu.vn"], "nội dung") is True
    assert queued == [["that@bdu.edu.vn"]]
