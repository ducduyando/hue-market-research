# Hướng dẫn Cài đặt, Khởi chạy & Thao tác — Huế Market GIS (WeMap SDK)

Tài liệu hướng dẫn chi tiết cách cài đặt, chạy cục bộ (localhost) và thao tác từng chức năng của hệ thống **Huế GIS — Du lịch & Nghiên cứu Thị trường** (Thành phố Huế — 40 xã/phường sau sắp xếp năm 2025, 6 lớp dữ liệu GIS, WeMap GL JS SDK).

---

## 1. Yêu cầu môi trường

- **Python:** `3.11` (khuyến nghị dùng môi trường ảo `.venv` riêng trong thư mục dự án)
- **Node.js:** `20+` (kèm `npm`)
- **Trình duyệt:** Chrome / Edge / Firefox bản mới có hỗ trợ WebGL
- **WeMap API Key** *(tùy chọn)*:
  - Có key từ WeMap (`wemap.vn` / FIMO): bật bản đồ vector sắc nét **WeMap Bright / WeMap Carto / WeMap Tối**.
  - Không có key: để trống, hệ thống tự chạy nền bản đồ mở (Esri / OSM) bằng chính engine **WeMap GL JS** mà không lỗi 401.

---

## 2. Cài đặt & Cấu hình lần đầu

### Bước 1: Tải mã nguồn về máy
```bash
git clone https://github.com/ducduyando/hue-market-research.git
cd hue-market-research
```

### Bước 2: Tạo file biến môi trường `.env`
**Trên Windows (PowerShell):**
```powershell
Copy-Item .env.example .env
Copy-Item .env.example frontend\.env
```

**Trên macOS / Linux:**
```bash
cp .env.example .env
cp .env.example frontend/.env
```

Mở `.env` và `frontend/.env`, điền key WeMap vào 2 dòng đầu (hoặc để trống nếu chưa có key):
```env
VITE_WEMAP_API_KEY=<DÁN_WEMAP_API_KEY_CỦA_BẠN_VÀO_ĐÂY>
WEMAP_API_KEY=<DÁN_WEMAP_API_KEY_CỦA_BẠN_VÀO_ĐÂY>
```
> **Lưu ý bảo mật:** File `.env` và `frontend/.env` đã có trong `.gitignore`, **không bao giờ** commit API Key thật lên GitHub.

### Bước 3: Cài thư viện Backend (Python `.venv`)
**Windows (PowerShell):**
```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

**macOS / Linux:**
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
```

### Bước 4: Cài thư viện Frontend (Node.js)
```bash
cd frontend
npm install
cd ..
```

---

## 3. Cách khởi chạy ứng dụng

Bộ dữ liệu sạch 6 lớp đã có sẵn trong `data/processed/`, bạn chạy thẳng Backend và Frontend mà **không cần cài Docker hay PostgreSQL**.

### Cách A — Chạy bằng 2 cửa sổ Terminal (ổn định nhất)

**Terminal 1 — Khởi chạy Backend API (`http://127.0.0.1:8000`):**
```powershell
cd backend
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```
*(macOS/Linux: `../.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000`)*

Chờ thấy dòng `Application startup complete.` là xong. Kiểm tra nhanh tại `http://127.0.0.1:8000/api/health` (trả về `"status": "ok"`, `40` xã/phường, `2067` POI).

**Terminal 2 — Khởi chạy Frontend (`http://localhost:5173`):**
```powershell
cd frontend
npm run dev
```

Mở trình duyệt vào **`http://localhost:5173`**.

### Cách B — Chạy nhanh 1 lệnh trên Windows PowerShell
Mở PowerShell tại thư mục gốc `hue-market-research` rồi chạy:
```powershell
Start-Process powershell -ArgumentList '-NoExit','-Command','cd backend; ..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000'; Start-Process powershell -ArgumentList '-NoExit','-Command','cd frontend; npm run dev'
```

### Cách C — Chạy bằng Docker Compose (full stack kèm PostGIS)
```bash
docker compose up --build
```
Truy cập web tại `http://localhost:5173` và API tại `http://localhost:8000/docs`.

