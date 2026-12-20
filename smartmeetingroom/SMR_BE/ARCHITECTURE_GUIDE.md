# Flask Backend – Architecture Guide

> Rút ra từ source code thực tế của dự án GV_SYSTEM (CBGV). Dùng file này làm khuôn mẫu (template)
> khi bắt đầu một dự án Flask backend mới, hoặc khi thêm module mới vào dự án hiện tại.

## 1. Tech stack

- **Web framework**: Flask 3.x, tổ chức theo **Blueprint** (mỗi domain 1 blueprint)
- **ORM**: Flask-SQLAlchemy (MySQL qua `pymysql`)
- **Auth**: Flask-JWT-Extended (JWT), một phần route nhận JWT đã được **API Gateway giải mã sẵn** và
  truyền xuống qua header `X-JWT-Payload`
- **Mail**: Flask-Mail
- **Background jobs**: APScheduler (`BackgroundScheduler`), Celery (khai báo sẵn nhưng dùng ở mức tối thiểu)
- **Realtime/event**: Redis Pub/Sub (thread nền, không dùng Flask-SocketIO)
- **Khác**: firebase-admin (FCM), google-api-python-client (Drive), openpyxl/python-docx (xuất file),
  pandas, Pillow

Kết luận nhanh: đây là kiến trúc **layered MVC-style**: `Model → Service → Route (Blueprint)`,
không dùng class-based views, không dùng Flask-RESTX/Marshmallow — serialize thủ công bằng
`to_dict()` trên model.

## 2. Cấu trúc thư mục

```
project_root/
├── run.py                     # Entry point — tạo app, khởi động background jobs, chạy server
├── config.py                  # Class Config: đọc biến môi trường (.env) một chỗ duy nhất
├── requirements.txt
├── Dockerfile / docker-compose.yaml
└── app/
    ├── __init__.py             # create_app(): khởi tạo Flask app, cấu hình, đăng ký blueprint
    ├── extensions.py           # Các extension instance dùng chung (Mail, Redis client...)
    ├── models/                 # Tầng dữ liệu (SQLAlchemy models)
    │   ├── __init__.py         # db = SQLAlchemy(); import & "re-export" tất cả model tại đây
    │   ├── <Ten>.py             # 1 model đơn lẻ ở module nhỏ
    │   └── <NhomNghiepVu>/      # Model được nhóm theo domain (module lớn)
    │       ├── dim_xxx.py       # bảng "dimension" (danh mục)
    │       └── fact_xxx.py      # bảng "fact" (giao dịch, có FK tới các dim)
    ├── services/                # Tầng business logic — 1 file = 1 domain, hàm module-level (không class)
    │   └── <ten>.py
    ├── routes/                  # Tầng HTTP (Blueprint) — chỉ parse request & format response
    │   └── <ten>.py
    ├── helpers/                 # Tiện ích dùng chung, không phụ thuộc domain cụ thể
    │   ├── ApiResponseHelper.py # Chuẩn hoá response JSON
    │   ├── JWTHelper.py         # Cấu hình JWTManager + custom error handlers
    │   ├── logger.py            # Logger dùng chung
    │   ├── driveHelper.py, checkFile.py, taoFCM.py, kafkaHelper.py, parseDateTimeHelper.py
    ├── scheduler/                # Các job chạy nền theo lịch (APScheduler)
    │   └── <ten>_scheduler.py    # mỗi file: hàm xử lý + hàm start_xxx_scheduler(app)
    └── redis/
        └── subcriber.py          # Thread lắng nghe Redis pub/sub, đồng bộ dữ liệu 2 chiều
```

Quy tắc đặt tên file: **tên file trong `routes/`, `services/` trùng tên với domain**, thường
trùng luôn với tên file/nhóm trong `models/` (vd `vienChuc.py` xuất hiện ở cả 3 tầng). Điều này giúp
tìm code cực nhanh: muốn sửa API nào, cứ tìm cùng tên ở cả 3 thư mục.

## 3. Luồng khởi tạo ứng dụng

```
run.py
  └─ from app import create_app
  └─ app = create_app()                       # app/__init__.py
        ├─ đọc Config (config.py, từ .env)
        ├─ set app.config[...] (DB URI, JWT, MAIL, REDIS, GEMINI_KEY...)
        ├─ db.init_app(app)                    # app/models/__init__.py
        ├─ mail.init_app(app)
        ├─ setup_jwt(app)                       # app/helpers/JWTHelper.py
        └─ app.register_blueprint(xxx_bp, url_prefix='/api/v1/...')  # x N domain
  └─ nếu không phải tiến trình reloader con:
        start_redis_thread(app)                 # app/redis/subcriber.py
        start_xxx_scheduler(app)                # app/scheduler/*.py (nhiều job)
  └─ CORS(app, ...)
  └─ app.run(...)
```

