# Quy trình Data Pipeline (ETL)

## 1. Sơ đồ Data Pipeline

```mermaid
flowchart LR
    A["1. Collect\n01_collect_boundaries.py\n02_collect_osm.py"] --> B["2. Clean & Normalize\n03_clean_normalize.py"]
    B --> C["3. Geocode & Verify\n04_geocode_companies.py"]
    C --> D["4. Spatial Join & Validate\n05_spatial_join_validate.py"]
    D --> E["5. Store\nGeoJSON / CSV +\n06_load_postgis.py"]
    E --> F["6. Serve & Visualize\nFastAPI + WeMap SDK"]
```

## 2. Chi tiết từng bước xử lý

### Bước 1 — Collect (Thu thập dữ liệu gốc vào `data/raw/`)
- **`pipeline/01_collect_boundaries.py`**:
  - Tải ranh giới cấp tỉnh (`46_hue.geojson`) và danh sách 40 xã/phường mới năm 2025 từ `thanglequoc/vietnamese-provinces-database` (MIT).
  - Gọi trực tiếp endpoint chính thức `POST https://sapnhap.bando.com.vn/pread_json` cho từng `gisServerId` (`diaphanhanhchinhcapxa_2025.*`) để lấy geometry chuẩn, diện tích chính thức (`a07_dt`), dân số chính thức (`a08_ds`), lịch sử sáp nhập (`a05_truocsn`) và trụ sở hành chính (`a06_trungtamhc`).
  - Lưu dữ liệu gốc nguyên bản trong `data/raw/boundaries/`.
- **`pipeline/02_collect_osm.py`**:
  - Tải bộ trích xuất OpenStreetMap Việt Nam hằng ngày từ Geofabrik (`vietnam-latest.osm.pbf`, giấy phép ODbL 1.0).
  - Sử dụng `pyosmium` (C++ streaming parser) lọc nhanh theo bounding box sơ bộ của Thành phố Huế `(106.95, 15.95, 108.25, 16.80)` để trích xuất toàn bộ:
    - Hệ thống đường giao thông (`way[highway]`)
    - Points of Interest (`amenity`, `shop`, `tourism`, `leisure`, `historic`, `industrial`, `office=government`, `railway`)
    - Doanh nghiệp & cơ sở thương mại (`office`, `company`, `industrial`, `craft`, ngân hàng, khách sạn, nhà thuốc, siêu thị, các đơn vị có tên định danh công ty/chi nhánh/HTX/nhà máy).
  - Lưu dữ liệu thô riêng biệt tại `data/raw/osm/`.

### Bước 2 — Clean & Normalize (`pipeline/03_clean_normalize.py`)
- **Chuẩn hóa tiếng Việt**: Áp dụng Unicode `NFC` (`unicodedata.normalize("NFC", ...)`), loại bỏ khoảng trắng thừa.
- **Hệ tọa độ & Hình học**: Chuẩn hóa toàn bộ dữ liệu về **WGS84 (`EPSG:4326`)**; kiểm tra và tự động sửa geometry không hợp lệ bằng `shapely.validation.make_valid()`.
- **Cắt chính xác theo ranh giới tỉnh (Clipping)**: Toàn bộ đường giao thông, POI và doanh nghiệp được cắt/lọc chặt bằng Polygon chính thức của Thành phố Huế năm 2025 — loại bỏ 100% đối tượng rơi sang Quảng Trị, Đà Nẵng hoặc ngoài biển.
- **Tính toán độ dài trắc địa**: Chiều dài từng tuyến đường tính trên ellipsoid WGS84 bằng `pyproj.Geod(ellps="WGS84")`.
- **Phân loại chuẩn**:
  - 7 cấp đường giao thông (`expressway`, `national`, `provincial`, `main`, `residential`, `internal`, `alley` — nhận diện cả "Kiệt" đặc trưng của Huế!).
  - 11 nhóm POI phục vụ nghiên cứu thị trường.
  - 13 nhóm ngành nghề doanh nghiệp.
