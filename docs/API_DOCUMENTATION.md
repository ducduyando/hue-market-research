# Tài liệu REST API — Huế Market Research GIS

- **Base URL (Local):** `http://localhost:8000`
- **Swagger UI tương tác:** `http://localhost:8000/docs`
- **ReDoc:** `http://localhost:8000/redoc`
- **Response Header hiệu năng:** Mọi phản hồi đều kèm `X-Process-Time-Ms` ghi nhận thời gian xử lý thực tế (ms).
- **Nén truyền tải:** API và static assets hỗ trợ `gzip` khi request gửi `Accept-Encoding: gzip`; gzip không đổi dữ liệu JSON sau khi giải nén.

---

## 1. Hệ thống & Kiểm định dữ liệu

| Method | Endpoint | Mô tả |
|---|---|---|
| `GET` | `/api/health` | Kiểm tra trạng thái API, storage engine đang dùng (`PostGIS` hoặc `Local STRtree`) và tổng số bản ghi 6 lớp. |
| `GET` | `/api/metadata/filters` | Lấy danh sách giá trị bộ lọc: 40 xã/phường, danh mục POI, ngành nghề doanh nghiệp, 7 cấp đường. |
| `GET` | `/api/data-quality` | Trả về báo cáo kiểm định nguồn & chất lượng dữ liệu (`data_quality_report.json`). |

---

## 2. API 6 Lớp dữ liệu GIS

### `GET /api/province` (Layer 1)
Trả về GeoJSON `FeatureCollection` ranh giới hành chính Thành phố Huế năm 2025 (`province_code = "46"`, diện tích, dân số, bbox, centroid).

### `GET /api/wards` (Layer 2)
Trả về GeoJSON `FeatureCollection` toàn bộ 40 xã/phường mới (21 phường, 19 xã) theo Nghị quyết 1675/NQ-UBTVQH15.
- Geometry hiển thị được đơn giản hóa ở hệ mét với tolerance `5 m`, giữ topology hợp lệ; geometry gốc vẫn dùng cho các phép tính không gian.
- **Query params:**
  - `unit_type` *(optional)*: `Phường` hoặc `Xã`
  - `search` *(optional)*: tìm theo tên (không phân biệt dấu)
  - `bbox` *(optional)*: `minLon,minLat,maxLon,maxLat`
  - `include_geometry` *(default `true`)*

### `GET /api/wards/{ward_code}`
Trả về chi tiết GeoJSON Feature của 1 xã/phường cụ thể. Trả về `404` nếu mã không tồn tại.

### `GET /api/roads` (Layer 3)
Trả về GeoJSON `FeatureCollection` hệ thống đường giao thông, hỗ trợ spatial index theo `bbox` và tối ưu theo mức `zoom`.
- **Query params:**
  - `road_class` *(optional)*: danh sách cấp đường cách nhau dấu phẩy (`expressway,national,provincial,main,residential,internal,alley`)
  - `bbox` *(optional)*: `minLon,minLat,maxLon,maxLat` (trả về `400` nếu sai định dạng)
  - `zoom` *(optional, 0–22)*: tự động ưu tiên đường cấp lớn khi zoom xa
  - `page` *(default 1)*, `page_size` *(default 5000, max 20000)*

### `GET /api/pois` (Layer 4)
Trả về GeoJSON `FeatureCollection` Points of Interest đã spatial-join với 40 xã/phường mới.
- **Query params:** `ward_code`, `category` (cách nhau dấu phẩy), `search`, `bbox`, `page`, `page_size`.

### `GET /api/population` (Layer 5)
Trả về bảng phân bố dân số chính thức năm 2025 của 40 xã/phường cùng ngưỡng chia màu Choropleth (`choropleth_breaks`).
- **Query params:** `sort_by` (`population|density|area_km2|name`), `order` (`desc|asc`), `unit_type`, `ward_code`.

### `GET /api/companies` (Layer 6)
Trả về GeoJSON `FeatureCollection` doanh nghiệp & cơ sở kinh doanh tại Thành phố Huế.
- **Query params:** `ward_code`, `industry` (cách nhau dấu phẩy), `search`, `bbox`, `page`, `page_size`.

---

## 3. API Thống kê & Tìm kiếm

