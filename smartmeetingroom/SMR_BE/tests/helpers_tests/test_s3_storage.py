"""Lưu tệp lên S3: dùng một kho giả trong bộ nhớ, không gọi ra mạng."""

import io
import os
import shutil

import pytest
from werkzeug.datastructures import FileStorage
from werkzeug.exceptions import NotFound

from app.helpers import FileStorageHelper as fs
from app.helpers import S3Storage
from app.services import accessLog
from config import Config


class _NotFound(Exception):
    response = {"Error": {"Code": "404"}}


class FakeS3:
    def __init__(self):
        self.objects = {}
        self.broken = False

    def upload_file(self, path, bucket, key, ExtraArgs=None):
        if self.broken:
            raise RuntimeError("mất mạng")
        with open(path, "rb") as f:
            self.objects[key] = (f.read(), (ExtraArgs or {}).get("ContentType"))

    def download_file(self, bucket, key, path):
        if key not in self.objects:
            raise _NotFound()
        with open(path, "wb") as f:
            f.write(self.objects[key][0])

    def delete_object(self, Bucket, Key):
        self.objects.pop(Key, None)

    def get_paginator(self, _name):
        objects = self.objects

        class P:
            def paginate(self, **_kw):
                yield {"Contents": [{"Key": k, "Size": len(v[0])} for k, v in objects.items()]}

        return P()


@pytest.fixture
def s3(monkeypatch, tmp_path):
    fake = FakeS3()
    monkeypatch.setattr(Config, "S3_BUCKET", "kho-thu")
    monkeypatch.setattr(Config, "UPLOAD_DIR", str(tmp_path))
    monkeypatch.setattr(S3Storage, "_client", fake)
    return fake


def _upload(name="Bien ban.pdf", data=b"%PDF-noi dung"):
    return FileStorage(stream=io.BytesIO(data), filename=name)


def test_luu_thi_len_s3_va_mat_dia_van_doc_lai_duoc(s3):
    path = fs.save_file(7, _upload())
    assert list(s3.objects) == [path]
    assert s3.objects[path][1] == "application/pdf"

    shutil.rmtree(os.path.join(Config.UPLOAD_DIR, "7"))  # máy chủ được thay bản mới, đĩa trống
    with open(fs.get_absolute_path(path), "rb") as f:
        assert f.read() == b"%PDF-noi dung"
    assert not [n for n in os.listdir(os.path.join(Config.UPLOAD_DIR, "7", "documents")) if n.endswith(".part")]


def test_day_len_s3_loi_thi_bao_loi_va_khong_de_lai_tep(s3):
    s3.broken = True
    with pytest.raises(RuntimeError):
        fs.save_file(7, _upload())
    assert os.listdir(os.path.join(Config.UPLOAD_DIR, "7", "documents")) == []


def test_chep_va_xoa_ca_hai_noi(s3):
    path = fs.save_file(7, _upload())
    copy = fs.copy_file(path, "_personal/3")
    assert len(s3.objects) == 2 and S3Storage.usage() == (2 * len(b"%PDF-noi dung"), 2)
    fs.remove_file(path)
    assert list(s3.objects) == [copy]
    assert not os.path.exists(os.path.join(Config.UPLOAD_DIR, path))


def test_khong_co_tren_s3_thi_tra_404(s3, app):
    with app.test_request_context():
        with pytest.raises(NotFound):
            fs.send_upload("7/documents/khong-co.pdf")
        path = fs.save_file(7, _upload())
        os.remove(os.path.join(Config.UPLOAD_DIR, path))
        res = fs.send_upload(path, download_name="Bien ban.pdf")
        res.direct_passthrough = False
        assert res.get_data() == b"%PDF-noi dung"


def test_s3_loi_thi_giu_dung_luong_lan_truoc(s3, monkeypatch):
    monkeypatch.setattr(accessLog, "_storage_cache", {"at": 0.0, "data": None})
    fs.save_file(7, _upload())
    truoc = accessLog._storage()
    assert truoc["so_file"] == 1
    accessLog._storage_cache["at"] = 0.0  # hết hạn bộ nhớ đệm
    monkeypatch.setattr(S3Storage, "usage", lambda: 1 / 0)
    assert accessLog._storage()["tai_len"] == truoc["tai_len"] and accessLog._storage()["so_file"] == 1