### Chạy kiểm thử tự động (tùy chọn)
```powershell
# Backend (34 tests)
cd backend
..\.venv\Scripts\python.exe -m pytest tests -v

# Frontend (24 tests + build production)
cd ..\frontend
npm test
npm run build
```

---

## 4. Danh sách chức năng hiện tại & Hướng dẫn thao tác từng bước

Giao diện gồm **3 khu vực**:
- **Thanh đầu trang (Header):** Logo (bấm để thu về toàn cảnh TP Huế), nút **Lớp & Lọc**, **Ô tìm kiếm gộp**, **5 chế độ phân tích** (`Gợi ý → Du lịch → Đối thủ → Khảo sát → Tổng quan`), **Chọn bản đồ nền**, nút **Ẩn/Hiện bảng phân tích**.
- **Bản đồ trung tâm (WeMap GL JS):** Phóng to/thu nhỏ, kéo xoay, bấm vào từng cụm số (cluster), từng điểm hoặc từng xã/phường để xem popup chi tiết.
- **Bảng phân tích bên phải** *(trên điện thoại/tablet tự chuyển thành bảng kéo từ dưới lên)*: Hiển thị số liệu và công cụ ra quyết định theo chế độ đang chọn.

---

### Chức năng 1: Tìm kiếm địa điểm & Chuyển bản đồ nền (Header)
- **Tìm kiếm gộp:**
  1. Bấm vào ô **`Tìm Đại Nội, xã/phường, quán ăn, khách sạn...`** ở giữa thanh đầu trang.
  2. Gõ từ khóa có dấu hoặc không dấu (ví dụ: `Đại Nội`, `Thuan Hoa`, `Phu Xuan`, `Lang Co`, `Highlands`, `Khách sạn`).
  3. Bấm chọn 1 kết quả trong danh sách xổ xuống → bản đồ tự động bay mượt đến đúng tọa độ và khoanh viền xã/phường tương ứng.
- **Đổi kiểu bản đồ nền:** Bấm dropdown bên phải thanh điều hướng để chuyển giữa **`WeMap Bright`** / **`WeMap Carto`** / **`WeMap Tối`** / **`Ảnh vệ tinh`** *(khi có WeMap Key)* hoặc các nền mở Esri/OSM *(khi chưa gắn key)*.
- **Xem toàn cảnh Huế / Mở rộng bản đồ:** Bấm vào logo **`Huế GIS`** góc trên trái để đưa bản đồ về toàn bộ địa giới Huế; bấm nút **Ẩn bảng phân tích** góc trên phải để xem bản đồ toàn màn hình.

---

### Chức năng 2: Quản lý 6 lớp dữ liệu GIS & Bộ lọc (`Lớp & Lọc`)
Phục vụ bật/tắt đầy đủ **6 lớp dữ liệu GIS theo đề bài** và lọc dữ liệu trên bản đồ.

**Cách thao tác:**
1. Bấm nút **`Lớp & Lọc`** ở góc trên trái (bên cạnh logo) để mở ngăn kéo bên trái.
2. **Phần 6 lớp bản đồ GIS (nằm trên cùng):**
   - **Màu mật độ dân số:** Bật/tắt bản đồ nhiệt dân số, chuyển đổi giữa **`Mật độ (ng/km²)`** và **`Tổng dân số`**, kéo thanh trượt chỉnh độ đậm. *(Lưu ý: khi đang ở chế độ `Gợi ý` hoặc `Du lịch`, bản đồ tự ưu tiên tô màu theo điểm gợi ý/du lịch.)*
   - **Địa điểm (POI — 2.067 điểm):** Bật/tắt các cụm điểm ăn uống, lưu trú, du lịch, y tế, giáo dục...
   - **Hệ thống đường phố (29.234 tuyến):** Bật công tắc để hiển thị mạng lưới đường; bấm mở rộng để lọc riêng từng cấp trong **7 cấp đường** (Cao tốc, Quốc lộ, Tỉnh lộ, Đường chính, Đường dân sinh, Đường nội bộ và **Ngõ, ngách / Kiệt**). Phóng to vào trung tâm Huế để xem rõ ngõ ngách.
   - **Doanh nghiệp (343 cơ sở):** Bật công tắc để xem các cụm doanh nghiệp có tọa độ.
   - **Ranh giới 40 xã/phường:** Bật/tắt viền 40 ĐVHC mới năm 2025 và kéo độ mờ nền.
   - **Ranh giới TP Huế:** Bật/tắt đường bao toàn thành phố (`4.947,11 km²`).
