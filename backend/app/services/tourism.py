"""Hue tourism points recorded on the map. No inferred spending or footfall."""

from __future__ import annotations

import re
from typing import Any

import pandas as pd
from shapely.geometry import Point

from app.services.spatial_store import SpatialStore, TO_UTM48N_TRANSFORMER, normalize_search

# Known OSM noise names inside tourism_leisure so analytics stay clean
NOISY_TOURISM_NAMES = {"my family", "romanhotel"}

# Generated fallback names produced by pipeline/03_clean_normalize.py when OSM name is missing
GENERATED_FB_FALLBACK_RE = re.compile(
    r"^(?:nha hang,\s*quan an,\s*ca phe|dich vu\s*&\s*ban le khac)\s*\([a-z_]+\)$",
    re.IGNORECASE,
)

# Simple in-memory cache of static ward tourism aggregates keyed by store dataframe identity
_TOURISM_STATIC_CACHE: dict[tuple[int, int, int], dict[str, Any]] = {}

# Major Hue tourism anchor landmarks (verified coordinates from Hue OSM dataset)
HUE_KEY_LANDMARKS: list[dict[str, Any]] = [
    {
        "id": "lm_dai_noi",
        "name": "Hoàng Thành Huế (Đại Nội)",
        "type": "Di sản trọng điểm",
        "active_time": "Cả ngày & mở đêm",
        "ward_code": "19753",
        "ward_name": "Phường Phú Xuân",
        "lon": 107.578127,
        "lat": 16.468973,
        "weight": 1.0,
        "note": "Điểm tham quan hút khách số 1 của Huế, lượng khách ban ngày cực lớn.",
    },
    {
        "id": "lm_cho_dong_ba",
        "name": "Chợ Đông Ba",
        "type": "Ẩm thực & Mua sắm",
        "active_time": "Ban ngày",
        "ward_code": "19753",
        "ward_name": "Phường Phú Xuân",
        "lon": 107.589109,
        "lat": 16.472920,
        "weight": 0.75,
        "note": "Trung tâm mua sắm đặc sản và ẩm thực truyền thống cho cả dân địa phương lẫn du khách.",
    },
    {
        "id": "lm_cau_truong_tien",
        "name": "Cầu Trường Tiền & Bờ Nam",
        "type": "Biểu tượng & Phố đi bộ",
        "active_time": "Cả ngày & đêm",
        "ward_code": "19789",
        "ward_name": "Phường Thuận Hóa",
        "lon": 107.588867,
        "lat": 16.468887,
        "weight": 0.9,
        "note": "Trục kết nối Bờ Bắc – Bờ Nam, cực đông vào buổi tối và cuối tuần.",
    },
    {
        "id": "lm_pho_tay",
        "name": "Khu Phố Tây (Phạm Ngũ Lão)",
        "type": "Lưu trú & Phố đêm",
        "active_time": "Ban đêm",
        "ward_code": "19789",
        "ward_name": "Phường Thuận Hóa",
        "lon": 107.594159,
        "lat": 16.469621,
        "weight": 0.95,
        "note": "Tâm điểm khách quốc tế, khách sạn, quán ăn đêm và bar/pub.",
    },
    {
        "id": "lm_toa_kham",
        "name": "Bến thuyền Tòa Khâm",
        "type": "Du thuyền sông Hương",
        "active_time": "Ban đêm",
        "ward_code": "19789",
        "ward_name": "Phường Thuận Hóa",
        "lon": 107.591834,
        "lat": 16.469608,
        "weight": 0.65,
        "note": "Điểm lên thuyền nghe ca Huế và đi tour sông Hương buổi tối.",
    },
    {
        "id": "lm_thien_mu",
        "name": "Chùa Thiên Mụ",
        "type": "Di sản tâm linh",
        "active_time": "Ban ngày",
        "ward_code": "19774",
        "ward_name": "Phường Kim Long",
        "lon": 107.544663,
        "lat": 16.453169,
        "weight": 0.8,
        "note": "Điểm ghé thăm quen thuộc trên tuyến sông Hương và nhà vườn Kim Long.",
    },
    {
        "id": "lm_lang_tu_duc",
        "name": "Lăng Tự Đức & Làng hương",
        "type": "Di sản lăng tẩm",
        "active_time": "Ban ngày",
        "ward_code": "19813",
        "ward_name": "Phường Thủy Xuân",
        "lon": 107.564586,
        "lat": 16.433181,
        "weight": 0.85,
        "note": "Cụm tham quan lăng tẩm và check-in làng hương Thủy Xuân rất đông khách tour.",
    },
    {
        "id": "lm_lang_khai_dinh",
        "name": "Lăng Khải Định",
        "type": "Di sản lăng tẩm",
        "active_time": "Ban ngày",
        "ward_code": "19813",
        "ward_name": "Phường Thủy Xuân",
        "lon": 107.590179,
        "lat": 16.398871,
        "weight": 0.8,
        "note": "Một trong những lăng tẩm hút khách nhất trên tuyến phía Nam Huế.",
    },
    {
        "id": "lm_lang_co",
        "name": "Vịnh Lăng Cô & Suối Voi",
        "type": "Nghỉ dưỡng biển",
        "active_time": "Cả ngày & đêm",
        "ward_code": "20137",
        "ward_name": "Xã Chân Mây - Lăng Cô",
        "lon": 108.092833,
        "lat": 16.225207,
        "weight": 0.8,
        "note": "Khu resort biển và cửa ngõ đón khách tàu biển quốc tế Chân Mây.",
    },
    {
        "id": "lm_bach_ma",
        "name": "Vườn quốc gia Bạch Mã",
        "type": "Sinh thái thiên nhiên",
        "active_time": "Ban ngày",
        "ward_code": "20107",
        "ward_name": "Xã Phú Lộc",
        "lon": 107.853393,
        "lat": 16.215726,
        "weight": 0.6,
        "note": "Điểm du lịch sinh thái, trekking hút khách trải nghiệm thiên nhiên.",
    },
    {
        "id": "lm_tam_giang",
        "name": "Phá Tam Giang",
        "type": "Sinh thái đầm phá",
        "active_time": "Ban ngày & chiều tối",
        "ward_code": "19873",
        "ward_name": "Phường Phong Quảng",
        "lon": 107.560063,
        "lat": 16.589672,
        "weight": 0.6,
        "note": "Đầm phá lớn nhất Đông Nam Á, nổi tiếng ngắm hoàng hôn và ẩm thực hải sản.",
    },
]

