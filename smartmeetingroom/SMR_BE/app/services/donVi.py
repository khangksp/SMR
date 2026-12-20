from app.models.DonVi import DonVi


def list_don_vi():
    return DonVi.query.order_by(DonVi.ten_don_vi).all()