**Điểm quan trọng**: `config.py` là nơi **duy nhất** đọc `os.getenv(...)`. Toàn bộ phần còn lại của
code chỉ import `from config import Config` và dùng `Config.XXX` — không có file nào khác gọi
`os.getenv` cho cấu hình nghiệp vụ. Điều này giúp đổi biến môi trường ở 1 chỗ, dễ audit.

## 4. Tầng Model (`app/models/`)

### 4.1. `db` instance & tổng hợp model

`app/models/__init__.py` là nơi khởi tạo `db = SQLAlchemy()` **một lần duy nhất**, sau đó import
(re-export) toàn bộ model từ các file con:

```python
from flask_sqlalchemy import SQLAlchemy
db = SQLAlchemy()

from .vienChuc import VienChuc
from .congViec import CongViec
from .NghienCuuKhoaHoc.HoatDongNCKH import HoatDongNCKH
...
```

Nhờ vậy, nơi khác trong code có thể `from app.models import db, VienChuc, CongViec` — không cần biết
model nằm ở file/thư mục con nào. **Mọi model mới bắt buộc phải được thêm 1 dòng import vào file này**,
nếu không SQLAlchemy sẽ không biết tới bảng đó (migration/relationship có thể lỗi).

### 4.2. Tổ chức file model

- Model đơn giản, ít liên quan domain khác → để thẳng trong `app/models/<Ten>.py`.
- Model thuộc một nhóm nghiệp vụ lớn (nhiều bảng liên quan) → gom vào thư mục con
  `app/models/<NhomNghiepVu>/`, ví dụ `DangKiXe/`, `KhaoSat/`, `DanhGiaThang/`.
- Trong các thư mục nhóm, quy ước đặt tên kiểu **kho dữ liệu (data warehouse)**:
  - `dim_*` / `Dim*`: bảng danh mục (dimension) — ít thay đổi, mang tính "master data"
  - `fact_*` / `Fact*`: bảng giao dịch/sự kiện (fact) — có FK trỏ tới các bảng `dim`

### 4.3. Khuôn mẫu 1 model

```python
from . import db   # hoặc from .. import db nếu model nằm trong thư mục con

class VienChuc(db.Model):
    __tablename__ = 'vien_chuc'

    ma_vien_chuc = db.Column(db.String(10), primary_key=True)
    ho_va_ten = db.Column(db.String(63), nullable=True)
    ma_don_vi = db.Column(
        db.Integer,
        db.ForeignKey('don_vi.ma_don_vi', ondelete="CASCADE", onupdate="CASCADE"),
        nullable=True
    )

    # Quan hệ 2 chiều luôn dùng back_populates (không dùng backref)
    don_vi = db.relationship('DonVi', back_populates="vien_chucs")

    # Mọi model đều tự cung cấp serializer riêng, KHÔNG dùng schema/marshmallow
    def to_dict(self):
        return {
            'ma_vien_chuc': self.ma_vien_chuc,
            'ho_va_ten': self.ho_va_ten,
            'ma_don_vi': self.ma_don_vi,
        }
```

Quy ước cố định:
- `__tablename__` khai báo tường minh, snake_case.
- Quan hệ dùng `back_populates` ở **cả hai phía** (không phải `backref`) → rõ ràng, IDE gợi ý tốt.
- Mỗi model có method `to_dict()` để route/service serialize thủ công ra JSON — đây là "hợp đồng"
  duy nhất giữa Model và tầng trên, không có DTO/schema riêng.

## 5. Tầng Service (`app/services/`)

Service là nơi chứa **toàn bộ business logic + truy vấn DB**. Route không bao giờ gọi
`Model.query` trực tiếp (trừ vài chỗ lệch chuẩn nêu ở mục 11). Mỗi hàm service là 1 **hàm module-level
thuần túy** (không đóng gói trong class):