FB_SPECIALTY_PATTERN = re.compile(
    r"(?:bun bo|com hen|banh beo|banh khoai|banh ep|banh loc|banh nam|nem lui|"
    r"che |com cung dinh|am thuc hue|mon hue|dac san|hue food|com nieu|bun thit nuong)",
    re.IGNORECASE,
)
FB_NIGHT_PATTERN = re.compile(r"(?:bar|pub|club|beer|bia|lounge|cocktail|brewery)", re.IGNORECASE)
FB_CAFE_PATTERN = re.compile(r"(?:cafe|ca phe|coffee|tra sua|tea|tiem tra|highlands|phuc long|trung nguyen)", re.IGNORECASE)

def _is_generated_fallback_name(norm_name: str) -> bool:
    return bool(GENERATED_FB_FALLBACK_RE.match(norm_name.strip()))


def classify_fb_segment(name: str, subcategory: str) -> tuple[str, str]:
    sub = str(subcategory or "").strip().lower()
    norm = normalize_search(name)
    use_name = bool(norm) and not _is_generated_fallback_name(norm)

    # 1. Prioritize explicit OSM subcategories first so unnamed fallback strings never misclassify restaurants as cafes
    if sub in {"bar", "pub"}:
        return "night_bar", "Quán đêm, Bar & Pub"
    if sub in {"cafe", "ice_cream"}:
        return "cafe_tea", "Quán cà phê & Trà"
    if sub == "fast_food":
        if use_name and FB_SPECIALTY_PATTERN.search(norm):
            return "hue_specialty", "Đặc sản Huế (Bún bò, Cơm hến, Bánh, Chè)"
        return "fast_food", "Đồ ăn nhanh & Tiện lợi"
    if sub in {"restaurant", "food_court"}:
        if use_name and FB_NIGHT_PATTERN.search(norm):
            return "night_bar", "Quán đêm, Bar & Pub"
        if use_name and FB_SPECIALTY_PATTERN.search(norm):
            return "hue_specialty", "Đặc sản Huế (Bún bò, Cơm hến, Bánh, Chè)"
        return "restaurant_general", "Nhà hàng & Quán ăn"

    # 2. Fallback keyword matching only for generic/unknown subcategories with real names
    if use_name and FB_NIGHT_PATTERN.search(norm):
        return "night_bar", "Quán đêm, Bar & Pub"
    if use_name and FB_CAFE_PATTERN.search(norm):
        return "cafe_tea", "Quán cà phê & Trà"
    if use_name and FB_SPECIALTY_PATTERN.search(norm):
        return "hue_specialty", "Đặc sản Huế (Bún bò, Cơm hến, Bánh, Chè)"
    return "restaurant_general", "Nhà hàng & Quán ăn"