### `GET /api/statistics`
Trả về KPI toàn Thành phố Huế + dữ liệu vẽ biểu đồ (Top 10 xã/phường đông dân, phân bố dân số, POI theo danh mục, doanh nghiệp theo ngành nghề, doanh nghiệp theo xã/phường, đường theo cấp).

### `GET /api/statistics/wards/{ward_code}`
Trả về KPI, thứ hạng (`/40`) và dữ liệu biểu đồ chi tiết khi người dùng chọn 1 xã/phường trên bản đồ.

### `GET /api/search?q={keyword}&limit=20`
Tìm kiếm hợp nhất không phân biệt dấu tiếng Việt trên cả 3 thực thể: **Xã/phường**, **POI** và **Doanh nghiệp**.
Tên gọi khác “Đại Nội” trả về POI có tên chính thức “Hoàng Thành Huế”. Kết quả được xen kẽ theo loại để POI không chiếm hết giới hạn khi doanh nghiệp cũng khớp.

---

## 4. API Phân tích Thị trường (Market Research)

### `GET /api/analysis/business-concentration`
Thống kê mật độ tập trung kinh doanh theo 40 xã/phường: `companies_per_km2`, `companies_per_1k_pop`, `pois_per_1k_pop`.

### `GET /api/analysis/competitors?business_type=cafe&ward_code=`
Phân tích đối thủ cạnh tranh theo loại hình kinh doanh (`cafe`, `restaurant`, `convenience`, `pharmacy`, `hotel`, `bank`, `education` hoặc từ khóa bất kỳ). Trả về GeoJSON đối thủ và bảng so sánh mật độ cạnh tranh 40 xã/phường.

### `GET /api/analysis/radius?lat=16.4674&lon=107.5905&radius_m=1000&business_type=cafe`
Khảo sát thị trường theo bán kính địa lý đường chim bay (buffer chuẩn mét trên UTM Zone 48N `EPSG:32648`). Trả về:
- `buffer_geojson`: hình tròn khảo sát.
- `distance_type` & `distance_note`: phân biệt rõ bán kính đường chim bay với khoảng cách di chuyển theo mạng lưới đường.
- `estimated_population`: dân số ước tính theo nội suy diện tích giao cắt (Areal Interpolation) cùng ghi chú phương pháp.
- `poi_count`, `company_count`, `poi_by_category`, `competitor_count`, danh sách đối thủ gần nhất kèm khoảng cách (m).
- Giao diện so sánh vị trí gọi endpoint này riêng cho từng điểm (2–3 điểm, cùng bán kính/ngành), đặt các chỉ số cạnh nhau và dùng hộp thoại in của trình duyệt để lưu PDF. Dân số là ước tính nội suy, POI/đối thủ phụ thuộc snapshot dữ liệu; không xem là kiểm kê đầy đủ.

### `GET /api/analysis/market-potential`
Tính **Market Potential Score (0–100)** theo mô hình đa tiêu chí chuẩn hóa `log1p + Min-Max` với trọng số tùy chỉnh:
- **Query params:** `business_type`, `w_pop_density`, `w_poi_density`, `w_low_competition`, `w_road_access`, `w_business_activity`.
- Trả về `rankings` (40 xã/phường), `methodology` ghi công thức, giả định, ngưỡng POI và giới hạn heuristic. Endpoint không gửi GeoJSON geometry; client ghép ranking theo `ward_code` với geometry đã tải từ `/api/wards`.
- Mỗi ranking có `data_status` / `poi_data_sufficient`. Dưới 5 POI được gắn cờ **“thiếu dữ liệu”**; thành phần điểm cạnh tranh được đặt trung tính ở 50, không coi ít POI là bằng chứng cạnh tranh thấp.
- `unique_company_count` và thành phần `business_activity` loại thực thể trùng POI theo khóa `(osm_type, osm_id)`. Hai lớp hiển thị vẫn được giữ riêng.
- `sensitivity_analysis` gồm baseline Top 10 và 10 kịch bản: lần lượt tăng/giảm ±20% từng trọng số, giữ các trọng số còn lại rồi chuẩn hóa tổng về 1. Mỗi kịch bản trả số xã giữ lại trong Top 10, xã vào/ra và thứ hạng thay đổi.
- Đây là phân tích độ nhạy của một heuristic, không phải khoảng tin cậy hay kiểm định dự báo; kết quả còn phụ thuộc snapshot OSM và ngưỡng dữ liệu POI.
