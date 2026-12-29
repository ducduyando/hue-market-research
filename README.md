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
- **5 chế độ phân tích Market Research & Hỗ trợ quyết định đầu tư**:
  - **Gợi ý mở quán (màn hình mặc định):** Đánh giá tiềm năng 40 xã/phường (`log1p + Min-Max`, gắn cờ xã dưới 5 POI, phân tích độ nhạy Top 10 ±20%) cho **9 mô hình** (*Quán cà phê & Trà sữa, Quán đặc sản Huế, Nhà hàng & Quán ăn, Homestay & Lưu trú nhỏ, Khách sạn, Siêu thị/Tiện lợi, Nhà thuốc, Ngân hàng, Giáo dục*), kết hợp **lọc theo Ngân sách dự kiến** (`Dưới 300tr / 300–800tr / Trên 800tr`), khung mặt bằng tham khảo và thẻ **Top 3 khu vực nên khảo sát trước**.
  - **Du lịch Huế 2025 → 2026 & Lưu lượng chi tiêu:** Bản đồ nhiệt sức mua du lịch, điểm di sản nổi bật, mô phỏng theo **Khung giờ** (`Cả ngày / Ngày / Đêm`), **Mùa** (`Cả năm / Lễ hội / Mùa mưa T9–T12`), chỉnh giả định chi tiêu/khách & tỷ lệ quốc tế, **3 cực tăng trưởng du lịch Huế** và **Điểm nóng & Vùng đáng khảo sát**.
  - **Phân tích đối thủ cạnh tranh:** Chấm trực tiếp đối thủ theo ngành (đã tách trùng lớp OSM giữa POI và Doanh nghiệp, không trộn `fast_food` vào cà phê, đếm đủ homestay gắn tag `hotel`), xếp mức cạnh tranh theo từng xã/phường.
  - **Khảo sát vị trí theo bán kính (`500m / 1km / 2km / 5km`) & Hòa vốn – Gồng mùa mưa:** Tính dân số ước tính trên hệ quy chiếu UTM Zone 48N (`EPSG:32648`), sức mua du lịch/dân cư quanh điểm, 3 mốc di sản gần nhất và **mô phỏng tài chính chỉnh số trực tiếp** (Hòa vốn mỗi ngày/% phòng, Thu hồi vốn setup, Dòng tiền Cao điểm T1–T8 vs Mùa mưa T9–T12, Quỹ dự phòng mùa mưa & Tổng vốn mở).
  - **So sánh 2–3 vị trí & Xuất PDF:** Đặt 2–3 điểm A/B/C song song theo 3 nhóm chỉ số (**Thị trường · Du lịch · Tài chính**), giữ nguyên các giả định tài chính đã chỉnh, tự động tóm tắt đánh đổi và xuất báo cáo PDF sạch qua hộp thoại in trình duyệt.
  - **Tổng quan & Bảng 40 xã/phường:** KPI nhân khẩu học, mức độ tập trung kinh doanh (`DN/km²`, `POI/1.000 dân`), biểu đồ ngang không trùng chữ, bảng xếp hạng 40 ĐVHC mới (2025) và báo cáo chất lượng dữ liệu (`10/10 đạt`).
- **Tìm kiếm gộp & Dashboard đồng bộ:** Tìm xã/phường, POI, doanh nghiệp và bí danh (VD: *Đại Nội*) trên 1 ô tìm kiếm; bấm bất kỳ xã/phường nào trên bản đồ để cập nhật KPI, thứ hạng (`/40`) và thông tin sáp nhập 2025.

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
└── docs/                     # Tài liệu hướng dẫn sử dụng, kiến trúc, pipeline, API, kiểm thử, demo
    ├── HUONG_DAN_SU_DUNG.md  # Hướng dẫn cài đặt, chạy web & thao tác từng chức năng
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
Bộ dữ liệu sạch 6 lớp đã có sẵn trong `data/processed/`.

**1. Tạo môi trường ảo Python `.venv` và cài thư viện Backend:**
```powershell
# Windows (PowerShell)
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```
```bash
# macOS / Linux
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
```
*(Tùy chọn — nếu muốn chạy lại toàn bộ Data Pipeline từ đầu: cài thêm `osmium` rồi chạy `python pipeline/run_all.py`.)*