```python
# app/services/vienChuc.py
from app.models.vienChuc import VienChuc
from ..models import db
import logging

def get_vien_chuc_by_ma_don_vi(ma_don_vi):
    if not ma_don_vi:
        raise ValueError("ma_don_vi không được để trống.")   # lỗi do input -> ValueError
    try:
        return VienChuc.query.filter_by(ma_don_vi=ma_don_vi).all()
    except Exception as e:
        logging.error(f"Lỗi không mong muốn: {str(e)}")
        raise Exception("Đã xảy ra lỗi khi lấy viên chức: {}".format(str(e)))  # lỗi hệ thống -> Exception

def create_vien_chuc(data):
    try:
        ma_vien_chuc = data.get("ma_vien_chuc")
        if not ma_vien_chuc:
            raise ValueError("ma_vien_chuc là bắt buộc.")

        vien_chuc = VienChuc(ma_vien_chuc=ma_vien_chuc, ...)
        db.session.add(vien_chuc)
        db.session.commit()
        return vien_chuc
    except ValueError as ve:
        db.session.rollback()
        raise ve
    except Exception as e:
        db.session.rollback()
        raise e
```

Quy ước cố định:
- **`ValueError`** = lỗi do dữ liệu đầu vào / nghiệp vụ (client sai) → route map sang HTTP 400.
- **`Exception`** khác = lỗi hệ thống/không lường trước → route map sang HTTP 500.
- Bất kỳ thao tác ghi DB nào (`add`/`update`/`delete`) đều nằm trong `try/except` với
  `db.session.rollback()` khi lỗi, `db.session.commit()` khi thành công.
- Service **có thể gọi service khác** (tái sử dụng logic), nhưng không bao giờ import ngược từ
  `routes/`. Ví dụ thực tế trong dự án:
  - `services/donViXemTheoCapBac.py` gọi `services/bctm_odp.py`
  - `services/FactNhatKiCongViec.py` gọi `services/donViXemTheoCapBac.py`
  - `services/ai.py` gọi thẳng `app.models` để lấy dữ liệu trước khi build prompt cho Gemini

## 6. Tầng Route (`app/routes/`)

Route (Blueprint) chỉ có nhiệm vụ: **nhận HTTP request → gọi 1 hàm service → format response chuẩn**.
Không chứa business logic, không tự query DB.

```python
# app/routes/vienChuc.py
from flask import Blueprint, jsonify, request
from app.services.vienChuc import get_vien_chuc_by_ma_don_vi
from app.helpers.ApiResponseHelper import apiHelper

vien_chuc_bp = Blueprint('vien_chuc', __name__)

@vien_chuc_bp.route('/vien_chuc/<string:ma_don_vi>', methods=['GET'])
def fetch_vien_chuc_by_ma_don_vi(ma_don_vi):
    try:
        vien_chuc_list = get_vien_chuc_by_ma_don_vi(ma_don_vi)
        return jsonify(apiHelper.success(data=[gv.to_dict() for gv in vien_chuc_list], status_code=200)), 200
    except ValueError as ve:
        return jsonify(apiHelper.error(message=str(ve), status_code=400)), 400
    except Exception as e:
        return jsonify(apiHelper.error(message=str(e), status_code=500)), 500
```

Quy ước cố định:
- Mỗi domain có **1 `Blueprint` instance**, khai báo ngay đầu file, tên biến dạng `<ten>_bp`.
- Mọi handler đều bọc trong `try/except ValueError / except Exception` theo đúng thứ tự trên.
- Blueprint **không tự gán `url_prefix`** trong file định nghĩa — prefix được set tập trung tại
  `app/__init__.py` lúc `register_blueprint(...)`. Nhờ vậy đổi prefix API không phải sửa route.
- Response luôn đi qua `apiHelper.success(...)` / `apiHelper.error(...)` — không trả JSON thô.

### 6.1. Chuẩn response (`app/helpers/ApiResponseHelper.py`)

```json
// success
{ "status": "success", "data": <any>, "status_code": 200 }

// error
{ "status": "error", "message": "...", "status_code": 400 }
```

### 6.2. Auth: 2 kiểu tồn tại song song

1. **JWT do API Gateway giải mã sẵn** (phổ biến nhất trong dự án): gateway phía trước xác thực token,
   giải mã payload rồi nhét vào header `X-JWT-Payload`, route chỉ đọc lại:
   ```python
   jwt_payload = json.loads(request.headers.get("X-JWT-Payload", "{}"))
   ma_tai_khoan = jwt_payload.get('tai_khoan', {}).get('ma_tai_khoan')
   ```
2. **Flask-JWT-Extended trực tiếp** (`@jwt_required()`, `get_jwt()`) — dùng ở một số route xử lý
   token ngay trong service Flask (không qua gateway).

→ Khi mang mẫu này sang dự án khác: **chọn 1 trong 2 cách** làm chuẩn thống nhất, tránh trộn lẫn
như hiện tại (dễ gây nhầm lẫn "route này có auth hay không").

## 7. Helpers (`app/helpers/`)

