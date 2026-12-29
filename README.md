# Huế Market GIS — Hệ thống Nghiên cứu Thị trường & WebGIS (WeMap SDK)

Hệ thống **Market Research & Geographic Information System (WebGIS)** hoàn chỉnh cho **Thành phố Huế** — một trong 34 tỉnh, thành phố trực thuộc Trung ương của Việt Nam sau sắp xếp đơn vị hành chính năm 2025 (**40 đơn vị hành chính cấp xã: 21 phường, 19 xã** theo **Nghị quyết 1675/NQ-UBTVQH15**), tích hợp **WeMap GL JS SDK (`wemap-gl-js@0.0.4`)**, dữ liệu thực tế 6 lớp, Backend FastAPI và cơ sở dữ liệu không gian PostgreSQL + PostGIS (kèm chế độ Local R-tree STRtree chạy trực tiếp không cần Docker).

---

## 1. Tính năng nổi bật

- **6 lớp dữ liệu GIS thực tế (chuẩn hóa EPSG:4326, bật/tắt độc lập)**:
  1. **Địa giới hành chính cấp tỉnh** — Thành phố Huế 2025 (4.947,11 km², nguồn `sapnhap.bando.com.vn`).
  2. **Địa giới 40 xã/phường mới (2025)** — đầy đủ 21 phường, 19 xã, kèm lịch sử sáp nhập và địa chỉ trụ sở hành chính.
  3. **Hệ thống giao thông** — 7 cấp đường (Cao tốc, Quốc lộ, Tỉnh lộ, Đường chính, Đường dân sinh, Đường nội bộ, Ngõ/ngách – Kiệt), bật/tắt từng nhóm, tải tối ưu theo viewport bounding box.
  4. **Points of Interest (POI)** — 11 nhóm danh mục nghiên cứu thị trường, phân màu trực quan, hỗ trợ **Marker Clustering** trên WebGL, tìm kiếm & lọc theo danh mục/xã phường.
  5. **Phân bố dân số (Choropleth)** — 100% số liệu **chính thức** năm 2025 cho 40/40 xã/phường, chuyển đổi giữa *Tổng dân số* và *Mật độ dân số (người/km²)* kèm Legend và bảng xếp hạng.
  6. **Hệ thống doanh nghiệp** — phân loại 13 nhóm ngành nghề, clustering, lọc theo ngành/khu vực, kèm module Geocoding có bộ nhớ đệm (`WeMap Geocoding API v2` / `OSM Nominatim`) và kiểm định tọa độ nằm trong địa giới tỉnh.
- **5 nhóm phân tích Market Research chuyên sâu**:
  - **Phân tích nhân khẩu học** (Choropleth + Top 10 xã/phường + bảng xếp hạng 40 ĐVHC).
  - **Mức độ tập trung kinh doanh** (`DN/km²`, `DN/1.000 dân`, `POI/1.000 dân`).
  - **Phân tích đối thủ cạnh tranh** theo 7 loại hình kinh doanh (Quán cà phê, Nhà hàng, Cửa hàng tiện lợi, Nhà thuốc, Khách sạn, Ngân hàng, Giáo dục).
  - **Phân tích mặt bằng theo bán kính** (500m / 1km / 2km / 5km trên hệ quy chiếu UTM Zone 48N `EPSG:32648`, ước tính dân số nội suy diện tích, phân biệt rõ bán kính đường chim bay với khoảng cách mạng lưới đường).
  - **So sánh 2–3 vị trí** cạnh nhau theo dân số ước tính, đối thủ và POI; có thể in hoặc lưu báo cáo PDF qua hộp thoại trình duyệt.
  - **Đánh giá tiềm năng thị trường (Market Potential Score)** — mô hình đa tiêu chí `log1p + Min-Max`, gắn cờ xã có dưới 5 POI, không suy diễn dữ liệu thưa thành cạnh tranh thấp, và phân tích độ nhạy Top 10 khi từng trọng số đổi ±20%.
- **Dashboard tương tác đồng bộ**: Click bất kỳ xã/phường nào trên bản đồ để tự động cập nhật toàn bộ KPI, thứ hạng (`/40`) và biểu đồ Recharts ở thanh bên phải.

---

## 2. Cấu trúc thư mục