3. **Phần Bộ lọc khu vực & ngành hàng (phía dưới):**
   - Chọn **1 xã/phường** cụ thể trong dropdown để chỉ lọc POI và Doanh nghiệp của xã/phường đó.
   - Bấm các chip **Loại địa điểm (POI)** (F&B, Lưu trú, Du lịch, Bán lẻ...) để chỉ giữ các nhóm cần xem.
   - Chọn **Ngành doanh nghiệp** để lọc riêng lớp doanh nghiệp.
   - Bấm **`Xóa lọc`** để quay về toàn thành phố.

---

### Chức năng 3: Gợi ý khu vực mở quán & Lọc ngân sách (`Gợi ý` — Màn hình mặc định)
Giúp nhà đầu tư trả lời ngay câu hỏi: *“Với mô hình X và số vốn Y, nên khảo sát khu vực nào trước?”*

**Cách thao tác:**
1. Tại mục **`Bạn dự định mở mô hình nào?`**, chọn 1 trong **9 mô hình** (`Quán cà phê & Trà sữa`, `Quán đặc sản Huế`, `Nhà hàng & Quán ăn`, `Homestay & Lưu trú nhỏ`, `Khách sạn & Lưu trú du lịch`, `Siêu thị & Cửa hàng tiện lợi`, `Nhà thuốc & Phòng khám`, `Ngân hàng & Tài chính`, `Giáo dục & Đào tạo`).
2. Tại hàng **`Ngân sách dự kiến`**, bấm chọn mức vốn của bạn: **`Tất cả`** | **`Dưới 300tr`** | **`300–800tr`** | **`Trên 800tr`**.
   - Danh sách **Top 3 khu vực nên khảo sát trước** tự động ưu tiên các khu vực **Hợp vốn** có dòng tiền dương.
   - Nếu mô hình có vốn tối thiểu cao hơn ngân sách bạn chọn (ví dụ Nhà hàng với vốn dưới 300tr), hệ thống sẽ thông báo rõ vốn tối thiểu kèm nút **`Xem tất cả mức vốn`** thay vì gợi ý sai khu vượt vốn.
3. Đọc từng thẻ **Top 3**: xem điểm tiềm năng (`0–100`), dân số, số chỗ ở, số điểm di sản, số đối thủ, **Mặt bằng tham khảo (tr/th)**, **Vốn cần (~tr)**, nhãn trạng thái (**`Hợp vốn`** / **`Sát vốn`** / **`Đủ vốn · Dòng tiền âm`** / **`Vượt vốn`**), **Điểm mạnh** và **Rủi ro chính**.
4. Bấm 2 nút hành động trên thẻ Top 3:
   - **`Xem đối thủ`**: Chuyển ngay sang bản đồ chấm đỏ đối thủ của đúng phường đó.
   - **`Khảo sát vị trí`**: Bay thẳng vào phường đó, vẽ vòng tròn bán kính `1 km` và mở bảng tính **Hòa vốn & Gồng mùa mưa**.
5. *(Tùy chọn nâng cao)*:
   - Bấm **`Tùy chỉnh trọng số`** để kéo 5 thanh ưu tiên (Mật độ dân số, Mức độ sầm uất, Ít đối thủ, Mạng lưới đường, Hoạt động kinh doanh) và bấm **`Mặc định ngành`** khi muốn đặt lại.
   - Mở mục **`Bảng xếp hạng đầy đủ 40 xã/phường & 5 tiêu chí`** ở dưới để tìm kiếm từng xã và bấm vào 1 dòng xem chi tiết 5 thanh điểm thành phần.
   - Mở **`Lưu ý cách tính & Kiểm tra độ ổn định Top 10`** để xem phân tích độ nhạy khi đổi trọng số `±20%`.

---

### Chức năng 4: Du lịch Huế 2025 → 2026 & Lưu lượng chi tiêu (`Du lịch`)
Giúp nhà đầu tư nhìn rõ dòng khách du lịch, tính mùa vụ đặc thù của Huế và 3 cực tăng trưởng.