Chỉ chứa hàm thuần túy, tái sử dụng nhiều domain, **không phụ thuộc vào 1 model/service cụ thể**:

| File | Vai trò |
|---|---|
| `ApiResponseHelper.py` | Chuẩn hoá response JSON (success/error) |
| `JWTHelper.py` | `setup_jwt(app)` — đăng ký JWTManager + custom error callbacks |
| `logger.py` | `setup_logger()` — logger dùng chung, cấu hình 1 lần |
| `driveHelper.py` | Xác thực & upload file Google Drive |
| `checkFile.py` | Validate tên file |
| `taoFCM.py` | Tạo bản ghi thông báo FCM chờ gửi (queue) |
| `parseDateTimeHelper.py` | Parse/format ngày giờ dùng chung |
| `kafkaHelper.py` | Producer Kafka (hiện đang comment, để dành mở rộng) |

Nguyên tắc: nếu 1 hàm cần biết về `Model` cụ thể hoặc business rule → nó thuộc `services/`, không
phải `helpers/`.

## 8. Background jobs

### 8.1. Scheduler (APScheduler) — `app/scheduler/`

Mỗi file scheduler theo khuôn:

```python
def <logic_function>():          # hàm xử lý nghiệp vụ thuần (query DB, update...)
    ...

def run_<job>(app):               # bọc app_context vì job chạy ngoài request Flask
    with app.app_context():
        <logic_function>()

def start_xxx_scheduler(app):     # được gọi 1 lần từ run.py
    scheduler = BackgroundScheduler()
    scheduler.add_job(func=lambda: run_<job>(app), trigger=CronTrigger(...), id="job_id")
    scheduler.start()
```

`run.py` import và gọi từng `start_xxx_scheduler(app)`, chỉ khi
`os.environ.get('WERKZEUG_RUN_MAIN') != 'true'` để tránh chạy trùng job khi Flask debug reloader
spawn tiến trình con.

### 8.2. Redis pub/sub — `app/redis/subcriber.py`

Một thread nền (`Thread(..., daemon=True)`) subscribe 1 channel Redis, nhận message JSON, rồi gọi
thẳng vào DB (qua `app.app_context()`) để đồng bộ dữ liệu — dùng khi có hệ thống khác (vd hệ thống
ODP) cần đẩy thay đổi ngược vào DB của service này theo thời gian thực mà không cần expose thêm API.

## 9. Testing

Codebase hiện tại **chưa có thư mục `tests/` nào** — chưa có unit test/integration test. Khi mang
mẫu này sang dự án mới, nên bổ sung ngay từ đầu thay vì để trống như hiện tại:

- Cấu trúc gợi ý: `tests/` ở root, mirror theo `app/services/` và `app/routes/` (`tests/services/test_vienChuc.py`,
  `tests/routes/test_vienChuc.py`...).
- Ưu tiên test tầng **service** trước (business logic thuần, dễ test, không cần dựng HTTP) bằng
  `pytest` + fixture tạo `app` qua `create_app()` với DB test riêng (SQLite in-memory hoặc MySQL test
  container) — tránh đụng vào DB thật.
- Test route (nếu có) dùng `app.test_client()`, chỉ cần assert đúng `status_code` và cấu trúc
  response chuẩn (`status`, `data`/`message`) vì response đã được chuẩn hoá qua `apiHelper`.

## 10. Deployment (Docker)

Dự án đóng gói bằng `Dockerfile` + `docker-compose.yaml`, tách cấu hình môi trường qua nhiều file
`.env`:

- `.env` — môi trường development (đọc bởi `config.py` qua `load_dotenv()`).
- `.env.prod` — biến môi trường production, **không commit dạng plaintext** trong dự án thật (ở đây
  đã thấy có bản mã hoá `.env.prod.gpg` — tức là secret production phải giải mã (`gpg`) trước khi
  dùng, không đẩy thẳng file `.env.prod` không mã hoá lên remote).
- `Config.ENVIRONMENT` (`development`/`production`) được dùng để rẽ nhánh cấu hình runtime, ví dụ
  chọn host Redis khác nhau (xem `app/extensions.py`, `app/redis/subcriber.py`).

Khi mang sang dự án mới: giữ nguyên nguyên tắc "1 file `.env` per môi trường, secret production mã
hoá trước khi lưu trong repo", và mọi rẽ nhánh theo môi trường chỉ dựa vào `Config.ENVIRONMENT`,
không rải `if os.getenv(...)` rải rác trong code nghiệp vụ.

## 11. Sơ đồ gọi lẫn nhau giữa các tầng

