# Báo cáo Nguồn & Chất lượng Dữ liệu — Thành phố Huế (2025)

**Địa bàn nghiên cứu:** Thành phố Huế (mã hành chính `46`) — 1 trong 34 tỉnh, thành phố trực thuộc Trung ương sau sắp xếp đơn vị hành chính năm 2025 (**Nghị quyết 202/2025/QH15** và **Nghị quyết 1675/NQ-UBTVQH15**).
**Cập nhật tài liệu:** `2026-12-23`. **Mốc dữ liệu:** snapshot được tạo `2026-12-18T05:34:18Z` theo `data/processed/data_quality_report.json`; không thu thập lại OSM trong lần cập nhật tài liệu này. Các con số dưới đây mô tả snapshot đó, không phải dữ liệu live tại ngày cập nhật.

---

## 1. Bảng tổng hợp nguồn dữ liệu cho 6 Layer

| Layer | Tên lớp dữ liệu | URL nguồn chính | Phương pháp thu thập | Thời điểm thu thập (UTC) | Giấy phép | Bản ghi gốc (Raw) | Bản ghi sạch (Processed) |
|---|---|---|---|---|---|---:|---:|
| **Layer 1** | Địa giới hành chính cấp tỉnh (Thành phố Huế 2025) | `https://sapnhap.bando.com.vn/pread_json` & `https://github.com/thanglequoc/vietnamese-provinces-database` | REST POST `pread_json` + GitHub raw GeoJSON (`01_collect_boundaries.py`) | `2026-12-18T05:11Z` | Dữ liệu công khai Nhà nước / MIT | 1 | **1** |
| **Layer 2** | Địa giới 40 xã/phường mới (21 phường, 19 xã) | `https://sapnhap.bando.com.vn/pread_json` (`diaphanhanhchinhcapxa_2025.*`) | REST POST song song 8 luồng theo danh mục mã hành chính 2025 (`01_collect_boundaries.py`) | `2026-12-18T05:11Z` | Dữ liệu công khai Nhà nước / MIT | 40 | **40** |
| **Layer 3** | Hệ thống giao thông (7 cấp đường) | `https://download.geofabrik.de/asia/vietnam/vietnam-latest.osm.pbf` | Tải tệp OSM PBF 335,9 MB (4 phần) + lọc streaming `pyosmium` + cắt theo ranh giới Huế 2025 (`02_collect_osm.py`, `03_clean_normalize.py`) | `2026-12-18T05:31Z` | ODbL 1.0 (`© OpenStreetMap contributors`) | 60.782 *(bbox)* | **29.234** *(8.783,49 km)* |
| **Layer 4** | Points of Interest (11 danh mục) | `https://download.geofabrik.de/asia/vietnam/vietnam-latest.osm.pbf` | Trích xuất `node`/`way` có tag `amenity`, `shop`, `tourism`, `leisure`, `historic`, `industrial`, `office=government`, `railway` + khử trùng lặp 35m | `2026-12-18T05:31Z` | ODbL 1.0 | 8.037 *(bbox)* | **2.067** *(41 trùng lặp đã loại)* |
| **Layer 5** | Phân bố dân số 40 xã/phường (2025) | `https://sapnhap.bando.com.vn/pread_json` (trường `a07_dt`, `a08_ds`) đối chiếu Nghị quyết 1675/NQ-UBTVQH15 | Trích xuất thuộc tính chính thức kết hợp kiểm toán tổng dân số toàn tỉnh (`01_collect_boundaries.py`, `03_clean_normalize.py`) | `2026-12-18T05:11Z` | Dữ liệu công khai Nhà nước | 40 | **40** *(100% chính thức)* |
| **Layer 6** | Hệ thống doanh nghiệp & cơ sở kinh doanh | `https://download.geofabrik.de/asia/vietnam/vietnam-latest.osm.pbf` + `CachedGeocoder` (`WeMap API v2` / `Photon` / `Nominatim`) | Trích xuất thực thể doanh nghiệp, văn phòng, công nghiệp, ngân hàng, khách sạn, chuỗi bán lẻ trên OSM + kiểm định tọa độ trong ranh giới Huế | `2026-12-18T05:31Z` | ODbL 1.0 | 1.451 *(bbox)* | **343** *(26 trùng lặp đã loại)* |

---

## 2. Kết quả kiểm định toàn vẹn dữ liệu (10/10 Đạt chuẩn)

Toàn bộ kiểm định được chạy tự động bởi `pipeline/05_spatial_join_validate.py`:

| # | Tiêu chí kiểm định | Kết quả |
|---|---|---|
| 1 | Đầy đủ đúng 40 đơn vị hành chính cấp xã (21 phường, 19 xã — không lẫn ranh giới cũ 133 ĐVHC) | **PASS** (`40/40`) |
| 2 | Geometry ranh giới tỉnh hợp lệ (`EPSG:4326`, `is_valid == True`) | **PASS** |
| 3 | Toàn bộ 40 geometry xã/phường hợp lệ (`is_valid == True`) | **PASS** (`40/40`) |
| 4 | Toàn bộ 29.234 tuyến đường hợp lệ hình học | **PASS** (`29.234/29.234`) |
| 5 | 100% tọa độ POI nằm bên trong địa giới Thành phố Huế 2025 | **PASS** (`2.067/2.067`) |
| 6 | 100% tọa độ doanh nghiệp nằm bên trong địa giới Thành phố Huế 2025 | **PASS** (`343/343`) |
| 7 | 100% xã/phường có dữ liệu dân số chính thức (`data_type == 'official'`) | **PASS** (`40/40`) |
| 8 | Nhất quán 1:1 giữa mã hành chính trong `wards.geojson` và `population.csv` | **PASS** |
| 9 | Không có bản ghi POI trùng lặp ID sau khi khử trùng lặp không gian 35m | **PASS** (`0` trùng) |
| 10 | Không có bản ghi Doanh nghiệp trùng lặp ID sau khi khử trùng lặp không gian 40m | **PASS** (`0` trùng) |

Các thống kê bổ sung trong snapshot:
- POI/company giao nhau theo khóa OSM `(osm_type, osm_id)`: **290** đối tượng trong snapshot. Vì vậy **343** bản ghi company chỉ có **53** đối tượng không trùng lớp POI; tổng thực thể OSM duy nhất của hai lớp là **2.120**. Hai lớp hiển thị vẫn giữ riêng, còn điểm hoạt động kinh doanh và đối thủ không cộng trùng.
- Theo ngưỡng vận hành `<5 POI`, **7/40** xã/phường thiếu dữ liệu POI (trong đó **4/40** không có POI); ngưỡng này là chính sách thận trọng của mô hình, không phải chuẩn thống kê bên ngoài.

---

## 3. Phát hiện & Xử lý lỗi dữ liệu nguồn (Data Quality Audit)

Trong quá trình đối chiếu tổng dân số 40 xã/phường thu thập từ `sapnhap.bando.com.vn` với tổng dân số chính thức của Thành phố Huế năm 2025 (**1.432.986 người** theo Đề án sắp xếp ĐVHC & Nghị quyết 1675/NQ-UBTVQH15), bước kiểm toán đã phát hiện **5 đơn vị hành chính bị mất chữ số `0` tận cùng trong chuỗi `a08_ds` ở nguồn gốc** (dẫn tới tổng ban đầu bị hụt còn 1.305.798 người):

| Mã ĐVHC | Tên xã/phường | Giá trị thô `a08_ds` | Giá trị chính thức đã đối chiếu (NQ 1675) |
|---|---|---:|---:|
| `19960` | Phường Phú Bài | `3841` | **38.410** |
| `19942` | Xã Phú Vang | `3925` | **39.250** |
| `20122` | Xã Vinh Lộc | `3635` | **36.350** |
| `19918` | Xã Phú Hồ | `2355` | **23.550** |
| `20050` | Xã A Lưới 5 | `376` | **3.760** |

Sau khi đối chiếu và hiệu chỉnh minh bạch trong `pipeline/03_clean_normalize.py` (`OFFICIAL_POP_RECONCILIATION`), tổng dân số cộng dồn 40 xã/phường đạt chính xác **1.432.986 người** (diện tích `4.947,11 km²`, mật độ bình quân `289,66 người/km²`).

---

## 4. Phân bố chi tiết theo từng lớp & Hạn chế dữ liệu

### Layer 3 — Hệ thống giao thông (`29.234` tuyến, `8.783,49 km`)
- Đường dân sinh (`residential`): `19.899` đoạn
- Đường nội bộ (`internal`): `4.718` đoạn
- Ngõ, ngách / Kiệt (`alley`): `2.109` đoạn
- Đường chính (`main`): `1.319` đoạn
- Quốc lộ (`national`): `584` đoạn
- Đường cao tốc (`expressway`): `350` đoạn
- Tỉnh lộ (`provincial`): `255` đoạn

### Layer 4 — Points of Interest (`2.067` điểm phủ `36/40` xã/phường)
- Nhà hàng, quán ăn, cà phê (`food_beverage`): `789`
- Dịch vụ & bán lẻ khác (`other`): `416`
- Khách sạn, cơ sở lưu trú (`accommodation`): `219`
- Địa điểm du lịch, vui chơi (`tourism_leisure`): `196`
- Trường học, đại học (`education`): `137`
- Ngân hàng, ATM (`finance`): `93`
- Siêu thị, chợ, cửa hàng tiện lợi (`retail_market`): `92`
- Bệnh viện, nhà thuốc (`healthcare`): `70`
- Cơ quan hành chính (`government`): `43`
- Khu công nghiệp (`industrial`): `7`
- Trung tâm thương mại (`shopping_mall`): `5`