**Cách thao tác:**
1. Bấm chế độ **`Du lịch`** trên thanh đầu trang → bản đồ chuyển sang bản đồ nhiệt sức mua du lịch (cam → đỏ đậm) và ghim các **Điểm du lịch nổi bật** (Đại Nội, Phố Tây, Chùa Thiên Mụ, Lăng Khải Định, Lăng Cô, Bạch Mã, Phá Tam Giang...).
2. **Thử các kịch bản bằng 1 hàng nút ở đầu bảng:**
   - Chọn **Khung giờ:** **`Cả ngày`** | **`Ngày`** *(ưu tiên vùng di sản tham quan)* | **`Đêm`** *(ưu tiên vùng lưu trú & phố đêm)*.
   - Chọn **Mùa:** **`Cả năm`** *(đơn vị `/năm`)* | **`Lễ hội`** *(cao điểm T1–T8, tự đổi đơn vị sang `/tháng`)* | **`Mùa mưa`** *(thấp điểm T9–T12, tự đổi sang `/tháng`)*.
3. Bấm dòng **`Giả định: 2,1 tr/khách · 30% quốc tế`** để mở 2 thanh trượt tự điều chỉnh mức chi tiêu bình quân và tỷ lệ khách quốc tế.
4. Bấm vào bất kỳ thẻ nào trong **`3 cực tăng trưởng du lịch Huế`** (Lõi Di sản & Kinh tế đêm / Chân Mây – Lăng Cô / Biển & Đầm phá Tam Giang) hoặc **`Điểm nóng & Vùng đáng khảo sát`** để bản đồ bay thẳng tới khu vực đó.
5. Bấm trực tiếp lên 1 xã/phường hoặc 1 chấm cam di sản trên bản đồ để xem popup chi tiêu du lịch & ghi chú điểm đến.
6. Mở mục **`Phân loại quán ăn, 5 cụm & Bảng 40 xã/phường`** ở cuối bảng khi cần xem cơ cấu chi tiêu, phân loại F&B Huế (quán đặc sản Huế, cà phê, nhà hàng, bar/pub) và bảng chi tiết 40 xã/phường.

---

### Chức năng 5: Phân tích Đối thủ cạnh tranh (`Đối thủ`)
Đếm chính xác đối thủ trực tiếp (đã lọc trùng lớp giữa POI và Doanh nghiệp).

**Cách thao tác:**
1. Bấm chế độ **`Đối thủ`** trên thanh đầu trang → toàn bộ đối thủ cùng ngành hiện bằng các **chấm đỏ** nổi bật trên bản đồ.
2. Đổi loại hình kinh doanh ở dropdown trên cùng để xem đối thủ của ngành tương ứng.
3. Gõ tên xã/phường vào ô tìm nhanh hoặc bấm 1 dòng trong bảng để lọc riêng đối thủ tại phường đó (ô KPI tự đổi thành số đối thủ tại phường đang chọn kèm tổng toàn Huế); bấm **`Xem toàn Huế`** để bỏ lọc.
4. Bấm trực tiếp vào bất kỳ **chấm đỏ** nào trên bản đồ để xem tên quán/cơ sở, địa chỉ và phân loại.

---

### Chức năng 6: Khảo sát vị trí 1 điểm & Mô phỏng Hòa vốn – Gồng mùa mưa (`Khảo sát → Đo 1 điểm`)
Đây là công cụ thẩm định sâu trước khi quyết định đặt cọc mặt bằng.

