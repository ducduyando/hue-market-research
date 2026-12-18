# Báo cáo Kiểm thử & Đánh giá Hiệu năng — Huế Market GIS

**Môi trường kiểm thử:** macOS, Python `3.14.0`, FastAPI + Uvicorn, Node.js `v26.10.0`, Vite `8.4.4`, WeMap GL JS `wemap-gl-js@0.0.4`, trình duyệt Chromium (`1440×900`).

---

## 1. Kiểm thử tự động Backend & Spatial Engine (`pytest`)

Chạy bộ kiểm thử `pytest backend/tests/test_api.py -v`:
- **Tổng số test cases:** `12`
- **Kết quả:** **12/12 PASSED (100%)** trong **2,39 giây**.

| Test case | Nội dung kiểm chứng | Trạng thái |
|---|---|---|
| `test_health` | Trạng thái hệ thống, storage engine và tổng bản ghi 6 lớp (`40` xã/phường, `>500` POI, `>100` DN, `>1000` đường) | **PASS** |
| `test_province_layer` | Layer 1 GeoJSON Thành phố Huế (`code=46`, `ward_count=40`) | **PASS** |
| `test_wards_layer_and_detail` | Layer 2 đủ 40 xã/phường, tra cứu chi tiết `/api/wards/{id}` và xử lý lỗi `404` | **PASS** |
| `test_roads_bbox_and_class_filter` | Layer 3 lọc theo cấp đường + `bbox` spatial index + kiểm tra `400` khi `bbox` không hợp lệ | **PASS** |
| `test_pois_filter_and_pagination` | Layer 4 lọc theo danh mục POI, phân trang `page`/`page_size` và kiểm tra gán `ward_code` | **PASS** |
| `test_companies_filter` | Layer 6 phân trang doanh nghiệp và kiểm tra `ward_code` | **PASS** |
| `test_population_layer` | Layer 5 sắp xếp theo mật độ giảm dần, đủ 40 xã/phường, 100% `data_type == "official"` | **PASS** |
| `test_statistics_province_and_ward` | KPI toàn tỉnh + Top 10 đông dân + thống kê chi tiết & thứ hạng `#1/40` theo phường | **PASS** |
| `test_competitor_analysis` | Phân tích đối thủ ngành `cafe` trên toàn 40 xã/phường | **PASS** |
| `test_radius_analysis` | Buffer UTM 48N bán kính `1.500m` tại trung tâm Huế, xác nhận `straight_line_geodesic`, dân số ước tính & POI trong vùng | **PASS** |
| `test_market_potential` | Tính điểm tiềm năng thị trường với trọng số tùy chỉnh, kiểm tra sắp xếp giảm dần & cảnh báo heuristic | **PASS** |
| `test_unified_search` | Tìm kiếm không phân biệt dấu (`"Thuan Hoa"` → trả về `"Phường Thuận Hóa"`) | **PASS** |

---

## 2. Đánh giá hiệu năng REST API (Đo thực tế trên server live)

Thời gian phản hồi đo trực tiếp trên `http://127.0.0.1:8000` (header `X-Process-Time-Ms`):

| Endpoint | HTTP | Thời gian Client (ms) | Thời gian Server (ms) | Kích thước Payload |
|---|---:|---:|---:|---:|
| `GET /api/health` | 200 | 26,4 ms | 2,78 ms | 0,2 KB |
| `GET /api/province` | 200 | 12,7 ms | 11,41 ms | 50,9 KB |
| `GET /api/wards` (40 polygon chi tiết) | 200 | 272,8 ms | 269,96 ms | 2.923,1 KB |
| `GET /api/wards/19753` | 200 | 2,2 ms | 0,95 ms | 8,2 KB |
| `GET /api/roads` (bbox trung tâm Huế, zoom 14) | 200 | 107,7 ms | 105,52 ms | 2.327,4 KB |
| `GET /api/pois` (toàn bộ 2.067 điểm) | 200 | 41,1 ms | 39,41 ms | 1.039,3 KB |
| `GET /api/companies` (toàn bộ 343 DN) | 200 | 8,0 ms | 6,95 ms | 193,6 KB |
| `GET /api/population` | 200 | 7,3 ms | 6,46 ms | 13,0 KB |
| `GET /api/statistics` | 200 | 15,6 ms | 14,67 ms | 13,1 KB |
| `GET /api/statistics/wards/19789` | 200 | 3,6 ms | 2,68 ms | 2,1 KB |
| `GET /api/analysis/business-concentration` | 200 | 3,5 ms | 2,68 ms | 10,3 KB |
| `GET /api/analysis/competitors?business_type=cafe` | 200 | 33,1 ms | 32,11 ms | 303,4 KB |
| `GET /api/analysis/radius` (1 km trung tâm Huế) | 200 | 25,6 ms | 24,47 ms | 69,8 KB |
| `GET /api/analysis/market-potential` (40 polygon) | 200 | 285,1 ms | 282,62 ms | 2.928,2 KB |
| `GET /api/search?q=Thuan+Hoa` | 200 | 5,4 ms | 4,25 ms | 5,9 KB |

