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
  - **Radar cơ hội** so sánh 6 ngành trên 40 xã/phường bằng điểm GIS. Gợi ý ưu tiên 3 khu vực khác nhau và đa dạng ngành. Mục **Ngành** cho phép xem riêng 9 loại hình và chỉnh trọng số.
  - **Du lịch** hiển thị [thống kê toàn thành phố năm 2025](https://hue.gov.vn/Trang-chu/Tin-%C4%91ieu-hanh-UBND-thanh-pho/tb/Thong-cao-bao-chi-ve-viec-cong-bo-10-noi-bat-cua-thanh-pho-Hue-Nam-2025-747077) và số điểm ăn uống, lưu trú, tham quan ghi nhận trên bản đồ. Chỉ số màu bằng số điểm của địa phương chia cho số điểm cao nhất trong 40 xã/phường, nhân 100.
  - **Phân tích đối thủ cạnh tranh:** Chấm trực tiếp đối thủ theo ngành (đã tách trùng lớp OSM giữa POI và Doanh nghiệp, không trộn `fast_food` vào cà phê, đếm đủ homestay gắn tag `hotel`), xếp mức cạnh tranh theo từng xã/phường.
  - **Khảo sát** ước tính dân số trong bán kính 500 m đến 5 km, đếm địa điểm, đối thủ và cho phép ghi nhận mặt bằng tại ghim.
  - **So sánh** đặt 2–3 vị trí cạnh nhau, kèm giá thuê do bạn nhập và ghi chú trong phiên. Chọn **In / Lưu PDF** để lưu báo cáo.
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
| **Thanh đầu trang (Header)** | Gõ tên xã/phường, quán ăn, khách sạn hoặc bí danh (*Đại Nội*) để bay tới vị trí; bấm logo `Huế GIS` để thu về toàn cảnh Huế. |
| **Lớp & Lọc** *(góc trên trái)* | Đổi bản đồ nền (`WeMap Bright / Carto / Tối / Ảnh vệ tinh` hoặc nền mở Esri/OSM); bật/tắt đủ **6 lớp GIS** (Dân số, POI, Doanh nghiệp, **29.234 tuyến đường gồm ngõ ngách/kiệt**, 40 xã/phường, ranh giới tỉnh); lọc theo xã/phường, nhóm POI và ngành nghề. |
| **① Radar** | 3 tab hợp nhất: **`Gợi ý`** (Top 3 khu vực & đa dạng ngành), **`Khu vực`** (so sánh ngành trong 1 phường), **`Ngành`** (9 loại hình + chỉnh trọng số). |
| **② Du lịch** | Hiển thị số liệu chính thức 2025 (`hue.gov.vn`: `>6,3 triệu lượt khách`, `>13.000 tỷ đồng`), điểm OSM thực tế, **11 điểm biểu tượng Huế**, Top 3 khu vực nổi bật và bảng tìm kiếm 40 xã/phường. |
| **③ Đối thủ** | Chọn loại hình kinh doanh để chấm đỏ toàn bộ đối thủ; tìm hoặc bấm từng xã/phường để lọc riêng; bấm chấm đỏ xem chi tiết. |
| **④ Khảo sát** | Chọn ngành và bán kính → bấm đúng vị trí trên bản đồ → điền khối **`Ghi chú mặt bằng`** (địa chỉ, diện tích, mặt tiền, giá thuê chủ nhà báo, đỗ xe, ngập lụt) → **`+ So sánh`**. Để trống nếu chưa biết giá, nhập `0` nếu miễn thuê. |
| **④B So sánh** | Mở **So sánh 2–3 điểm** → chọn các điểm trên bản đồ → **In / Lưu PDF**. |
| **⑤ Tổng quan** | Xem KPI toàn Huế (hoặc bấm 1 phường/xã xem thông tin sáp nhập 2025), biểu đồ ngang, tab **Bảng 40 xã** và mục **Chất lượng dữ liệu (10/10 đạt)**. |
| **Chi tiết địa điểm & Street View** | Phóng to (`zoom ≥ 12.5`) và bấm trực tiếp biểu tượng POI / Doanh nghiệp / Đối thủ / Điểm du lịch để mở thẻ **Street View 360°**, thông tin liên hệ, chuyển nhanh nền **Ảnh vệ tinh**, chỉ đường Google Maps hoặc lưu thêm URL ảnh thực tế (trên trình duyệt). |

---

### Đọc đúng số liệu

Điểm GIS chỉ dùng để chọn nơi khảo sát. Chưa có dữ liệu vận hành đủ tin cậy để suy ra vốn mở cửa hàng, sức mua, lợi nhuận hay thời gian hoàn vốn. API phân tích đã bỏ các dự báo này và các bộ tham số tài chính mặc định.

### Nguồn ảnh thực tế TP. Huế

9 ảnh minh họa trong `frontend/public/hue/` đều là ảnh thực tế TP. Huế từ Wikimedia Commons:
- `citadel.jpg` — Ngọ Môn ([Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Hu%E1%BA%BF_(2024)_-_Meridian_Gate_-_Ng%E1%BB%8D_M%C3%B4n_(Ho%C3%A0ng_th%C3%A0nh_Hu%E1%BA%BF)_-_img_02.jpg), Chainwit., [CC BY 4.0](https://creativecommons.org/licenses/by/4.0))
- `bridge.jpg` — Cầu Trường Tiền & Sông Hương ([Wikimedia Commons](https://commons.wikimedia.org/wiki/File:2024-07_C%E1%BA%A7u_Tr%C6%B0%E1%BB%9Dng_Ti%E1%BB%81n_-_Truong_Tien_Bridge_-_Hu%E1%BA%BF_-_img_09.jpg), Chainwit., [CC BY 4.0](https://creativecommons.org/licenses/by/4.0))
- `garden.jpg` — Lăng Tự Đức ([Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Hue_-_Tomb_of_Emperor_Tu_Duc_-_002.jpg), Nowic, [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0))
- `pagoda.jpg` — Chùa Thiên Mụ ([Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Hue_Vietnam_Thien-Mu-Temple-and-Pagoda-01.jpg), CEphoto, Uwe Aranas, [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0))
- `beach.jpg` — Vịnh Lăng Cô ([Wikimedia Commons](https://commons.wikimedia.org/wiki/File:L%C4%83ngC%C3%B4.jpg), Vincent Guth, [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0))
- `lagoon.jpg` — Phá Tam Giang ([Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Aerial_view_of_the_Tam_Giang_Lagoon.jpg), Christophe95, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0))
- `hills.jpg` — Đèo Hải Vân / Núi rừng Huế ([Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Haivan2.jpg), Viethavvh, [Public Domain](https://commons.wikimedia.org/wiki/Public_domain))
- `field.jpg` — Cầu ngói Thanh Toàn ([Wikimedia Commons](https://commons.wikimedia.org/wiki/File:C%E1%BA%A7u_ng%C3%B3i_Thanh_To%C3%A0n1.jpg), Lưu Ly, [Public Domain](https://commons.wikimedia.org/wiki/Public_domain))
- `town.jpg` — TP. Huế nhìn từ trên cao ([Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Th%C3%A0nh_ph%E1%BB%91_Hu%E1%BA%BF_nh%C3%ACn_t%E1%BB%AB_tr%C3%AAn_cao_(2).jpg), Lê Huy Hoàng Hải, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0))

Xem bảng chi tiết trong [docs/HUONG_DAN_SU_DUNG.md](docs/HUONG_DAN_SU_DUNG.md#6-nguồn-ảnh-thực-tế-tp-huế-wikimedia-commons).

## 5. Chạy kiểm thử tự động

```powershell
# Backend (38 tests)
cd backend
..\.venv\Scripts\python.exe -m pytest tests -v

# Frontend (32 tests), TypeScript và bản dựng production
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