def _clean_tourism_pois(pois_df: pd.DataFrame) -> pd.DataFrame:
    if pois_df.empty:
        return pois_df.copy()
    names_norm = pois_df["name"].fillna("").map(normalize_search)
    is_noise = (pois_df["category"] == "tourism_leisure") & names_norm.isin(NOISY_TOURISM_NAMES)
    return pois_df.loc[~is_noise].copy()


def _get_static_tourism_aggregates(store: SpatialStore) -> dict[str, Any]:
    cache_key = (id(store.pois_gdf), len(store.pois_gdf), len(store.wards_gdf))
    cached = _TOURISM_STATIC_CACHE.get(cache_key)
    if cached is not None:
        return cached

    pois_clean = _clean_tourism_pois(store.pois_gdf)
    fb_df = pois_clean[pois_clean["category"] == "food_beverage"].copy()
    accom_df = pois_clean[pois_clean["category"] == "accommodation"]
    attr_df = pois_clean[pois_clean["category"] == "tourism_leisure"]

    fb_segments_counts: dict[str, dict[str, Any]] = {}
    if not fb_df.empty:
        segs = fb_df.apply(lambda r: classify_fb_segment(r["name"], r["subcategory"]), axis=1)
        fb_df["fb_segment_key"] = [s[0] for s in segs]
        fb_df["fb_segment_label"] = [s[1] for s in segs]
        for (seg_key, seg_label), grp in fb_df.groupby(["fb_segment_key", "fb_segment_label"]):
            fb_segments_counts[str(seg_key)] = {
                "key": str(seg_key),
                "label": str(seg_label),
                "count": int(len(grp)),
            }
    fb_segments = sorted(fb_segments_counts.values(), key=lambda x: x["count"], reverse=True)

    result = {
        "fb_count": int(len(fb_df)),
        "accom_count": int(len(accom_df)),
        "attr_count": int(len(attr_df)),
        "fb_segments": fb_segments,
        "fb_by_ward": fb_df.groupby("ward_code").size().to_dict() if not fb_df.empty else {},
        "accom_by_ward": accom_df.groupby("ward_code").size().to_dict() if not accom_df.empty else {},
        "attr_by_ward": attr_df.groupby("ward_code").size().to_dict() if not attr_df.empty else {},
        "poi_count_by_ward": pois_clean.groupby("ward_code").size().to_dict() if not pois_clean.empty else {},
    }
    if len(_TOURISM_STATIC_CACHE) > 8:
        _TOURISM_STATIC_CACHE.clear()
    _TOURISM_STATIC_CACHE[cache_key] = result
    return result