```text
hue-market-research/
├── .env.example              # Mẫu cấu hình biến môi trường (WeMap API Key, PostGIS URL)
├── docker-compose.yml        # Triển khai đầy đủ PostGIS 16 + FastAPI + Frontend Nginx
├── database/
│   └── schema.sql            # Schema PostgreSQL + PostGIS + GIST spatial indexes
├── pipeline/                 # Quy trình ETL tái thực hiện độc lập từng bước
│   ├── config.py
│   ├── 01_collect_boundaries.py
│   ├── 02_collect_osm.py
│   ├── 03_clean_normalize.py
│   ├── 04_geocode_companies.py
│   ├── 05_spatial_join_validate.py
│   ├── 06_load_postgis.py
│   └── run_all.py
├── data/
│   ├── raw/                  # Dữ liệu gốc chưa xử lý + geocode_cache.json
│   └── processed/            # Bộ dữ liệu GeoJSON/CSV sạch + data_quality_report.json
├── backend/                  # Python FastAPI REST API + Spatial Analytics + Pytest
│   ├── app/
│   └── tests/test_api.py
├── frontend/                 # React 19 + TypeScript + Vite + Tailwind + WeMap GL JS
│   └── src/
└── docs/                     # Tài liệu kiến trúc, pipeline, API, chất lượng dữ liệu, kiểm thử, demo
    ├── ARCHITECTURE.md
    ├── DATA_PIPELINE.md
    ├── DATA_SOURCES_AND_QUALITY.md
    ├── API_DOCUMENTATION.md
    ├── TESTING_REPORT.md
    └── DEMO_SCRIPT.md
```

---

## 3. Hướng dẫn cài đặt & khởi chạy

### Cấu hình biến môi trường (WeMap API Key)
```bash
cp .env.example .env
cp .env.example frontend/.env
```
- Nếu bạn đã có **WeMap Access Token** từ [wemap.asia](https://wemap.asia), điền vào `VITE_WEMAP_API_KEY` (frontend) và `WEMAP_API_KEY` (pipeline geocoder) để sử dụng trực tiếp các vector styles `wemap://osm-bright/style.json`, `wemap://carto/style.json`, `wemap://tomtom-night/style.json`.
- Nếu **chưa có API Key**, chỉ cần để trống — hệ thống vẫn khởi chạy đầy đủ trên **WeMap GL JS SDK (`wemap-gl-js@0.0.4`)** với bản đồ nền mở (Esri Light Gray / Esri Streets / OSM / Esri Satellite) mà không lỗi 401.

### Cách 1 — Chạy trực tiếp trên máy (không cần Docker)
Bộ dữ liệu sạch 6 lớp đã có sẵn trong `data/processed/`. Để chạy lại toàn bộ Data Pipeline từ đầu (tùy chọn):
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt osmium
python pipeline/run_all.py
```

Khởi chạy **Backend FastAPI** (cổng `8000`):
```bash
source .venv/bin/activate
cd backend
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Khởi chạy **Frontend React + WeMap SDK** (cổng `5173`):
```bash
cd frontend
npm install
npm run dev
```
Truy cập ứng dụng tại **http://localhost:5173** và Swagger API Docs tại **http://localhost:8000/docs**.

### Cách 2 — Chạy đầy đủ PostgreSQL + PostGIS qua Docker Compose
```bash
docker compose up -d postgis
# Nạp toàn bộ 6 lớp dữ liệu vào PostGIS (tạo GIST spatial indexes):
DATABASE_URL=postgresql://hue_gis:hue_gis_dev_password@localhost:5432/hue_market_research \
  .venv/bin/python pipeline/06_load_postgis.py

# Khởi chạy toàn bộ stack (PostGIS + FastAPI + Frontend):
docker compose up --build
```
Compose mặc định dùng cổng `5432`, `8000`, `5173`; nếu đang chạy ứng dụng khác, đặt `POSTGIS_HOST_PORT`, `BACKEND_HOST_PORT`, `FRONTEND_HOST_PORT` trong `.env`.

---

## 4. Chạy kiểm thử tự động

```bash
# Kiểm thử Backend API, Spatial Queries, score và pipeline:
.venv/bin/pytest backend/tests -v

# Kiểm thử frontend:
cd frontend
npm ci
npm test
npm run build
```

---

## 5. Tài liệu dự án chi tiết

- [Kiến trúc Hệ thống & Sơ đồ](docs/ARCHITECTURE.md)
- [Sơ đồ & Quy trình Data Pipeline](docs/DATA_PIPELINE.md)
- [Báo cáo Nguồn & Chất lượng Dữ liệu](docs/DATA_SOURCES_AND_QUALITY.md)
- [Tài liệu REST API](docs/API_DOCUMENTATION.md)
- [Báo cáo Kiểm thử & Hiệu năng](docs/TESTING_REPORT.md)
- [Kịch bản Demo Sản phẩm](docs/DEMO_SCRIPT.md)