- **Loại trùng lặp (Deduplication)**: Loại trùng theo `osm_id` và trùng không gian + tên chuẩn hóa trong bán kính 35m–40m (tính trên hệ tọa độ phẳng UTM Zone 48N — `EPSG:32648`).
- Khóa nhận diện OSM dùng cặp `(osm_type, osm_id)`. Nếu một đối tượng xuất hiện ở cả lớp POI và Doanh nghiệp, các lớp chuyên đề vẫn giữ bản ghi riêng; phép tính Market Potential loại bản ghi company trùng POI khỏi thành phần hoạt động kinh doanh để không cộng hai lần.

### Bước 3 — Geocode & Verify (`pipeline/04_geocode_companies.py`)
- Xây dựng lớp `CachedGeocoder` lưu kết quả bền vững tại `data/raw/geocode_cache.json` để tránh gọi lặp API.
- Nạp biến môi trường từ `.env` ở thư mục gốc (không ghi đè biến đã có trong process).
- Thứ tự provider: **WeMap Geocoding API v2** khi có `WEMAP_API_KEY`, sau đó **Photon**, rồi **OSM Nominatim**. Báo cáo ghi số lượt gọi/kết quả của provider thực sự dùng; không suy ra provider từ việc có API key.
- Mọi request được giới hạn bằng bounding box Huế (`HUE_BBOX`); kết quả ngoài bbox bị loại và thử provider tiếp theo. Nominatim tuân thủ rate limit 1.15 giây/request và `User-Agent` hợp lệ.
- Cache/report dùng đường dẫn tương đối `data/raw/geocode_cache.json`, không ghi đường dẫn tuyệt đối của máy chạy.
- Kiểm tra mọi tọa độ kết quả có nằm trong địa giới Thành phố Huế (`province_geom.contains(pt)`) và ghi nhận mức độ chính xác (`high`, `medium`, `out_of_bounds`, `failed`).

### Bước 4 — Spatial Join & Validate (`pipeline/05_spatial_join_validate.py`)
- Thực hiện **Spatial Join (`geopandas.sjoin`, predicate `within` + nearest fallback ≤ 150m cho điểm sát biên)** để gán chính xác `ward_code` và `ward_name` (trong 40 xã/phường năm 2025) cho 100% POI và Doanh nghiệp.
- Tính giao cắt đường giao thông với từng xã/phường (trên UTM 48N) để tính `road_length_km` và `road_density_km_per_km2`.
- Tổng hợp các chỉ số mật độ kinh doanh theo xã/phường (`companies_per_km2`, `companies_per_1k_pop`, `pois_per_1k_pop`).
- Gắn cờ `poi_data_sufficient` theo ngưỡng vận hành 5 POI/xã; báo cáo số xã thiếu POI và số OSM giao nhau giữa hai lớp theo `(osm_type, osm_id)`.
- Chạy 10 kiểm định toàn vẹn tự động và xuất báo cáo `data/processed/data_quality_report.json`.

### Bước 5 — Store (`pipeline/06_load_postgis.py`)
- Xuất dữ liệu sạch dạng GeoJSON (`province.geojson`, `wards.geojson`, `roads.geojson`, `pois.geojson`, `companies.geojson`) và CSV (`population.csv`, `wards_summary.csv`, `pois.csv`, `companies.csv`).
- Khi có `DATABASE_URL`, tự động áp dụng `database/schema.sql`, nạp toàn bộ 6 bảng vào PostgreSQL + PostGIS và tạo chỉ mục không gian `GIST` + chỉ mục văn bản `pg_trgm`.
- Bảng `companies` lưu `osm_type`; schema bổ sung cột tương thích cho database cũ, còn loader suy ra loại từ ID OSM cũ nếu GeoJSON chưa có cột này.

## 3. Cách tái thực hiện toàn bộ Pipeline

```bash
# Chạy từng bước độc lập hoặc chạy toàn bộ:
python pipeline/run_all.py
```