```
run.py
  └─ app/__init__.py (create_app)
       └─ register_blueprint  →  app/routes/<domain>.py
                                     └─ import app/services/<domain>.py
                                            ├─ import app/models/<domain>.py  (Model.query, db.session)
                                            ├─ import app/models (db, Model khác — query join)
                                            ├─ có thể import app/services/<domain_khac>.py (tái dùng logic)
                                            └─ có thể import app/helpers/*.py (format, validate, gửi FCM...)
```

Quy tắc bất biến (một chiều, không có vòng lặp import):

```
routes  →  services  →  models
routes  →  helpers
services → helpers
services → services (cùng cấp, không vòng lặp)
```

`routes` **không bao giờ** được `services`/`models` import ngược lại. `models` **không** import
`services`/`routes`.

## 12. Checklist: thêm 1 module/domain mới

1. **Model**: tạo `app/models/<Ten>.py` (hoặc trong thư mục nhóm nếu thuộc domain lớn) → định nghĩa
   class kế thừa `db.Model`, có `to_dict()`.
2. Thêm dòng `from .<Ten> import <Ten>` vào `app/models/__init__.py`.
3. **Service**: tạo `app/services/<ten>.py`, viết các hàm `get_...`, `create_...`, `update_...`,
   `delete_...` — chỉ raise `ValueError` (lỗi input) hoặc `Exception` (lỗi hệ thống), luôn
   `commit`/`rollback` quanh thao tác ghi.
4. **Route**: tạo `app/routes/<ten>.py`, khởi tạo `Blueprint`, mỗi endpoint gọi 1 hàm service, format
   response bằng `apiHelper`, bắt lỗi theo đúng thứ tự `ValueError` → `Exception`.
5. Đăng ký blueprint trong `app/__init__.py`: import + `app.register_blueprint(xxx_bp, url_prefix='/api/v1/...')`.
6. (Nếu cần job nền) tạo `app/scheduler/<ten>_scheduler.py` theo khuôn ở mục 8.1, gọi
   `start_xxx_scheduler(app)` từ `run.py`.

## 13. Những điểm nên tránh khi mang mẫu này sang dự án mới

Ghi nhận từ chính codebase hiện tại — để không lặp lại khi bắt đầu dự án mới:

- **Không nhét business logic + đọc/ghi file trực tiếp vào route** (`app/routes/health.py` hiện có
  cả trăm dòng xử lý JSON file, upload Drive... ngay trong route thay vì tách sang `services/`).
  Toàn bộ logic nên nằm trong service, kể cả logic "phụ" như thao tác file.
- **Không build câu SQL bằng f-string nối trực tiếp giá trị** (thấy trong
  `app/scheduler/event_scheduler.py`, biến `today`/`phong` được nối thẳng vào SQL) — nguy cơ SQL
  injection nếu giá trị có nguồn gốc từ input người dùng. Luôn dùng parameter binding
  (`text("...").bindparams(...)` hoặc ORM filter).
- **Thống nhất 1 cơ chế auth** cho toàn bộ API (chọn giữa "JWT qua gateway header" hoặc
  `flask_jwt_extended` trực tiếp), tránh trộn lẫn 2 kiểu như hiện tại.
- **Không giữ code Kafka producer ở dạng comment nguyên khối** trong helper — nếu chưa dùng, xoá hẳn
  hoặc để ở nhánh riêng, tránh gây hiểu nhầm là tính năng đang hoạt động.
- **Không khai báo dependency/import rồi không dùng thật**: `flask_swagger_ui` được import trong
  `app/__init__.py` nhưng không có blueprint swagger nào được `register_blueprint`. Ở dự án mới: nếu
  chọn expose Swagger UI thì đăng ký blueprint thật, nếu không dùng thì xoá import — tránh để code
  gợi ý sai về tính năng đang hoạt động.

## 14. Tóm tắt nhanh (mang đi dự án khác)

- 3 tầng cố định: `models/` (SQLAlchemy + `to_dict()`) → `services/` (hàm thuần, business logic,
  raise `ValueError`/`Exception`) → `routes/` (Blueprint mỏng, chỉ parse request/format response).
- 1 file `app/models/__init__.py` giữ `db` và re-export toàn bộ model.
- 1 file `config.py` giữ toàn bộ `os.getenv`.
- 1 `apiHelper` chuẩn hoá mọi response.
- `app/__init__.py::create_app()` là nơi duy nhất set config + đăng ký extension + đăng ký blueprint.
- Background job (scheduler/pubsub) tách hẳn khỏi luồng request, khởi động từ `run.py`, luôn bọc
  `app.app_context()`.