def analyze_tourism_overview(store: SpatialStore) -> dict[str, Any]:
    agg = _get_static_tourism_aggregates(store)
    wards = []
    for _, row in store.wards_gdf.iterrows():
        wc = str(row["ward_code"])
        food = int(agg["fb_by_ward"].get(wc, 0))
        lodging = int(agg["accom_by_ward"].get(wc, 0))
        attractions = int(agg["attr_by_ward"].get(wc, 0))
        wards.append({
            "ward_code": wc, "ward_name": str(row["name"]),
            "food_count": food, "accommodation_count": lodging,
            "attraction_count": attractions, "tourism_poi_count": food + lodging + attractions,
        })
    wards.sort(key=lambda w: -w["tourism_poi_count"])
    highest = max((w["tourism_poi_count"] for w in wards), default=0)
    for w in wards:
        w["poi_index"] = round(100 * w["tourism_poi_count"] / highest, 1) if highest else 0

    landmarks_geojson = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "id": lm["id"],
                "properties": {
                    "id": lm["id"],
                    "name": lm["name"],
                    "type": lm["type"],
                    "active_time": lm["active_time"],
                    "ward_code": lm["ward_code"],
                    "ward_name": lm["ward_name"],
                    "note": lm["note"],
                },
                "geometry": {
                    "type": "Point",
                    "coordinates": [lm["lon"], lm["lat"]],
                },
            }
            for lm in HUE_KEY_LANDMARKS
        ],
    }

    return {
        "wards": wards, "landmarks_geojson": landmarks_geojson,
        "fb_segments": agg["fb_segments"],
        "kpis": {
            "food_beverage_count": agg["fb_count"], "accommodation_count": agg["accom_count"],
            "attraction_count": agg["attr_count"],
            "total_tourism_pois": agg["fb_count"] + agg["accom_count"] + agg["attr_count"],
        },
    }


def compute_radius_tourism_context(lon: float, lat: float, pois_in: pd.DataFrame) -> dict[str, Any]:
    pois_clean = _clean_tourism_pois(pois_in)
    fb_in = pois_clean[pois_clean["category"] == "food_beverage"]
    accom_in = pois_clean[pois_clean["category"] == "accommodation"]
    attr_in = pois_clean[pois_clean["category"] == "tourism_leisure"]

    # Nearest 3 key Hue tourism landmarks (metric distance on UTM 48N)
    cx, cy = TO_UTM48N_TRANSFORMER.transform(lon, lat)
    center_utm = Point(cx, cy)
    nearest_landmarks = []
    for lm in HUE_KEY_LANDMARKS:
        lx, ly = TO_UTM48N_TRANSFORMER.transform(lm["lon"], lm["lat"])
        dist_m = round(float(center_utm.distance(Point(lx, ly))), 0)
        nearest_landmarks.append({
            "id": lm["id"],
            "name": lm["name"],
            "type": lm["type"],
            "active_time": lm["active_time"],
            "distance_m": int(dist_m),
            "distance_km": round(dist_m / 1000.0, 2),
        })
    nearest_landmarks.sort(key=lambda x: x["distance_m"])
    nearest_top3 = nearest_landmarks[:3]

    # F&B segment mix inside radius
    fb_seg_counts: dict[str, dict[str, Any]] = {}
    if not fb_in.empty:
        for _, r in fb_in.iterrows():
            key, label = classify_fb_segment(r["name"], r["subcategory"])
            entry = fb_seg_counts.setdefault(key, {"key": key, "label": label, "count": 0})
            entry["count"] += 1
    fb_segments = sorted(fb_seg_counts.values(), key=lambda x: x["count"], reverse=True)

    return {
        "nearby_accommodations": len(accom_in),
        "nearby_attractions": len(attr_in),
        "nearby_fb_count": len(fb_in),
        "fb_segments": fb_segments,
        "nearest_landmarks": nearest_top3,
    }
