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

Bước `02b_collect_overture.py` lấy Places theo release STAC `2026-12-16.0`, ghi `data/raw/overture/hue_places_raw.json` và `overture_manifest.json` (release, bbox, ngưỡng confidence, số bản ghi, SHA-256). Chuẩn hóa kiểm tra manifest trước khi dùng snapshot. `basic_category=other` có thể bao gồm nhiều dạng địa điểm; snapshot đầu không phải danh mục POI đầy đủ. Overture place `923bc9cb-6b0e-446b-97cd-40ea7fb1dda9` (“Hue Imperial City (the Citadel)”) bị loại khi cách mốc Đại Nội lưu trong `backend/app/services/tourism.py` (107.578127, 16.468973) quá 10 km; tọa độ snapshot là 107.072735, 16.396959. Nhà Hàng Thủy Tiên được bổ sung từ [listing Tripmap](https://tripmap.vn/restaurant-nha_hang_thuy_tien-bbf7ab6a-phuong_kim_tra.html), đọc 30/12/2026; JSON-LD có tọa độ; chưa xác minh tại thực địa. Overture ghi license label `other`; xem [attribution](https://docs.overturemaps.org/attribution/) và [Places STAC collection](https://stac.overturemaps.org/2026-12-16.0/places/place/collection.json) để kiểm tra điều khoản theo dataset.

- **Chuẩn hóa tiếng Việt**: Áp dụng Unicode `NFC` (`unicodedata.normalize("NFC", ...)`), loại bỏ khoảng trắng thừa.
- **Hệ tọa độ & Hình học**: Chuẩn hóa toàn bộ dữ liệu về **WGS84 (`EPSG:4326`)**; kiểm tra và tự động sửa geometry không hợp lệ bằng `shapely.validation.make_valid()`.
- **Cắt chính xác theo ranh giới tỉnh (Clipping)**: Toàn bộ đường giao thông, POI và doanh nghiệp được cắt/lọc chặt bằng Polygon chính thức của Thành phố Huế năm 2025 theo hình học nguồn. Một ghim trong ranh giới vẫn có thể sai địa chỉ.
- **Tính toán độ dài trắc địa**: Chiều dài từng tuyến đường tính trên ellipsoid WGS84 bằng `pyproj.Geod(ellps="WGS84")`.
- **Phân loại chuẩn**:
  - 7 cấp đường giao thông (`expressway`, `national`, `provincial`, `main`, `residential`, `internal`, `alley` — nhận diện cả "Kiệt" đặc trưng của Huế!).
  - 11 nhóm POI phục vụ nghiên cứu thị trường.
  - 13 nhóm ngành nghề doanh nghiệp.
- **Loại trùng lặp (Deduplication)**: POI loại trùng ID trước; sau đó so tên chuẩn hóa, category và subcategory trong bán kính 60 m, thu hẹp tối đa 35 m cho cặp OSM–OSM và 10 m nếu tên chỉ khác dấu (trừ khi địa chỉ khớp). Doanh nghiệp dùng bán kính 40 m. Khoảng cách tính trên UTM Zone 48N (`EPSG:32648`).
- Khóa nhận diện OSM dùng cặp `(osm_type, osm_id)`. Nếu một đối tượng xuất hiện ở cả lớp POI và Doanh nghiệp, các lớp chuyên đề vẫn giữ bản ghi riêng; phép tính Market Potential loại bản ghi company trùng POI khỏi thành phần hoạt động kinh doanh để không cộng hai lần.

### Bước 3 — Geocode & Verify (`pipeline/04_geocode_companies.py`)
- Xây dựng lớp `CachedGeocoder` lưu kết quả bền vững tại `data/raw/geocode_cache.json` để tránh gọi lặp API.
- Nạp biến môi trường từ `.env` ở thư mục gốc (không ghi đè biến đã có trong process).
- Thứ tự provider: **WeMap Geocoding API v2** khi có `WEMAP_API_KEY`, sau đó **Photon**, rồi **OSM Nominatim**. Báo cáo ghi số lượt gọi/kết quả của provider thực sự dùng; không suy ra provider từ việc có API key.
- Mọi request được giới hạn bằng bounding box Huế (`HUE_BBOX`); kết quả ngoài bbox bị loại và thử provider tiếp theo. Nominatim tuân thủ rate limit 1.15 giây/request và `User-Agent` hợp lệ.
- Cache/report dùng đường dẫn tương đối `data/raw/geocode_cache.json`, không ghi đường dẫn tuyệt đối của máy chạy.
- Kiểm tra mọi tọa độ kết quả có nằm trong địa giới Thành phố Huế (`province_geom.contains(pt)`) và ghi nhận mức độ chính xác (`high`, `medium`, `out_of_bounds`, `failed`).

### Bước 4 — Spatial Join & Validate (`pipeline/05_spatial_join_validate.py`)
- Thực hiện **Spatial Join (`geopandas.sjoin`, predicate `within` + nearest fallback ≤ 150m cho điểm sát biên)** để gán `ward_code` và `ward_name`. Với điểm nằm trong khoảng trống giữa các đa giác, xã/phường gần nhất chỉ là ước tính.
- Tính giao cắt đường giao thông với từng xã/phường (trên UTM 48N) để tính `road_length_km` và `road_density_km_per_km2`.
- Tổng hợp các chỉ số mật độ kinh doanh theo xã/phường (`companies_per_km2`, `companies_per_1k_pop`, `pois_per_1k_pop`).
- Gắn cờ `poi_data_sufficient` theo ngưỡng 5 POI/xã/phường. Dữ liệu hiện có bản ghi tại 40/40 xã/phường nhưng Xã Long Quảng có 3 POI; độ phủ này không đồng nghĩa danh mục đầy đủ. Xem số giao nhau giữa các lớp tại `cross_layer_osm_entities` trong báo cáo.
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


## Kiểm tra địa điểm

- Kiểm tra tọa độ theo tên đường OSM khi nhận dạng được địa chỉ có số nhà và tuyến trùng tên. Tạm loại điểm cách mọi đoạn cùng tên trên 500 m. Ngưỡng này dùng để phát hiện mâu thuẫn lớn. Nó không xác nhận số nhà, phía đường hay lối vào kiệt. Địa chỉ thiếu, viết khác hoặc không có tuyến đối chiếu vẫn có thể được giữ.
- Tách các ghim cùng tên và địa chỉ có số nhưng lệch nhau trên 60 m. Ưu tiên ghim OSM nếu chỉ có một ghim OSM phù hợp trong nhóm. Khi chưa phân biệt được các ghim, tạm loại cả nhóm. Giữ các địa chỉ chi nhánh khác nhau. Dữ liệu thô được bảo toàn để rà lại.
- Kiểm tra tên và ngành trên các bản ghi Overture. Các tên có dấu hiệu rõ thuộc ngành khác được tách khỏi nhóm đang đếm. Cơ sở bị gán sai ngành hoặc đã đóng cửa vẫn có thể tồn tại trong dữ liệu. Khảo sát thực địa trước khi quyết định thuê.
- Ngày 30/12/2026, đối chiếu ghi nhận **Ốc Cay** tại số 3 kiệt 38 Hồ Đắc Di theo [ShopeeFood](https://shopeefood.vn/hue/oc-cay-ho-dac-di), [Foody](https://www.foody.vn/hue/oc-cay-ho-dac-di) và số điện thoại trùng trên [Tripi](https://www.tripi.vn/blog/vi/doi-song/7-quan-an-tuyet-voi-tren-duong-ho-dac-di-tp-hue-thua-thien-hue-tripi). Địa chỉ nguồn chỉ ghi 38 Hồ Đắc Di. Giữ ghim gốc ở mức gần đúng. [KING Laptop](https://huetoplist.vn/top-11-dia-chi-ve-sinh-may-tinh-o-hue-lam-sach-nhanh-ky-cang/) thuộc nhóm thiết bị máy tính.
- Các kiểm tra toàn vẹn chỉ đo những điều kiện được liệt kê trong `integrity_checks`. Điểm đạt không xác nhận tình trạng hoạt động hoặc độ chính xác của từng cửa hàng.

## Lưới dân số Huế

Dùng [WorldPop Việt Nam năm 2025](https://hub.worldpop.org/geodata/summary?id=75407), bản constrained R2025A v1 của Bondarenko và cộng sự, WorldPop, Đại học Southampton. [DOI 10.5258/SOTON/WP00839](https://hub.worldpop.org/doi/10.5258/SOTON/WP00839). Ghi công tác giả và dẫn [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) khi sử dụng. Kiểm tra điều kiện riêng của dữ liệu nguồn trước khi phân phối.

Tệp lưới đã xử lý nằm trong `data/processed/population_grid.npz`. Chỉ cần cài thêm rasterio nếu tạo lại lưới. Sau khi chạy bước 05 và tải GeoTIFF từ trang nguồn, chạy ở thư mục dự án.

```bash
python -m pip install rasterio
python pipeline/05b_population_grid.py --raster /path/to/vnm_pop_2025_CN_100m_R2025A_v1.tif
```

Tệp GeoTIFF đã dùng có SHA-256 `21f403884d5a2d3a0961f75ef66dea51c43fcc9e2e99d4e43cbcceafd6774540`. Dữ liệu đầu vào ở EPSG:4326, độ phân giải 3 giây cung, xấp xỉ 100 m. Bước 05b lấy tâm ô có dân số dương nằm trong mỗi xã/phường, bỏ tâm đúng ranh giới, chiếu sang EPSG:32648 rồi hiệu chỉnh trọng số sao cho tổng từng đơn vị bằng dân số năm 2025 trong `wards.geojson`. Cần tạo lại lưới khi thay ranh giới hoặc số dân.

Khảo sát và so sánh cộng trọng số của các tâm ô trong vùng. Kết quả nhạy với ranh giới vùng nhỏ và không phản ánh lượt khách qua lại. Khi thiếu lưới tương thích, ứng dụng ước tính theo tỷ lệ diện tích giao với từng xã/phường và ghi rõ phương pháp.