**Nhận xét hiệu năng:**
- Toàn bộ truy vấn không gian (STRtree R-tree cho `bbox` đường giao thông và `radius` UTM 48N) đều phản hồi dưới **110 ms**, riêng truy vấn phân tích bán kính 1 km chỉ mất **24,47 ms**!
- Các truy vấn bảng biểu, KPI và tìm kiếm hợp nhất đều dưới **15 ms**.
- Frontend biên dịch TypeScript & Vite production build (`tsc -b && vite build`) thành công trong **448 ms** với `0` lỗi kiểu dữ liệu.

---

## 3. Kiểm thử chức năng End-to-End trên trình duyệt (`http://localhost:5173`)

| Hạng mục kiểm thử | Kết quả kiểm chứng trực tiếp | Trạng thái |
|---|---|---|
| Khởi tạo bản đồ WeMap GL JS SDK (`wemap-gl-js@0.0.4`) | Tự động căn khung Thành phố Huế, hiển thị thanh công cụ Zoom/La bàn/Toàn màn hình/Thước tỷ lệ | **PASS** |
| Bật/tắt độc lập 6 lớp dữ liệu & điều chỉnh độ mờ | Cả 6 lớp bật/tắt mượt mà; lớp giao thông tải 29.234 tuyến theo viewport bbox kèm lọc 7 cấp đường | **PASS** |
| Choropleth dân số & thanh Legend động | Chuyển đổi qua lại giữa *Mật độ (người/km²)* và *Tổng dân số*, Legend cập nhật ngưỡng màu tương ứng | **PASS** |
| Marker Clustering cho POI & Doanh nghiệp | Cụm cluster xanh (POI) và cam (Doanh nghiệp) hiển thị số lượng điểm rõ nét bên trong cụm, click để phóng to | **PASS** |
| Tìm kiếm địa điểm & chọn xã/phường | Gõ `"Thuận Hóa"` → chọn `"Phường Thuận Hóa"` → bản đồ tự động `flyTo`, viền cam nổi bật, toàn bộ KPI & biểu đồ Right Sidebar cập nhật sang Phường Thuận Hóa (`98.923` dân, `740` POI, `161` DN) và khôi phục toàn tỉnh khi bấm `"Toàn tỉnh"` | **PASS** |
| Phân tích đối thủ cạnh tranh | Ngành *Quán cà phê & Trà sữa* hiển thị `791` đối thủ trên `30/40` xã/phường cùng bảng xếp hạng mật độ | **PASS** |
| Phân tích theo bán kính | Click bản đồ vẽ vòng tròn nét đứt UTM 48N (1 km), thống kê dân số ước tính, POI, đối thủ và hiển thị cảnh báo phân biệt bán kính đường chim bay với khoảng cách mạng lưới đường | **PASS** |
| Đánh giá tiềm năng thị trường | Hiển thị Choropleth điểm 0–100, 5 thanh trượt trọng số tự chuẩn hóa, cảnh báo phương pháp heuristic và bảng xếp hạng 40 xã/phường (`#1 Phường Thuận Hóa: 80.0`) | **PASS** |

### Các lỗi UI/Runtime phát hiện trong quá trình kiểm thử và đã khắc phục
1. **Thiếu thuộc tính `glyphs` trong style raster fallback**: Gây lỗi console `use of "text-field" requires a style "glyphs" property`, khiến số đếm trong cluster không hiển thị → **Đã bổ sung `glyphs` + `text-font: ['Open Sans Semibold']` + `text-halo-color`**, xác nhận 0 lỗi glyphs và số đếm hiển thị rõ trên cả hai lớp cluster.
2. **Watermark trên tile nền Carto & DNS OSM trên môi trường sandbox**: Tile Carto yêu cầu API key → **Đã chuyển bản đồ nền mặc định fallback sang Esri World Light Gray / Esri World Street Map / Esri Imagery** (không watermark, sắc nét cho dữ liệu GIS chuyên đề).
3. **Chú giải bản đồ chạm nhẹ thước tỷ lệ góc dưới trái**: Đã nâng vị trí `MapLegend` lên `bottom-20` để tách biệt hoàn toàn với `ScaleControl`.
4. **Dropdown tìm kiếm tự mở lại sau khi chọn kết quả**: Đã bổ sung `skipNextFetchRef` trong `Header.tsx` để đóng dropdown dứt khoát sau khi chọn.