### Layer 6 — Hệ thống doanh nghiệp (`343` cơ sở phủ `33/40` xã/phường) & Geocoding
- Nhóm ngành dẫn đầu: *Du lịch & Lưu trú* (`125`), *Thương mại & Bán lẻ* (`57`), *Tài chính - Ngân hàng - Bảo hiểm* (`47`), *Năng lượng & Nhiên liệu* (`38`), *Y tế & Dược phẩm* (`18`), *Ẩm thực & F&B* (`14`), *Dịch vụ chuyên nghiệp & Văn phòng* (`12`), *Sản xuất & Công nghiệp* (`10`), và 5 nhóm ngành khác (`22`).
- **Kiểm định Geocoder có bộ nhớ đệm (`04_geocode_companies.py`) — kết quả lịch sử của snapshot 2026-12-18**:
  - `343/343` (100%) doanh nghiệp có tọa độ hình học gốc chính xác trên OSM nằm trong địa giới Thành phố Huế.
  - Báo cáo mẫu ghi provider thực tế `photon_osm`: **10/10** địa chỉ trả tọa độ; lần chạy cũ ghi **7/10** trong bounding box và **7/10** trong polygon Huế. Đây là kết quả trước khi provider bị giới hạn bbox; không dùng nó làm bằng chứng cho chế độ bbox mới.
  - Pipeline hiện giới hạn truy vấn WeMap, Photon và Nominatim theo `HUE_BBOX`, loại kết quả ngoài bbox, ghi provider/lượt gọi thực tế và lưu đường dẫn cache tương đối `data/raw/geocode_cache.json`. Chưa chạy lại geocoding live sau thay đổi; cần chạy pipeline để tạo số xác minh mới.

### Hạn chế dữ liệu & Blocker minh bạch
1. **Thiếu mã số thuế đăng ký quốc gia (MST) đầy đủ**: Cổng thông tin doanh nghiệp tập trung của tỉnh (`thongtindoanhnghiep.hue.gov.vn`) có cơ chế bảo vệ WAF/Cloudrity và Cổng đăng ký kinh doanh quốc gia giới hạn truy cập/CAPTCHA. Tuân thủ nguyên tắc không vượt qua CAPTCHA/WAF và không tạo dữ liệu giả, hệ thống sử dụng các thực thể doanh nghiệp & cơ sở kinh doanh thực tế công khai trên OpenStreetMap (ODbL 1.0) và để `tax_code = null` khi nguồn không công bố MST.
2. **Độ phủ POI không đồng đều**: theo ngưỡng vận hành `<5 POI`, 7/40 xã/phường được đánh dấu thiếu dữ liệu, gồm cả 4 xã không có POI trong snapshot. Số lượng POI thấp không chứng minh rằng địa bàn thiếu đối thủ; thành phần “cạnh tranh thấp” của Market Potential được đặt trung tính ở 50 cho các xã này.
3. **WeMap API Key**: Do chưa cấu hình `VITE_WEMAP_API_KEY` trong môi trường phát triển, frontend chạy trên chính thư viện `wemap-gl-js@0.0.4` với style nền mở (Esri / OSM). Khi người dùng điền token vào `.env`, hệ thống tự động kích hoạt `wemap://osm-bright/style.json` và `WeMap Geocoding API v2`.

### Độ nhạy Market Potential — preset quán cà phê

Tính lại trên snapshot đã nêu và đã loại chồng lặp POI/company, với trọng số mặc định `30/25/20/15/10`. Mỗi lần thay đổi riêng một trọng số tương đối ±20%, giữ các trọng số còn lại rồi chuẩn hóa tổng về 1:

| Trọng số thay đổi | Số xã giữ trong Top 10 | Xã vào Top 10 | Xã rời Top 10 |
|---|---:|---|---|
| Mật độ dân số −20% | 10/10 | — | — |
| Mật độ dân số +20% | 9/10 | Phường Thuận An (`19900`) | Phường Phong Phú (`19828`) |
| Mật độ POI −20% | 10/10 | — | — |
| Mật độ POI +20% | 9/10 | Phường Thuận An (`19900`) | Phường Phong Phú (`19828`) |
| Cạnh tranh thấp −20% | 9/10 | Phường Thuận An (`19900`) | Phường Phong Phú (`19828`) |
| Cạnh tranh thấp +20% | 10/10 | — | — |
| Tiếp cận đường −20% | 10/10 | — | — |
| Tiếp cận đường +20% | 10/10 | — | — |
| Hoạt động doanh nghiệp −20% | 9/10 | Phường Thuận An (`19900`) | Phường Phong Phú (`19828`) |
| Hoạt động doanh nghiệp +20% | 10/10 | — | — |

Baseline xếp hạng: Thuận Hóa (`80,00`), Vỹ Dạ (`75,59`), Phú Xuân (`75,51`), An Cựu (`69,31`), Hương An (`59,52`), Mỹ Thượng (`56,07`), Dương Nỗ (`55,85`), Quảng Điền (`54,07`), Thanh Thủy (`51,43`), Phong Phú (`50,85`). Bốn trong mười kịch bản đổi một vị trí Top 10; đây là độ nhạy với trọng số trên snapshot cụ thể, không phải khoảng tin cậy hay bảo đảm xếp hạng.