**Cách thao tác:**
1. Bấm chế độ **`Khảo sát`** trên thanh đầu trang (mặc định ở tab **`Đo 1 điểm`**).
2. Chọn **Loại hình kinh doanh** và bấm chọn **Bán kính**: **`500 m`** | **`1 km`** | **`2 km`** | **`5 km`**.
3. **Bấm vào bất kỳ vị trí nào trong địa giới Thành phố Huế trên bản đồ** → hệ thống vẽ vòng tròn bán kính, cắm ghim và tính ngay 2 khối kết quả:
   - **Khối `Khu vực trong bán kính`:** Dân số ước tính, số đối thủ, sức mua/tháng (tỷ lệ Du lịch vs Dân cư theo kịch bản mùa/giờ đang chọn), số chỗ ở/di sản/quán ăn, 3 mốc du lịch gần nhất và nhận xét nhanh.
   - **Khối `Hòa vốn & Gồng mùa mưa`:**
     - Xem ngay 4 chỉ số: **Hòa vốn mỗi ngày** (đơn/ngày hoặc % công suất phòng), **Thu hồi vốn setup** (số tháng), **Cao điểm (T1–T8) vs Mùa mưa (T9–T12)**, và **Quỹ dự phòng T9–T12 & Tổng vốn mở (gồm cọc)**.
     - Bấm nút **`Chỉnh số`** để nhập trực tiếp **Tiền thuê/tháng**, **Vốn mở quán**, **Giá đơn / Giá phòng**, **Số phòng** *(với Homestay/Khách sạn)*, **Khách cao điểm** → mọi con số hòa vốn, dòng tiền và hoàn vốn cập nhật **tức thì**; bấm **`Mặc định`** để quay về khung gợi ý theo khu vực.
4. *(Tùy chọn)* Mở **`Xem danh sách đối thủ gần nhất`** để xem tên và khoảng cách (mét) tới 20 đối thủ sát nhất, hoặc mở **`Lưu ý phương pháp ước tính`** để xem giải thích khoảng cách đường chim bay & phạm vi mô phỏng.
5. Bấm nút **`+ So sánh (X/3)`** ở góc trên phải thẻ `Khu vực trong bán kính` để đẩy thẳng vị trí này (giữ nguyên cả các số tài chính bạn vừa chỉnh!) sang bảng so sánh.

---

### Chức năng 7: So sánh 2–3 vị trí song song & Xuất báo cáo PDF (`Khảo sát → So sánh 2–3 điểm`)
Giúp đặt 2 hoặc 3 mặt bằng ứng viên cạnh nhau để ra quyết định cuối cùng.

**Cách thao tác:**
1. Trong chế độ **`Khảo sát`**, bấm chuyển sang tab **`So sánh 2–3 điểm`** (nếu trước đó bạn đã đo 1 điểm, hệ thống tự giữ điểm đó làm **Điểm A**).
2. **Bấm tiếp lên bản đồ** để chọn **Điểm B** và **Điểm C** (tối đa 3 điểm; mỗi điểm vẽ 1 vòng tròn màu riêng: A xanh dương, B xanh lá, C tím).
3. Đọc **Dòng tóm tắt đánh đổi** màu xanh ở đầu bảng (tự chỉ ra điểm đông dân nhất, ít đối thủ nhất, nhiều chỗ ở du lịch nhất và dễ gồng mùa mưa nhất / lỗ mùa mưa ít nhất).
4. Xem bảng so sánh chia 3 nhóm rõ ràng:
   - **Thị trường:** Dân số ước tính, Đối thủ, Tổng POI
   - **Du lịch:** Khu vực chính, Chỗ ở gần đó, Điểm tham quan, Sức mua ước tính/tháng, Tỷ trọng từ du lịch
   - **Tài chính:** Thuê tham khảo/tháng, Hòa vốn mỗi ngày, Gồng mùa mưa (T9–T12)
5. Bấm dấu **`×`** ở tiêu đề cột để xóa 1 điểm, hoặc **`Xóa điểm`** để chọn lại từ đầu.
6. Khi có ít nhất 2 điểm đã tính xong, bấm nút **`In / Lưu PDF`** ở cuối bảng → chọn **Lưu dưới dạng PDF (Save as PDF)** trong hộp thoại in của trình duyệt để xuất báo cáo so sánh hoàn chỉnh (kèm tọa độ GPS, kịch bản mùa và đầy đủ 3 nhóm chỉ số).

---

### Chức năng 8: Tổng quan Thành phố Huế & Bảng 40 xã/phường (`Tổng quan`)
Phục vụ xem số liệu hành chính, nhân khẩu học và kiểm chứng chất lượng dữ liệu.

