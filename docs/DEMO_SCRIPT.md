# Kịch bản Demo Sản phẩm — Huế Market GIS (8–10 phút)

## Chuẩn bị trước buổi trình bày
1. Khởi chạy Backend FastAPI (`http://localhost:8000`) và Frontend Vite (`http://localhost:5173`) — hoặc chạy `docker compose up --build`.
2. (Tùy chọn) Nếu đã có WeMap Access Token, điền `VITE_WEMAP_API_KEY` vào `frontend/.env` để trình diễn native `wemap://osm-bright/style.json`; nếu chưa có, trình bày rõ chế độ fallback WebGL trên chính `wemap-gl-js@0.0.4`.
3. Mở sẵn 2 tab:
   - Tab 1: Giao diện ứng dụng `http://localhost:5173`
   - Tab 2: Swagger API Docs `http://localhost:8000/docs`

---

## Kịch bản trình diễn theo 6 phân đoạn

### Phần 1 — Giới thiệu bài toán & Dữ liệu địa giới 2025 (1 phút)
- Chỉ vào Header: **Thành phố Huế (mã 46)** — một trong 34 tỉnh/thành phố sau sắp xếp năm 2025.
- Nêu rõ hệ thống **không dùng địa giới cũ 133 xã/phường**, mà dùng đúng **40 xã/phường mới (21 phường, 19 xã)** theo **Nghị quyết 1675/NQ-UBTVQH15** từ nguồn chính thức `sapnhap.bando.com.vn`.
- Giới thiệu bản đồ trung tâm chạy trên **WeMap GL JS SDK (`wemap-gl-js@0.0.4`)**, tự động căn khung toàn Thành phố Huế.

### Phần 2 — Trình diễn quản lý 6 lớp dữ liệu & Bộ lọc (2 phút)
- Trên **Left Sidebar**, bật/tắt lần lượt từng lớp:
  1. **Địa giới tỉnh** (đường viền xanh đậm bao quanh 4.947,11 km²).
  2. **Địa giới 40 xã/phường** (kéo thanh độ mờ nền).
  3. **Hệ thống giao thông**: Bật lớp đường, mở rộng 7 nhóm cấp đường (Cao tốc, Quốc lộ, Tỉnh lộ, Đường chính, Dân sinh, Nội bộ, Ngõ/ngách – Kiệt), zoom vào khu vực trung tâm sông Hương để thấy màu sắc & độ dày khác nhau và tốc độ tải theo viewport bbox.
  4. **Points of Interest (POI)**: Bật cụm marker clustering, click vào một cluster để tự động phóng to tách điểm, click vào 1 POI cụ thể để xem Popup đầy đủ thông tin và nguồn OSM.
  5. **Phân bố dân số (Choropleth)**: Chuyển đổi qua lại giữa **Mật độ dân số (người/km²)** và **Tổng dân số**, chỉ vào **Legend** góc dưới trái tự động cập nhật.
  6. **Hệ thống doanh nghiệp**: Bật lớp doanh nghiệp, lọc thử theo ngành nghề (ví dụ *Tài chính - Ngân hàng - Bảo hiểm* hoặc *Du lịch & Lưu trú*) và đặt lại bộ lọc.

### Phần 3 — Tương tác Dashboard & Tìm kiếm hợp nhất (1.5 phút)
- Gõ `"Thuận Hóa"` hoặc `"Phú Xuân"` vào ô tìm kiếm trên Header → chọn kết quả để bản đồ tự động bay đến (`flyTo`).
- Click trực tiếp lên **Phường Thuận Hóa** hoặc **Phường Phú Xuân** trên bản đồ:
  - Popup hiện diện tích, dân số chính thức 2025, mật độ, số POI/doanh nghiệp và danh sách các phường cũ được sáp nhập.
  - Chỉ sang **Right Sidebar (Thống kê)**: toàn bộ 4 thẻ KPI, thứ hạng (`/40`) và biểu đồ POI/Doanh nghiệp lập tức cập nhật theo phường đang chọn.
- Nhấn **Toàn tỉnh** để quay về bức tranh toàn Thành phố Huế (Top 10 xã/phường đông dân nhất).

### Phần 4 — Phân tích đối thủ cạnh tranh (1.5 phút)
- Chuyển chế độ sang **Đối thủ** trên Header (hoặc tab *Phân tích*).
- Chọn **Homestay**, xem lớp **Trực tiếp**, rồi bấm **Gián tiếp** để xem khách sạn, hostel và nhà nghỉ. Bấm **Chưa rõ** để kiểm tra các điểm còn thiếu thông tin.
- Bấm một ghim để xem cơ sở. Chuyển lại **Trực tiếp** và bấm **Vùng ít đối thủ** để so sánh xã/phường.

### Phần 5 — Khảo sát mặt bằng theo bán kính (1.5 phút)
- Chuyển sang chế độ **Bán kính**.
- Chọn bán kính **1 km**, click vào khu vực trung tâm bờ Nam sông Hương (gần cầu Trường Tiền / Phường Thuận Hóa).
- Hệ thống vẽ vòng tròn khảo sát UTM 48N, hiển thị:
  - Dân số ước tính trong vùng (~Areal Interpolation từ số liệu chính thức 2025).
  - Tổng POI, tổng doanh nghiệp, danh sách đối thủ kèm khoảng cách mét.
  - Nhấn mạnh hộp cảnh báo khoa học: **phân biệt rõ bán kính đường chim bay với khoảng cách di chuyển thực tế theo mạng lưới đường**.
- Đổi nhanh sang **2 km** hoặc **500 m** để thấy số liệu và vòng tròn cập nhật tức thì.

### Phần 6 — Đánh giá tiềm năng thị trường & Kiểm định chất lượng (1.5 phút)
- Chuyển sang chế độ **Tiềm năng**:
  - Bản đồ đổi sang Choropleth điểm **Market Potential Score (0–100)**.
  - Kéo thử thanh trọng số (ví dụ tăng *Dư địa cạnh tranh thấp* lên 40% và giảm *Mật độ POI*) để thấy bảng xếp hạng 40 xã/phường và màu sắc bản đồ tự động tính lại ngay lập tức.
  - Nhấn mạnh phần **Lưu ý phương pháp luận**: điểm số heuristic dùng để sàng lọc khu vực khảo sát thực địa, không phải dự báo doanh thu.
- Chuyển sang tab **Xếp hạng**: trình bày bảng xếp hạng 40 xã/phường và khung **Kiểm định nguồn & chất lượng dữ liệu** (10/10 tiêu chí đạt chuẩn), kết thúc bằng việc mở nhanh Swagger `/docs` cho giảng viên xem cấu trúc REST API.
