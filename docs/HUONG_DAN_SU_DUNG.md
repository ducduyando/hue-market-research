# Hướng dẫn Cài đặt, Khởi chạy & Thao tác — Huế Market GIS (WeMap SDK)

Tài liệu hướng dẫn chi tiết cách cài đặt, chạy cục bộ (localhost) và thao tác từng chức năng của hệ thống **Huế GIS — Du lịch & Nghiên cứu Thị trường** (Thành phố Huế — 40 xã/phường sau sắp xếp năm 2025, 6 lớp dữ liệu GIS, WeMap GL JS SDK).

---

## 1. Yêu cầu môi trường

- **Python:** `3.11` (khuyến nghị dùng môi trường ảo `.venv` riêng trong thư mục dự án)
- **Node.js:** `22.22.2+` (hoặc `24.15+` / `26+`, kèm `npm` — khớp yêu cầu `jsdom` trong `frontend/package-lock.json`)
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

Chờ thấy dòng `Application startup complete.` là xong. Kiểm tra nhanh tại `http://127.0.0.1:8000/api/health` (trả về `"status": "ok"`, `40` xã/phường, tổng POI theo phiên bản dữ liệu).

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
# Backend
cd backend
..\.venv\Scripts\python.exe -m pytest tests -v

# Frontend (tests + build production)
cd ..\frontend
npm test
npm run build
```

---

## 4. Danh sách chức năng hiện tại & Hướng dẫn thao tác từng bước

Giao diện gồm **3 khu vực**:
- **Thanh đầu trang (Header):** Logo **`Huế GIS`** (bấm để thu về toàn cảnh TP Huế), nút **`Lớp & Lọc`**, **Ô tìm kiếm gộp**, **5 chế độ phân tích** (`Radar → Du lịch → Đối thủ → Khảo sát → Tổng quan`), nút **Ẩn/Hiện bảng phân tích**.
- **Bản đồ trung tâm (WeMap GL JS):** Phóng to/thu nhỏ, kéo xoay, bấm vào cụm số (cluster), xã/phường hoặc biểu tượng địa điểm (POI / Doanh nghiệp / Đối thủ / Điểm du lịch ở `zoom ≥ 12.5`) để mở thẻ **Chi tiết địa điểm & Google Street View 360°** (có thể dán thêm URL ảnh Google Maps lưu cục bộ, bật nhanh **Vệ tinh** hoặc mở chỉ đường).
- **Bảng phân tích bên phải** *(trên điện thoại/tablet tự chuyển thành bảng kéo từ dưới lên)*: Hiển thị số liệu GIS trung thực và công cụ khảo sát theo chế độ đang chọn.

---

### Chức năng 1: Tìm kiếm địa điểm & Điều khiển bản đồ (Header)
- **Tìm kiếm gộp:**
  1. Bấm vào ô **`Tìm địa điểm ở Huế`** ở giữa thanh đầu trang.
  2. Gõ từ khóa có dấu hoặc không dấu (ví dụ: `Đại Nội`, `Thuan Hoa`, `Phu Xuan`, `Lang Co`, `Highlands`, `Khách sạn`).
  3. Bấm chọn 1 kết quả trong danh sách xổ xuống → bản đồ tự động bay mượt đến tọa độ đã ghi nhận và khoanh viền xã/phường tương ứng.
- **Xem toàn cảnh Huế / Mở rộng bản đồ:** Bấm vào logo **`Huế GIS`** góc trên trái để đưa bản đồ về toàn bộ địa giới Huế; bấm nút **Ẩn bảng phân tích** góc trên phải để xem bản đồ toàn màn hình.

---

### Chức năng 2: Chọn bản đồ nền, Quản lý 6 lớp dữ liệu GIS & Bộ lọc (`Lớp & Lọc`)
Phục vụ chọn kiểu bản đồ nền, bật/tắt đầy đủ **6 lớp dữ liệu GIS theo đề bài** và lọc dữ liệu trên bản đồ.

**Cách thao tác:**
1. Bấm nút **`Lớp & Lọc`** ở góc trên trái (bên cạnh logo) để mở ngăn kéo bên trái.
2. **Chọn `Bản đồ nền` (ngay đầu ngăn kéo):** Chuyển giữa **`WeMap Bright`** / **`WeMap Carto`** / **`WeMap Tối`** / **`Ảnh vệ tinh`** *(khi có WeMap Key)* hoặc các nền mở Esri/OSM *(khi chưa gắn key)*.
3. **Phần 6 lớp bản đồ GIS:**
   - **Màu mật độ dân số:** Bật/tắt bản đồ nhiệt dân số, chuyển đổi giữa **`Mật độ (ng/km²)`** và **`Tổng dân số`**, kéo thanh trượt chỉnh độ đậm. *(Lưu ý: khi đang ở chế độ `Radar` hoặc `Du lịch`, bản đồ tự ưu tiên tô màu theo điểm GIS / mật độ điểm du lịch.)*
   - **Địa điểm (POI từ OSM, Overture Maps và nguồn bổ sung):** Có điểm tại 40/40 xã/phường, nhưng số lượng không đồng đều (Xã Long Quảng có 3 POI, dưới ngưỡng 5). Bật/tắt các cụm điểm ăn uống, lưu trú, du lịch, y tế, giáo dục...
   - **Doanh nghiệp & Cơ sở KD:** Bật công tắc để xem các cụm doanh nghiệp có tọa độ.
   - **Đường giao thông (29.234 tuyến):** Bật công tắc để hiển thị mạng lưới đường; bấm mở rộng để lọc riêng từng cấp trong **7 cấp đường** (Cao tốc, Quốc lộ, Tỉnh lộ, Đường chính, Đường dân sinh, Đường nội bộ và **Ngõ, ngách / Kiệt**). Phóng to vào trung tâm Huế để xem rõ ngõ ngách.
   - **Ranh giới 40 xã / phường:** Bật/tắt viền 40 ĐVHC mới năm 2025 và kéo độ mờ nền.
   - **Đường viền TP. Huế:** Bật/tắt đường bao toàn thành phố (`4.947,11 km²`).
4. **Phần Bộ lọc khu vực & ngành hàng (phía dưới):**
   - Chọn **1 xã/phường** cụ thể trong dropdown để chỉ lọc POI và Doanh nghiệp của xã/phường đó.
   - Bấm các chip **Loại địa điểm (POI)** (F&B, Lưu trú, Du lịch, Bán lẻ...) để chỉ giữ các nhóm cần xem.
   - Chọn **Ngành doanh nghiệp** để lọc riêng lớp doanh nghiệp.
   - Bấm **`Xóa lọc`** để quay về toàn thành phố.

---

### Chức năng 3: Radar cơ hội & 3 tab hợp nhất (`Radar` — Màn hình mặc định)
Tích hợp 3 góc nhìn sàng lọc khu vực trên cùng một thanh tab: **`Gợi ý` | `Khu vực` | `Ngành`**.

**Cách thao tác:**
1. **Tab `Gợi ý` (mặc định):**
   - So sánh chéo **5 ngành cốt lõi** (`cafe`, `restaurant`, `hotel`, `homestay`, `convenience`) trên **40 xã/phường** bằng điểm GIS thực tế (chỉ giữ các khu vực đủ dữ liệu POI).
   - Ưu tiên **3 thẻ khu vực khác nhau & đa dạng ngành** kèm ghim đánh số `1–3` trên bản đồ.
   - Bấm vào 1 thẻ để xem chi tiết **5 tiêu chí thành phần (0–100)** (`Dân cư`, `Sầm uất`, `Ít đối thủ`, `Giao thông`, `Doanh nghiệp`), so sánh với khu vực tương đồng gần nhất (nếu có), và bấm **`Đối thủ`** hoặc **`Khảo sát khu vực`**.
2. **Tab `Khu vực`:**
   - Chọn 1 xã/phường bất kỳ (hoặc bấm trực tiếp trên bản đồ) để so sánh mức độ phù hợp giữa **5 ngành cốt lõi** ngay trong địa bàn đó.
3. **Tab `Ngành`:**
   - Chọn 1 trong **8 loại hình kinh doanh** chia thành 3 nhóm: **F&B** (`Cà phê & trà sữa`, `Nhà hàng & quán ăn` — đã gộp các quán đặc sản Huế như bún bò, bánh canh, cơm hến, bánh Huế); **Lưu trú** (`Homestay`, `Khách sạn`); **Bán lẻ & Dịch vụ** (`Siêu thị & cửa hàng tiện lợi`, `Nhà thuốc & phòng khám`, `Ngân hàng`, `Giáo dục`).
   - Bấm biểu tượng **`Tùy chỉnh trọng số`** để kéo 5 thanh trượt ưu tiên (0–60%, bước 5%) và bấm **`Mặc định ngành`** khi muốn đặt lại.
   - Xem Top 3 khu vực, bảng xếp hạng đầy đủ 40 xã/phường và lưu ý phương pháp tính.

*(Lưu ý minh bạch dữ liệu: Hệ thống chỉ dùng điểm GIS để sàng lọc nơi khảo sát; không nội suy vốn mở quán, lợi nhuận hay thời gian hoàn vốn.)*

---

### Chức năng 4: Du lịch Huế 2025 & Điểm đến OSM + Overture Maps (`Du lịch`)
Hiển thị song song số liệu chính thức toàn thành phố và số điểm thực tế ghi nhận trên OpenStreetMap (OSM) + Overture Maps.

**Cách thao tác:**
1. Bấm chế độ **`Du lịch`** trên thanh đầu trang → bản đồ chuyển sang thang màu mật độ điểm du lịch theo 40 xã/phường (chỉ số màu = số điểm của địa phương / số điểm cao nhất × 100) và đánh dấu **11 điểm biểu tượng Huế**.
2. **Thẻ số liệu chính thức toàn thành phố năm 2025** ([hue.gov.vn](https://hue.gov.vn/Trang-chu/Tin-%C4%91ieu-hanh-UBND-thanh-pho/tb/Thong-cao-bao-chi-ve-viec-cong-bo-10-noi-bat-cua-thanh-pho-Hue-Nam-2025-747077)): hiển thị **`Khách du lịch: >6,3 triệu lượt`** và **`Doanh thu ước tính: >13.000 tỷ đồng`** (chỉ báo ở cấp toàn thành phố, không nội suy xuống từng phường).
3. **3 thẻ KPI điểm thực tế trên bản đồ (OSM + Overture Maps):** **Ăn uống**, **Lưu trú**, **Tham quan**.
4. **Top 3 khu vực nổi bật** (kèm ảnh thực tế TP. Huế và thanh tỷ trọng Ăn uống / Lưu trú / Tham quan): bấm để bay thẳng tới phường tương ứng.
5. **Băng chuyền `Điểm đến biểu tượng Huế` (11 mốc):** Đại Nội, Chợ Đông Ba, Cầu Trường Tiền, Phố Tây, Tòa Khâm, Chùa Thiên Mụ, Lăng Tự Đức, Lăng Khải Định, Vịnh Lăng Cô, Bạch Mã, Phá Tam Giang — bấm để bay tới vị trí và khung giờ hoạt động.
6. **Phân khúc ẩm thực trên bản đồ** và **bảng tìm kiếm 40 xã/phường**: gõ tên xã/phường và bấm 1 dòng để chọn trên bản đồ.

---

### Chức năng 5: Phân tích Đối thủ cạnh tranh (`Đối thủ`)
Hệ thống phân loại theo tên cơ sở, loại địa điểm và ngành đã ghi nhận. Một điểm chỉ thuộc một nhóm khi xem một ngành. Dữ liệu bản đồ có thể thiếu hoặc cũ, nên số 0 chỉ có nghĩa là chưa ghi nhận điểm phù hợp.

**Cách thao tác:**
1. Chọn **Đối thủ** rồi chọn ngành. Bản đồ mặc định hiện các điểm **Trực tiếp** cùng phân khúc. Radar và chỉ số dân trên mỗi đối thủ dùng nhóm này.
2. Chọn **Gián tiếp** để xem các loại hình thay thế cùng nhu cầu khách (chỉ hiển thị khi ngành có đối thủ gián tiếp thực sự, ví dụ: `Homestay` ↔ khách sạn/nhà nghỉ, `Cà phê & trà sữa` → kem/chè, `Siêu thị & cửa hàng tiện lợi` → chợ/bách hóa/TTTM), hoặc **Chưa rõ** để kiểm tra điểm thiếu thông tin phân loại. Riêng **`Nhà hàng & quán ăn`** đã gộp các quán đặc sản Huế (bún bò, bánh canh, cơm hến, bánh Huế) và không tạo tab **Gián tiếp** không liên quan (không gom trà sữa/cà phê/bar vào đối thủ quán ăn).
3. Chuyển đổi nhanh giữa **`Đông đối thủ`** (mặc định) và **`Vùng ít đối thủ`** (ưu tiên xã/phường đông dân chưa ghi nhận đối thủ hoặc số dân / đối thủ cao nhất; các xã/phường có dữ liệu POI thưa `<5` được xếp xuống cuối kèm nhãn **`Dữ liệu POI thưa (<5)`**).
4. Gõ tên xã/phường vào ô tìm nhanh hoặc bấm 1 dòng trong bảng để lọc riêng đối thủ tại phường đó (ô KPI tự đổi thành số đối thủ tại phường đang chọn kèm tổng toàn Huế); bấm **`Xem toàn Huế`** để bỏ lọc.
5. Bấm chấm màu để xem tên, địa chỉ và thông tin nguồn. Nhãn gốc có thể khác với nhóm suy ra từ tên, chẳng hạn một homestay được nguồn gắn nhãn `hotel`.

---

### Chức năng 6: Khảo sát vị trí 1 điểm & Ghi chú mặt bằng (`Khảo sát → Đo 1 điểm`)
Công cụ đo đạc bán kính thực địa và ghi nhận thông tin mặt bằng khi đi khảo sát.

**Cách thao tác:**
1. Bấm chế độ **`Khảo sát`** trên thanh đầu trang (mặc định ở tab **`Đo 1 điểm`**).
2. Chọn **Loại hình kinh doanh** và chọn chế độ vùng khảo sát:
   - **`Bán kính`**: **`500 m`** | **`1 km`** | **`2 km`** | **`5 km`**
   - **`Đi bộ`** hoặc **`Xe máy`**: **`5p`** | **`10p`** | **`15p`** (vùng tiếp cận ước tính dùng xấp xỉ lưới ~60 m dọc theo tuyến đường OpenStreetMap thực tế với vận tốc trung bình — chưa bao gồm tình trạng giao thông thời gian thực hay thuộc tính cao độ cầu/hầm; khi khu vực thưa đường, hệ thống hiển thị cảnh báo vàng và tạm dùng bán kính tham chiếu, nên việc chuyển đổi giữa bán kính dự phòng và vùng phủ mạng đường có thể tạo thay đổi đột ngột về hình dạng/diện tích)
3. **Bấm vào bất kỳ vị trí nào trong địa giới Thành phố Huế trên bản đồ** → hệ thống vẽ vùng khảo sát, cắm ghim và trả về:
   - **Chân dung vị trí:** tuyến đường gần nhất kèm khoảng cách ước tính, hạng đường, cảnh báo đường **`1 chiều`** (nếu có) và các nhãn đặc điểm khu vực.
   - Dân số ước tính trong vùng, số đối thủ trực tiếp (kèm số **`dân / đối thủ`**, **`Chưa ghi nhận đối thủ`**, hoặc **`Dữ liệu POI thưa (<5)`**), tổng POI, số chỗ ở / điểm tham quan / quán ăn, **Nguồn kéo khách quanh đây** và **3 mốc du lịch gần nhất** *(nguồn điểm: `OSM + Overture Maps`; nhãn nền WeMap chỉ tham khảo trực quan)*.
   - Bấm **Đối thủ trong vùng** rồi chọn **Trực tiếp**, **Gián tiếp** (chỉ hiện khi ngành có đối thủ thay thế phù hợp) hoặc **Chưa rõ**. Hai ô **Lưu trú gần đó** và **Ăn uống gần đó** bao gồm các loại hình trong cả nhóm, độc lập với ngành bạn chọn.
   - Bấm chấm màu để mở thông tin địa điểm mà vẫn giữ tâm khảo sát. Phóng to nếu các chấm ở gần nhau. Bấm ô khác để đổi nhóm hoặc bấm lại ô đang chọn để ẩn các chấm. Bấm vào chỗ trống trên bản đồ sẽ chọn tâm khảo sát mới.
   - Chọn **Street View** để xem đường phố gần ghim. Ảnh có thể thuộc nhà bên cạnh hoặc đường lớn ở đầu kiệt. Khi cần đến quán, kiểm tra tên, số nhà và kiệt trên **Google Maps** trước khi bấm **Đường đi**.
   - Nhãn **WorldPop 100 m** cho biết hệ thống cộng dân số ước tính tại tâm ô trong vùng và đã hiệu chỉnh theo tổng từng xã/phường. Nhãn **Theo diện tích** cho biết hệ thống đang dùng phương pháp dự phòng. Cả hai cách đều không đo lưu lượng khách.
   - Danh sách đối thủ gần nhất kèm khoảng cách (mét) và ghi chú phương pháp ước tính.
4. Điền trực tiếp vào khối **`Ghi chú mặt bằng`** ngay trong bảng (tự động giữ nguyên khi chuyển sang so sánh):
   - **Địa chỉ / tên đường**, **Diện tích (m²)**, **Mặt tiền (m)**
   - **Giá thuê chủ nhà báo (triệu/tháng)** *(để trống nếu chưa hỏi giá, nhập `0` nếu miễn thuê; hệ thống tự quy đổi **`đ/m²/tháng`** khi có diện tích)*
   - Tình trạng **Đỗ xe** (`Có` / `Không`) và **Ngập lụt** (`Chưa ghi nhận` / `Đã từng`)
5. Bấm nút **`+ So sánh (X/3)`** để đưa vị trí vừa đo (kèm ghi chú mặt bằng và giá thuê tự nhập) vào bảng so sánh.

---

### Chức năng 7: So sánh 2–3 vị trí song song & Xuất báo cáo PDF (`Khảo sát → So sánh 2–3 điểm`)
Giúp đặt 2 hoặc 3 mặt bằng ứng viên cạnh nhau để ra quyết định cuối cùng.

**Cách thao tác:**
1. Trong chế độ **`Khảo sát`**, bấm chuyển sang tab **`So sánh 2–3 điểm`** (nếu trước đó bạn đã đo 1 điểm, hệ thống tự giữ điểm đó làm **Điểm A**).
2. **Bấm tiếp lên bản đồ** để chọn **Điểm B** và **Điểm C** (tối đa 3 điểm; mỗi điểm vẽ 1 vùng khảo sát màu riêng — hình tròn khi đo bán kính hoặc vùng đa giác ước tính theo lưới ~60 m dọc mạng đường OSM khi đo Đi bộ / Xe máy: A xanh ngọc, B vàng cam, C tím).
3. Đối chiếu trực quan các chỉ số thực tế của từng điểm:
   - **Độ phủ ròng & Trùng vùng khách:** Khi đủ từ 2 điểm trở lên, hệ thống tự tính dân số phủ ròng (không đếm trùng), `%` độ trùng vùng kèm nhãn đánh giá màu (thấp `<15%` / vừa `15–<40%` / cao `≥40%`) và tỷ lệ trùng theo từng cặp điểm (VD: `A–B: 18%`). Công thức mẫu số: **tỷ lệ trùng chung = diện tích phủ bởi ≥2 điểm / tổng diện tích phủ ròng (dân số trùng tính trên cùng vùng phủ ≥2 điểm); từng cặp tính theo vùng nhỏ hơn**. Lưu ý: vùng Đi bộ / Xe máy dùng xấp xỉ lưới ~60 m dọc đường OSM và có thể tạo bước nhảy về hình dạng/diện tích khi chuyển giữa bán kính dự phòng cho vùng thưa đường và vùng phủ mạng đường. Nếu lỗi kết nối, bảng hiển thị nút **`Thử lại`**.
   - **Thị trường:** Dân số ước tính, Đối thủ, POI, **Đường gần nhất** (hạng đường, khoảng cách ước tính và cảnh báo 1 chiều khi có dữ liệu)
   - **Du lịch:** Phường / Xã chứa điểm, Chỗ ở gần đó, Điểm tham quan
   - **Mặt bằng tự ghi nhận:** Giá thuê chủ nhà báo, đơn giá `đ/m²/tháng` và ghi chú diện tích / mặt tiền / đỗ xe / ngập lụt
4. Bấm dấu **`×`** ở tiêu đề cột để xóa 1 điểm, hoặc **`Xóa điểm`** để chọn lại từ đầu.
5. Khi đã chọn ít nhất 2 điểm và toàn bộ điểm đã chọn đều tải xong dữ liệu, bấm nút **`In / Lưu PDF`** ở cuối bảng → chọn **Lưu dưới dạng PDF (Save as PDF)** trong hộp thoại in của trình duyệt để xuất báo cáo so sánh hoàn chỉnh.

---

### Chức năng 8: Tổng quan Thành phố Huế & Bảng 40 xã/phường (`Tổng quan`)
Phục vụ xem số liệu hành chính, nhân khẩu học và kiểm chứng chất lượng dữ liệu.

**Cách thao tác:**
1. Bấm chế độ **`Tổng quan`** trên thanh đầu trang.
2. Ở tab **`Biểu đồ`**:
   - Xem 4 thẻ KPI: **Dân số (1.432.986)**, **Địa điểm POI**, **Doanh nghiệp**, **Diện tích (4.947,11 km² · 21 phường · 19 xã)**.
   - Bấm vào bất kỳ phường/xã nào trong biểu đồ **Top 10 xã/phường đông dân nhất** (hoặc bấm trực tiếp lên bản đồ) → toàn bộ KPI và 2 biểu đồ nhóm POI / ngành Doanh nghiệp tự cập nhật theo phường đó kèm lịch sử **Sáp nhập từ... (2025)**. Bấm **`Toàn Huế`** để quay lại tổng thể.
3. Chuyển sang tab **`Bảng 40 xã`**:
   - Đổi tiêu chí sắp xếp ở dropdown góc phải (**`Xếp theo dân số`** / **`Mật độ dân`** / **`DN / km²`**).
   - Bấm 1 dòng bất kỳ để bản đồ bay tới xã/phường đó.
   - Cuộn xuống dưới xem thẻ **`Nguồn & Chất lượng dữ liệu (10/10 đạt)`**.

---

## 5. Kịch bản demo nhanh 3 phút (khi báo cáo / thuyết trình)

1. **Mở đầu (30s — Màn `Radar`):** Giữ ở tab **`Gợi ý`** để giới thiệu Top 3 khu vực khác nhau & đa dạng ngành theo điểm GIS → bấm qua tab **`Khu vực`** xem so sánh ngành trong 1 phường → bấm qua tab **`Ngành`** để xem xếp hạng 40 xã/phường theo từng loại hình.
2. **Chứng minh đủ 6 lớp GIS & Tìm kiếm (45s):** Mở **`Lớp & Lọc`**, đổi thử **`Bản đồ nền`**, bật lớp **Đường giao thông** (zoom vào trung tâm để thấy ngõ ngách/kiệt) và lớp **Doanh nghiệp & Cơ sở KD**; gõ `Đại Nội` vào ô tìm kiếm trên Header để bay thẳng tới Hoàng Thành Huế.
3. **Bức tranh Du lịch 2025 (45s — Màn `Du lịch`):** Chỉ rõ nguồn chính thức **hue.gov.vn 2025** (`>6,3 triệu lượt khách`, `>13.000 tỷ đồng`) tách bạch khỏi số điểm OSM thực tế; bấm 1 thẻ trong **Top 3 khu vực nổi bật** và 1 ảnh trong **11 điểm đến biểu tượng Huế**.
4. **Thẩm định & So sánh mặt bằng (60s — Màn `Khảo sát`):** Bấm 1 điểm ở **Thuận Hóa**, nhập ghi chú địa chỉ, diện tích `80 m²` và giá thuê chủ nhà báo `20 tr` vào khối **`Ghi chú mặt bằng`** (tự tính `đ/m²/tháng`) → bấm **`+ So sánh`** → bấm thêm **Điểm B** bên **Phú Xuân / Vỹ Dạ** → đối chiếu bảng và bấm thử **`In / Lưu PDF`**.

---

## 6. Nguồn ảnh thực tế TP. Huế (Wikimedia Commons)

Toàn bộ 9 ảnh minh họa trong `frontend/public/hue/` là ảnh chụp thực tế tại TP. Huế từ Wikimedia Commons:

| Tệp ảnh | Địa danh / Chủ đề | Tệp nguồn Wikimedia Commons | Tác giả | Giấy phép |
|---|---|---|---|---|
| `citadel.jpg` | Ngọ Môn, Hoàng Thành Huế | [File:Huế (2024) - Meridian Gate - Ngọ Môn (Hoàng thành Huế) - img 02.jpg](https://commons.wikimedia.org/wiki/File:Hu%E1%BA%BF_(2024)_-_Meridian_Gate_-_Ng%E1%BB%8D_M%C3%B4n_(Ho%C3%A0ng_th%C3%A0nh_Hu%E1%BA%BF)_-_img_02.jpg) | Chainwit. | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0) |
| `bridge.jpg` | Cầu Trường Tiền & Sông Hương | [File:2024-07 Cầu Trường Tiền - Truong Tien Bridge - Huế - img 09.jpg](https://commons.wikimedia.org/wiki/File:2024-07_C%E1%BA%A7u_Tr%C6%B0%E1%BB%9Dng_Ti%E1%BB%81n_-_Truong_Tien_Bridge_-_Hu%E1%BA%BF_-_img_09.jpg) | Chainwit. | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0) |
| `garden.jpg` | Lăng Tự Đức (Khiêm Lăng) | [File:Hue - Tomb of Emperor Tu Duc - 002.jpg](https://commons.wikimedia.org/wiki/File:Hue_-_Tomb_of_Emperor_Tu_Duc_-_002.jpg) | Nowic | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| `pagoda.jpg` | Chùa Thiên Mụ | [File:Hue Vietnam Thien-Mu-Temple-and-Pagoda-01.jpg](https://commons.wikimedia.org/wiki/File:Hue_Vietnam_Thien-Mu-Temple-and-Pagoda-01.jpg) | CEphoto, Uwe Aranas | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| `beach.jpg` | Vịnh Lăng Cô | [File:LăngCô.jpg](https://commons.wikimedia.org/wiki/File:L%C4%83ngC%C3%B4.jpg) | Vincent Guth | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0) |
| `lagoon.jpg` | Phá Tam Giang | [File:Aerial view of the Tam Giang Lagoon.jpg](https://commons.wikimedia.org/wiki/File:Aerial_view_of_the_Tam_Giang_Lagoon.jpg) | Christophe95 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| `hills.jpg` | Đèo Hải Vân / Núi rừng Huế | [File:Haivan2.jpg](https://commons.wikimedia.org/wiki/File:Haivan2.jpg) | Viethavvh | [Public Domain](https://commons.wikimedia.org/wiki/Public_domain) |
| `field.jpg` | Cầu ngói Thanh Toàn | [File:Cầu ngói Thanh Toàn1.jpg](https://commons.wikimedia.org/wiki/File:C%E1%BA%A7u_ng%C3%B3i_Thanh_To%C3%A0n1.jpg) | Lưu Ly | [Public Domain](https://commons.wikimedia.org/wiki/Public_domain) |
| `town.jpg` | Thành phố Huế nhìn từ trên cao | [File:Thành phố Huế nhìn từ trên cao (2).jpg](https://commons.wikimedia.org/wiki/File:Th%C3%A0nh_ph%E1%BB%91_Hu%E1%BA%BF_nh%C3%ACn_t%E1%BB%AB_tr%C3%AAn_cao_(2).jpg) | Lê Huy Hoàng Hải | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |

---

## 7. Xử lý nhanh lỗi thường gặp

| Hiện tượng | Nguyên nhân | Cách xử lý |
|---|---|---|
| Mở `http://localhost:5173` báo `ERR_CONNECTION_REFUSED` | Server Backend hoặc Frontend chưa bật | Mở 2 terminal chạy lại theo **Mục 3** (giữ 2 cửa sổ terminal mở). |
| Bản đồ nền báo mờ / hiện Esri thay vì `WeMap Bright` | Chưa điền `VITE_WEMAP_API_KEY` trong `frontend/.env` hoặc chưa khởi động lại Vite sau khi sửa `.env` | Kiểm tra lại `frontend/.env`, tắt terminal Frontend (`Ctrl+C`) rồi chạy lại `npm run dev`. |
| Lỗi `401 Unauthorized` khi tải bản đồ WeMap | API Key WeMap sai hoặc hết hạn | Kiểm tra lại chuỗi key trong `frontend/.env`, hoặc xóa trống key để chuyển về chế độ nền mở. |
| PowerShell báo lỗi `&&` khi gõ lệnh | Windows PowerShell 5.1 không hỗ trợ `&&` | Chạy từng dòng lệnh riêng hoặc thay `&&` bằng dấu `;`. |
| Lỗi thiếu thư viện Python (`No module named ...`) | Đang gọi Python hệ thống thay vì `.venv` | Luôn dùng `..\.venv\Scripts\python.exe` (Windows) hoặc kích hoạt `.venv` trước khi chạy `uvicorn`. |