**2. Khởi chạy Backend FastAPI (cổng `8000`):**
```powershell
# Windows (PowerShell)
cd backend
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```
```bash
# macOS / Linux
source .venv/bin/activate
cd backend
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

**3. Khởi chạy Frontend React + WeMap SDK (cổng `5173` — mở terminal thứ 2):**
```bash
cd frontend
npm install
npm run dev
```

Truy cập ứng dụng tại **http://localhost:5173** và Swagger API Docs tại **http://127.0.0.1:8000/docs**.

> **Mẹo chạy nhanh 1 lệnh trên Windows PowerShell** (tại thư mục gốc dự án):
> ```powershell
> Start-Process powershell -ArgumentList '-NoExit','-Command','cd backend; ..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000'; Start-Process powershell -ArgumentList '-NoExit','-Command','cd frontend; npm run dev'
> ```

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

## 4. Hướng dẫn thao tác nhanh các chức năng

> Xem bản hướng dẫn từng bước đầy đủ (kèm kịch bản demo 3 phút & xử lý lỗi thường gặp) tại **[docs/HUONG_DAN_SU_DUNG.md](docs/HUONG_DAN_SU_DUNG.md)**.

| Khu vực / Chế độ | Thao tác chính |
|---|---|
| **Thanh đầu trang (Header)** | Gõ tên xã/phường, quán ăn, khách sạn hoặc bí danh (*Đại Nội*) để bay tới vị trí; đổi bản đồ nền (`WeMap Bright / Carto / Tối / Ảnh vệ tinh`); bấm logo `Huế GIS` để thu về toàn cảnh Huế. |
| **Lớp & Lọc** *(góc trên trái)* | Bật/tắt đủ **6 lớp GIS** (Dân số, POI, **29.234 tuyến đường gồm ngõ ngách/kiệt**, Doanh nghiệp, 40 xã/phường, ranh giới tỉnh); lọc theo xã/phường, nhóm POI và ngành nghề. |
| **① Gợi ý** *(mặc định)* | Chọn mô hình định mở (9 loại hình) → chọn **Ngân sách dự kiến** (`Dưới 300tr / 300–800tr / Trên 800tr`) → xem **Top 3 khu vực**, bấm **Xem đối thủ** hoặc **Khảo sát vị trí** trực tiếp. |
| **② Du lịch** | Đổi **Khung giờ** (`Cả ngày / Ngày / Đêm`) và **Mùa** (`Cả năm / Lễ hội / Mùa mưa T9–T12`), mở **Giả định** chỉnh chi tiêu/khách; bấm vào **3 cực tăng trưởng** hoặc **Điểm nóng** để bay bản đồ. |
| **③ Đối thủ** | Chọn loại hình kinh doanh để chấm đỏ toàn bộ đối thủ; tìm hoặc bấm từng xã/phường để lọc riêng; bấm chấm đỏ xem chi tiết. |
| **④ Khảo sát (Đo 1 điểm)** | Chọn bán kính (`500m / 1km / 2km / 5km`) → **bấm lên bản đồ** để xem sức mua & **Hòa vốn – Gồng mùa mưa** → bấm **`Chỉnh số`** sửa tiền thuê/vốn/giá đơn/số phòng cập nhật tức thì → bấm **`+ So sánh`**. |
| **④B So sánh 2–3 điểm & PDF** | Chuyển sang tab **So sánh 2–3 điểm** → bấm chọn 2–3 điểm A/B/C trên bản đồ → xem bảng 3 nhóm (**Thị trường · Du lịch · Tài chính**) & tóm tắt đánh đổi → bấm **`In / Lưu PDF`**. |
| **⑤ Tổng quan** | Xem KPI toàn Huế (hoặc bấm 1 phường/xã xem thông tin sáp nhập 2025), biểu đồ ngang, tab **Bảng 40 xã** và mục **Chất lượng dữ liệu (10/10 đạt)**. |

---

## 5. Chạy kiểm thử tự động

```powershell
# Backend (34 tests: API, Spatial Queries, Du lịch, Unit Economics & Pipeline):
cd backend
..\.venv\Scripts\python.exe -m pytest tests -v

# Frontend (24 tests + kiểm tra TypeScript & build production):
cd ..\frontend
npm test
npm run build
```

---

## 6. Tài liệu dự án chi tiết

- **[Hướng dẫn Cài đặt, Khởi chạy & Thao tác Chi tiết](docs/HUONG_DAN_SU_DUNG.md)**
- [Kiến trúc Hệ thống & Sơ đồ](docs/ARCHITECTURE.md)
- [Sơ đồ & Quy trình Data Pipeline](docs/DATA_PIPELINE.md)
- [Báo cáo Nguồn & Chất lượng Dữ liệu](docs/DATA_SOURCES_AND_QUALITY.md)
- [Tài liệu REST API](docs/API_DOCUMENTATION.md)
- [Báo cáo Kiểm thử & Hiệu năng](docs/TESTING_REPORT.md)
- [Kịch bản Demo Sản phẩm](docs/DEMO_SCRIPT.md)
