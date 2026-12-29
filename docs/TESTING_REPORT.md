# Báo cáo kiểm thử & hiệu năng — Huế Market GIS

**Cập nhật:** `2026-12-23`, trên Windows, Python `3.13`, Node.js 22 và Vite `8.4.4`. Đã chạy stack Docker Compose cô lập trên volume PostGIS mới; backend fallback sang Local GeoJSON + Shapely STRtree (40 xã/phường, 29.234 đường, 2.067 POI, 343 doanh nghiệp).

## 1. Kiểm thử tự động

| Bộ kiểm thử | Kết quả |
|---|---|
| `python -m pytest backend/tests -q` | **24 passed**, 10,37 giây; 3 cảnh báo deprecation từ Starlette/httpx và Shapely |
| `npm test` | **8 passed**, 5 test files |
| `npm run build` | Thành công, TypeScript + Vite build trong **0,76 giây** |

Backend tests bao gồm các API, pipeline `.env`/geocoder, nhận diện ngành chỉ từ tên và subcategory, loại bản ghi POI/company trùng OSM, cờ thiếu POI, độ nhạy Market Potential và fallback GeoJSON khi PostGIS chưa có dữ liệu. Frontend tests kiểm tra việc chỉ tải phân tích khi mở đúng tab, chọn hai điểm so sánh trên mobile, KPI cụ thể, không biến chỉ số thiếu thành số 0 trong bản in, và vẫn khởi tạo layer khi map style đã load trước listener.

## 2. Đo payload và thời gian API trước/sau

Baseline là snapshot production cũ; kết quả sau là request tới stack Docker Compose sạch hiện tại. Bytes raw là JSON sau giải nén; bytes gzip là lượng truyền tải khi gửi `Accept-Encoding: gzip`.

| Endpoint | Trước: bytes / server ms | Sau raw bytes | Sau gzip bytes | Sau: server ms (raw / gzip) |
|---|---:|---:|---:|---:|
| `GET /api/wards` | 2.993.240 / 586,03 | 754.147 (**-74,8%**) | 202.218 (**-93,2% so baseline**) | 59,48 / 154,89 |
| `GET /api/analysis/market-potential?business_type=cafe` | 3.020.281 / 509,97 | 35.967 (**-98,8%**) | 4.889 (**-99,8% so baseline**) | 95,42 / 85,63 |

`X-Process-Time-Ms` và `Content-Encoding: gzip` được xác nhận trực tiếp. `/api/wards` serialize polygon đã giản lược tolerance 5 m; geometry gốc vẫn dùng cho phép tính không gian. Market Potential chỉ trả rankings/methodology, không gửi polygon lặp.

**Giới hạn so sánh:** stack mới dùng PostGIS volume sạch (chưa nạp bảng) nên chạy GeoJSON + STRtree. Baseline là container cũ; khác engine và trạng thái cache nên server time chỉ là phép đo mẫu, không phải cam kết cải thiện cố định.

## 3. Bundle và kiểm tra trình duyệt

Tổng JS + CSS build hiện tại là **2.701.348 bytes**, so với baseline **2.687.368 bytes** (tăng khoảng **0,5%**). Code splitting tách panel phân tích khỏi app chính nhưng không làm giảm tổng kích thước.

| Chunk | Raw | Gzip ước tính | Cách tải |
|---|---:|---:|---|
| App chính | 248,07 KB | 79,14 KB | Tải ban đầu |
| RightAnalytics | 447,85 KB | 124,83 KB | Tải khi mở panel |
| WeMapCanvas | 1.873,76 KB | 504,54 KB | Tải cho bản đồ tương tác |

Vite vẫn cảnh báo chunk bản đồ lớn hơn 500 KB sau minify. API phân tích không được gọi ở lần tải đầu trên mobile; chỉ gọi khi mở tab/mode liên quan.

Kiểm tra thủ công trên production Docker `http://localhost:15174`, viewport **390 × 844**:
- Không tràn ngang (`scrollWidth = 390`); header cao 56 px và không bị sheet che.
- Drawer lớp dữ liệu và bottom sheet phân tích hoạt động; bản đồ vẫn nhận click khi sheet mở.
- Camera mặc định tập trung vùng đô thị Huế (zoom `10.6`, thước tỷ lệ khoảng `3 km`) thay vì fit toàn tỉnh; thao tác reset vẫn fit ranh giới tỉnh. Tăng tương phản màu mật độ và ranh giới xã/phường.
- Map style đã được kiểm tra trực tiếp: nguồn có 40 xã/phường và 2.067 POI; lớp mật độ, ranh giới và cụm POI/doanh nghiệp được tạo và render trên viewport.
- So sánh hai điểm đã gọi radius API thành công, hiển thị dân số ước tính, đối thủ và POI cho mỗi điểm.
- Print media hiển thị báo cáo với 3 dòng KPI và ẩn phần giao diện thường. Chưa tạo/lưu PDF; thao tác cuối là hộp thoại in của trình duyệt.

## 4. Docker Compose sạch, CORS và static assets

Chạy stack cô lập với volume PostGIS mới trên các cổng frontend `15174`, API `18001`, PostGIS `15433`. Backend log xác nhận:

```text
PostGIS unavailable or not populated (PostGIS tables contain no data: provinces, wards, roads, pois, companies); falling back to GeoJSON at /app/data/processed.
[Hue Market Research GIS] Spatial store loaded in 3013 ms (Local GeoJSON + Shapely STRtree (R-tree)) — 40 wards, 29,234 roads, 2,067 POIs, 343 companies.
```

Kiểm tra thực tế: `/api/health` trả `200` và báo `Local GeoJSON + Shapely STRtree`; CORS trả `Access-Control-Allow-Origin: http://localhost:15174`; API và JS static có `Content-Encoding: gzip`. Glyph `/fonts/Noto%20Sans%20Regular/0-255.pbf` trả `200`, `application/x-protobuf`, `Content-Encoding: gzip`, cache một năm. Production browser load được dữ liệu và API; không có API failure trong kiểm tra so sánh hai điểm.

Không ghi nhận cold page-load timing làm con số so sánh: browser cache và tile/font bên thứ ba làm phép đo không ổn định. Lần đo cũ 470 ms cũng bị CORS nên không phải baseline tải dữ liệu hợp lệ. GitHub Actions workflow đã thêm; chưa kích hoạt workflow trên remote GitHub.
