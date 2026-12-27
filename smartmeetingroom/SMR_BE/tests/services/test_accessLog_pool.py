"""Cả phòng cùng vào họp: phần ghi "đang trực tuyến" có khoá, không được vừa chờ khoá vừa giữ kết nối CSDL."""

import threading

from config import Config


def test_many_people_connecting_together_do_not_exhaust_the_db_pool(tmp_path, monkeypatch):
    monkeypatch.setattr(Config, "SQLALCHEMY_DATABASE_URI", f"sqlite:///{(tmp_path / 'pool.db').as_posix()}")
    monkeypatch.setattr(
        Config, "SQLALCHEMY_ENGINE_OPTIONS", {"pool_size": 2, "max_overflow": 0, "pool_timeout": 3}, raising=False
    )
    from app import create_app
    from app.models import db
    from app.models.User import User
    from app.services import accessLog

    app = create_app()
    with app.app_context():
        db.create_all()
        db.session.add_all([User(email=f"p{i}@example.invalid", ho_va_ten=f"Người {i}") for i in range(12)])
        db.session.commit()
        ids = [u.id for u in User.query.all()]
        db.session.remove()

    errors, together = [], threading.Barrier(len(ids))

    def connect(uid):
        with app.test_request_context(headers={"User-Agent": f"thu-{uid}"}):
            try:
                together.wait(timeout=10)
                db.session.get(User, uid)  # socket xác thực xong thì phiên đang giữ một kết nối
                accessLog.on_connect(f"sid-{uid}", uid, {"client": "web", "path": "/meetings/1"})
                db.session.rollback()
                accessLog.on_disconnect(f"sid-{uid}")
            except Exception as e:
                errors.append(repr(e)[:120])
            finally:
                db.session.remove()

    def call_api(uid):
        # Mọi yêu cầu API trả lời xong đều ghi số liệu, lúc đó phiên vẫn đang giữ kết nối
        for _ in range(15):
            with app.test_request_context("/api/v1/meetings"):
                try:
                    accessLog._before_metrics()
                    db.session.get(User, uid)
                    accessLog._after_metrics(app.response_class(status=200))
                except Exception as e:
                    errors.append(repr(e)[:120])
                finally:
                    db.session.remove()

    threads = [threading.Thread(target=f, args=(uid,)) for uid in ids for f in (connect, call_api)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=60)
    with app.app_context():
        db.session.remove()
        db.engine.dispose()
    assert not errors
