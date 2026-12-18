# Kiến trúc Hệ thống — Huế Market GIS (WeMap SDK)

## 1. Tổng quan Kiến trúc

Hệ thống **Huế Market Research & Geographic Information System** được thiết kế theo mô hình **3 tầng (3-Tier Modular WebGIS Architecture)** kết hợp **Dual Spatial Storage Engine** (hỗ trợ đồng thời PostgreSQL + PostGIS qua Docker Compose và chế độ Local R-tree STRtree không cần Docker để dễ dàng chạy chấm bài / kiểm thử trên mọi máy trạm).

```mermaid
flowchart TB
    subgraph DataSources["1. Nguồn dữ liệu thực tế (Public & Official)"]
        S1["sapnhap.bando.com.vn\n(Địa giới 2025 + Dân số 40 xã/phường)"]
        S2["vietnamese-provinces-database\n(Mã hành chính 46_hue · MIT)"]
        S3["Geofabrik Vietnam OSM PBF\n(Giao thông, POI, Doanh nghiệp · ODbL)"]
        S4["WeMap Geocoding API / OSM Nominatim\n(Geocoding có bộ nhớ đệm)"]
    end

    subgraph ETL["2. Python ETL Data Pipeline (pipeline/)"]
        E1["01_collect_boundaries.py"]
        E2["02_collect_osm.py (pyosmium)"]
        E3["03_clean_normalize.py\n(NFC, EPSG:4326, Clip, Dedup)"]
        E4["04_geocode_companies.py\n(Cache JSON + Boundary Check)"]
        E5["05_spatial_join_validate.py\n(Spatial Join + Audit Report)"]
        E6["06_load_postgis.py"]
    end

    subgraph Storage["3. Lưu trữ Không gian (Dual Engine)"]
        DB1[("PostgreSQL 16 + PostGIS 3.4\n(GIST Spatial Indexes · Docker)")]
        DB2[("Processed GeoJSON + CSV\n+ Shapely STRtree (R-tree Local)")]
    end

    subgraph Backend["4. FastAPI REST & Spatial Analytics Engine"]
        API1["Layer APIs\n/province, /wards, /roads, /pois, /companies, /population"]
        API2["Statistics & Search APIs\n/statistics, /statistics/wards/{id}, /search"]
        API3["Market Analysis APIs\n/competitors, /radius, /market-potential"]
    end

    subgraph Frontend["5. React + TypeScript + WeMap GL JS Dashboard"]
        UI1["Header & Unified Search"]
        UI2["Left Sidebar: 6 Layer Toggles & Filters"]
        UI3["WeMap GL JS WebGL Map\n(Clustering, Choropleth, Popups, Radius)"]
        UI4["Right Sidebar: Recharts KPIs & Market Analytics"]
    end

    S1 & S2 --> E1 --> E3
    S3 --> E2 --> E3
    S4 --> E4
    E3 --> E4 --> E5
    E5 --> DB2
    E5 --> E6 --> DB1
    DB1 -.-> Backend
    DB2 --> Backend
    Backend <-->|REST / GeoJSON| Frontend
```

## 2. Chi tiết các thành phần công nghệ

| Thành phần | Công nghệ lựa chọn | Lý do lựa chọn |
|---|---|---|
| **Map Engine (Bắt buộc)** | **WeMap GL JS (`wemap-gl-js@0.0.4`)** | SDK bản đồ WebGL chính thức của WeMap (xây dựng trên kiến trúc Mapbox GL), hỗ trợ native `wemap://` vector styles, `WeStyleSelector`, `WeGeocoder`, GeoJSON clustering, Choropleth, Popup, và tương thích style JSON nền mở khi chưa điền API key. |
| **Frontend** | React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + Recharts | Hiệu năng build nhanh, kiểu dữ liệu chặt chẽ, giao diện GIS Dashboard trực quan, biểu đồ tương tác mượt mà. |
| **Backend** | Python 3 + FastAPI + GeoPandas + Shapely 2 + PyProj | Hệ sinh thái GIS mạnh mẽ nhất trong Python, OpenAPI/Swagger tự động, xác thực tham số Pydantic, tính toán không gian chuẩn hệ tọa độ UTM Zone 48N (`EPSG:32648`). |
| **Spatial Database** | PostgreSQL 16 + PostGIS 3.4 (Docker Compose) **kèm fallback** Local GeoJSON + Shapely `STRtree` (R-tree) | Đáp ứng đầy đủ chuẩn kiến trúc GIS doanh nghiệp (PostGIS GIST index + foreign keys + pg_trgm) đồng thời đảm bảo chạy kiểm thử ngay chỉ bằng 1 lệnh trên máy không chạy Docker. |
| **Data Processing** | Python (`pyosmium`, `geopandas`, `shapely`, `pyproj`, `pandas`, `requests`) | Xử lý nhanh tệp OSM PBF gốc từ Geofabrik (không bị giới hạn timeout Overpass API), hoàn toàn tái thực hiện được (reproducible). |

## 3. Tích hợp WeMap SDK (`wemap-gl-js@0.0.4`)

Đã đối chiếu trực tiếp từ mã nguồn và tài liệu chính thức của package `wemap-gl-js@0.0.4` (`node_modules/wemap-gl-js/README.md` và `dist/wemap-gl.d.ts`):
- **API Key**: Truyền qua `accessToken: import.meta.env.VITE_WEMAP_API_KEY` (đọc từ `.env`, tuyệt đối không hardcode).
- **Chế độ Native WeMap**: Khi có `VITE_WEMAP_API_KEY`, sử dụng trực tiếp hạ tầng `https://apis.wemap.asia/v2` với các style `wemap://osm-bright/style.json`, `wemap://carto/style.json`, `wemap://tomtom-night/style.json`.
- **Chế độ Fallback (không có Key)**: Vẫn khởi tạo WebGL map bằng chính `new wemapgl.Map({...})` kết hợp StyleSpecification JSON (Carto Voyager / OSM / Carto Dark / Esri Satellite) để toàn bộ 6 lớp GeoJSON, clustering, choropleth, popup và khảo sát bán kính hoạt động 100% không gặp lỗi `401 Unauthorized`.
- **Tối ưu hiệu năng bản đồ**:
  - **Marker Clustering**: Bật `cluster: true`, `clusterMaxZoom: 14`, `clusterRadius: 48` trực tiếp trên GPU/WebGL Worker của WeMap GL JS cho cả POI và Doanh nghiệp.
  - **Viewport Bounding Box + Zoom Filtering**: Lớp giao thông (Layer 3) chỉ truy vấn các đoạn đường nằm trong vùng nhìn thấy (`bbox`) và lọc cấp đường theo mức zoom để đảm bảo di chuyển/zoom mượt mà ở 60 FPS.
  - **Spatial Indexing**: Sử dụng PostGIS `GIST` index (khi bật Docker) và `Shapely STRtree` R-tree trên cả WGS84 (`EPSG:4326`) lẫn UTM 48N (`EPSG:32648`).