**Cách thao tác:**
1. Bấm chế độ **`Tổng quan`** trên thanh đầu trang.
2. Ở tab **`Biểu đồ`**:
   - Xem 4 thẻ KPI: **Dân số (1.432.986)**, **Địa điểm POI (2.067)**, **Doanh nghiệp (343)**, **Diện tích (4.947,11 km² · 21 phường · 19 xã)**.
   - Bấm vào bất kỳ phường/xã nào trong biểu đồ **Top 10 xã/phường đông dân nhất** (hoặc bấm trực tiếp lên bản đồ) → toàn bộ KPI và 2 biểu đồ nhóm POI / ngành Doanh nghiệp tự cập nhật theo phường đó kèm lịch sử **Sáp nhập từ... (2025)**. Bấm **`Toàn Huế`** để quay lại tổng thể.
3. Chuyển sang tab **`Bảng 40 xã`**:
   - Đổi tiêu chí sắp xếp ở dropdown góc phải (**`Xếp theo dân số`** / **`Mật độ dân`** / **`DN / km²`**).
   - Bấm 1 dòng bất kỳ để bản đồ bay tới xã/phường đó.
   - Cuộn xuống dưới xem thẻ **`Nguồn & Chất lượng dữ liệu (10/10 đạt)`**.

---

## 5. Kịch bản demo nhanh 3 phút (khi báo cáo / thuyết trình)

1. **Mở đầu (30s — Màn `Gợi ý`):** Chọn mô hình `Quán đặc sản Huế` → bấm lọc ngân sách `Dưới 300tr` → chỉ rõ Top 3 khu vực hợp vốn, mặt bằng tham khảo và cảnh báo rủi ro.
2. **Chứng minh đủ 6 lớp GIS & Tìm kiếm (45s):** Mở **`Lớp & Lọc`** bật lớp **Hệ thống đường phố** (zoom vào trung tâm để thấy ngõ ngách/kiệt trên nền vector **WeMap Bright**) và lớp **Doanh nghiệp**; gõ `Đại Nội` vào thanh tìm kiếm để bay thẳng tới Hoàng Thành Huế.
3. **Bức tranh Du lịch 2025 → 2026 (45s — Màn `Du lịch`):** Bấm qua `Mùa mưa` và `Ban đêm` để thấy bản đồ nhiệt & chi tiêu đổi theo thời gian/mùa; bấm 1 thẻ trong **3 cực tăng trưởng** (ví dụ Chân Mây – Lăng Cô).
4. **Thẩm định & So sánh mặt bằng (60s — Màn `Khảo sát`):** Bấm 1 điểm ở **Phố Tây (Thuận Hóa)**, mở **`Chỉnh số`** thử nhập tiền thuê `45 tr` để thấy cảnh báo dòng tiền mùa mưa → bấm **`+ So sánh`** → bấm thêm **Điểm B** bên **Phú Xuân / Vỹ Dạ** → chỉ dòng tóm tắt đánh đổi và bấm thử **`In / Lưu PDF`**.

---

## 6. Xử lý nhanh lỗi thường gặp

| Hiện tượng | Nguyên nhân | Cách xử lý |
|---|---|---|
| Mở `http://localhost:5173` báo `ERR_CONNECTION_REFUSED` | Server Backend hoặc Frontend chưa bật | Mở 2 terminal chạy lại theo **Mục 3** (giữ 2 cửa sổ terminal mở). |
| Bản đồ nền báo mờ / hiện Esri thay vì `WeMap Bright` | Chưa điền `VITE_WEMAP_API_KEY` trong `frontend/.env` hoặc chưa khởi động lại Vite sau khi sửa `.env` | Kiểm tra lại `frontend/.env`, tắt terminal Frontend (`Ctrl+C`) rồi chạy lại `npm run dev`. |
| Lỗi `401 Unauthorized` khi tải bản đồ WeMap | API Key WeMap sai hoặc hết hạn | Kiểm tra lại chuỗi key trong `frontend/.env`, hoặc xóa trống key để chuyển về chế độ nền mở. |
| PowerShell báo lỗi `&&` khi gõ lệnh | Windows PowerShell 5.1 không hỗ trợ `&&` | Chạy từng dòng lệnh riêng hoặc thay `&&` bằng dấu `;`. |
| Lỗi thiếu thư viện Python (`No module named ...`) | Đang gọi Python hệ thống thay vì `.venv` | Luôn dùng `..\.venv\Scripts\python.exe` (Windows) hoặc kích hoạt `.venv` trước khi chạy `uvicorn`. |
