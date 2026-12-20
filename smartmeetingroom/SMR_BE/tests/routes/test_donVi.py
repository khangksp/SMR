from app.models import db
from app.models.DonVi import DonVi


def test_list_don_vi(client, make_user, app):
    with app.app_context():
        db.session.add_all(
            [DonVi(ten_don_vi="Phòng Tổng hợp"), DonVi(ten_don_vi="Viện AIDTI")]
        )
        db.session.commit()

    _user, headers = make_user(email="listdonvi@example.com")
    resp = client.get("/api/v1/don-vi", headers=headers)
    assert resp.status_code == 200
    names = [d["ten_don_vi"] for d in resp.get_json()["data"]]
    assert names == ["Phòng Tổng hợp", "Viện AIDTI"]


def test_list_don_vi_requires_auth(client):
    resp = client.get("/api/v1/don-vi")
    assert resp.status_code == 401
