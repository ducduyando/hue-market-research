"""Hue Tourism, F&B & Customer Spending Analytics Engine (2025).

Grounded in:
- Real processed GIS layers (40 post-2025 wards, 2,067 POIs, 343 companies, official 2025 population).
- Published 2025 Hue City macro tourism figures (Hue Department of Tourism / National Tourism Year 2025):
  ~6.3M total visitors (~1.9M international, ~4.4M domestic), >13,000 billion VND revenue, ~2.1M VND/visitor.

Clearly distinguishes official macro/population figures from model-estimated ward/radius distributions.
"""

from __future__ import annotations

import math
import re
from typing import Any

import pandas as pd
from shapely.geometry import Point

from app.services.spatial_store import SpatialStore, TO_UTM48N_TRANSFORMER, normalize_search

# Official 2025 macro reference figures for Hue City (Hue Department of Tourism / National Tourism Year 2025)
HUE_TOURISM_MACRO_2025 = {
    "year": 2025,
    "total_visitors": 6_300_000,
    "international_visitors": 1_900_000,
    "domestic_visitors": 4_400_000,
    "international_share_pct": 30.0,
    "total_revenue_bn_vnd": 13_000.0,
    "avg_spend_million_vnd": 2.1,
    "avg_stay_days": 2.1,
    "source": "Sở Du lịch TP. Huế & Năm Du lịch Quốc gia Huế 2025",
}

# Official Dec 2026 macro momentum benchmarks (growth context only; map allocation remains anchored to verified 2025 baseline)
HUE_TOURISM_MOMENTUM_2026 = {
    "year": 2026,
    "grdp_growth_pct": 10.02,
    "grdp_per_capita_usd": 3500,
    "estimated_visitors": 7_500_000,
    "international_visitors": 2_500_000,
    "estimated_revenue_bn_vnd": 20_000.0,
    "peak_occupancy_pct_range": [95, 100],
    "note": "Số liệu vĩ mô 2026 làm bối cảnh tăng trưởng; phân bổ bản đồ giữ chuẩn mốc 2025 đã kiểm chứng.",
}

# 3 strategic growth poles of centrally-governed Hue City aggregated from the 5 TOURISM_CLUSTERS
GROWTH_POLES: list[dict[str, Any]] = [
    {
        "id": "pole_core_heritage",
        "name": "Cực 1: Lõi Di sản & Kinh tế đêm",
        "color": "#EA580C",
        "cluster_ids": ["heritage_core", "night_hospitality", "tombs_gateway"],
        "highlight": "Phố đêm, di sản, khách quốc tế · Thuê 15–100 tr/th",
        "focus_ward_code": "19789",
    },
    {
        "id": "pole_chan_may_lang_co",
        "name": "Cực 2: Chân Mây – Lăng Cô",
        "color": "#0D9488",
        "cluster_ids": ["lang_co_eco"],
        "highlight": "Cảng biển, nghỉ dưỡng quốc tế, Khu TM tự do · Mặt bằng còn rộng",
        "focus_ward_code": "20137",
    },
    {
        "id": "pole_tam_giang_coast",
        "name": "Cực 3: Biển & Đầm phá Tam Giang",
        "color": "#2563EB",
        "cluster_ids": ["lagoon_beach"],
        "highlight": "Cầu cửa biển Thuận An, cầu vượt phá, sinh thái · Vốn nhẹ",
        "focus_ward_code": "19900",
    },
]

# Monthly local F&B + daily service spending reference (million VND / resident / month)
LOCAL_MONTHLY_SPEND_MILLION = {
    "urban_core": 2.8,  # Wards with density >= 2,500 people/km2
    "urban_sub": 2.1,   # Other Phuong
    "rural": 1.5,       # Xa
}

# Known OSM noise names inside tourism_leisure so analytics stay clean
NOISY_TOURISM_NAMES = {"my family", "romanhotel"}

# Generated fallback names produced by pipeline/03_clean_normalize.py when OSM name is missing
GENERATED_FB_FALLBACK_RE = re.compile(
    r"^(?:nha hang,\s*quan an,\s*ca phe|dich vu\s*&\s*ban le khac)\s*\([a-z_]+\)$",
    re.IGNORECASE,
)

# Simple in-memory cache of static ward tourism aggregates keyed by store dataframe identity
_TOURISM_STATIC_CACHE: dict[tuple[int, int, int], dict[str, Any]] = {}

# 5 strategic Hue tourism clusters covering all 40 post-2025 wards
TOURISM_CLUSTERS: list[dict[str, Any]] = [
    {
        "id": "heritage_core",
        "name": "Lõi Di sản Kinh thành",
        "short_name": "Kinh thành",
        "color": "#B45309",
        "peak_time": "Ban ngày",
        "highlight": "Đại Nội, Chợ Đông Ba, Chùa Thiên Mụ — hút khách tham quan ban ngày rất lớn.",
        "ward_codes": ["19753", "19774", "19804", "20014"],
    },
    {
        "id": "night_hospitality",
        "name": "Trung tâm Lưu trú & Phố đêm",
        "short_name": "Bờ Nam & Phố đêm",
        "color": "#DC2626",
        "peak_time": "Cả ngày & đêm",
        "highlight": "Phố Tây, Cầu Trường Tiền, Bến Tòa Khâm — tập trung nhiều khách sạn và quán đêm nhất.",
        "ward_codes": ["19789", "19777", "19815", "19930", "19909"],
    },
    {
        "id": "tombs_gateway",
        "name": "Vành đai Lăng tẩm & Phú Bài",
        "short_name": "Lăng tẩm & Phú Bài",
        "color": "#7C3AED",
        "peak_time": "Ban ngày",
        "highlight": "Lăng Tự Đức, Lăng Khải Định, làng hương Thủy Xuân và cửa ngõ sân bay Phú Bài.",
        "ward_codes": ["19813", "19960", "19969", "19975", "19996", "20017", "20035"],
    },
    {
        "id": "lagoon_beach",
        "name": "Biển Thuận An & Phá Tam Giang",
        "short_name": "Biển & Đầm phá",
        "color": "#0284C7",
        "peak_time": "Ban ngày & chiều tối",
        "highlight": "Bãi biển Thuận An, đầm phá Tam Giang — mạnh về hải sản và du lịch sinh thái nước.",
        "ward_codes": [
            "19900", "19942", "19945", "19918", "19867", "19873",
            "19885", "19819", "19828", "19831", "19858",
        ],
    },
    {
        "id": "lang_co_eco",
        "name": "Vịnh Lăng Cô & Sinh thái Bạch Mã",
        "short_name": "Lăng Cô & Bạch Mã",
        "color": "#059669",
        "peak_time": "Nghỉ dưỡng cả ngày",
        "highlight": "Vịnh Lăng Cô, Suối Voi, VQG Bạch Mã, du lịch cộng đồng A Lưới — khách nghỉ dưỡng chi tiêu cao.",
        "ward_codes": [
            "20137", "20107", "20122", "20131", "20140", "20161",
            "20179", "20182", "20044", "20050", "20056", "20071", "20101",
        ],
    },
]

WARD_TO_CLUSTER: dict[str, dict[str, Any]] = {
    code: cluster
    for cluster in TOURISM_CLUSTERS
    for code in cluster["ward_codes"]
}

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

SEASON_CONFIG: dict[str, dict[str, Any]] = {
    "all": {
        "label": "Cả năm (trung bình)",
        "visitor_multiplier": 1.0,
        "spend_multiplier": 1.0,
        "note": "Mức bình quân cả năm dựa trên tổng lượng khách và doanh thu du lịch 2025.",
    },
    "peak": {
        "label": "Mùa lễ hội & cao điểm (T1–T8)",
        "visitor_multiplier": 1.25,
        "spend_multiplier": 1.1,
        "note": "Mùa nắng, lễ hội Festival và du lịch hè — khách và chi tiêu tăng mạnh hơn bình quân.",
    },
    "rainy": {
        "label": "Mùa mưa Huế (T9–T12)",
        "visitor_multiplier": 0.65,
        "spend_multiplier": 0.92,
        "note": "Mùa mưa đặc trưng của Huế — khách tham quan ngoài trời giảm, khu đông dân địa phương giữ doanh thu ổn định hơn.",
    },
}

TIME_OF_DAY_CONFIG: dict[str, dict[str, Any]] = {
    "all": {
        "label": "Cả ngày",
        "w_accom": 0.36,
        "w_attraction": 0.32,
        "w_fb": 0.24,
        "w_road": 0.08,
    },
    "day": {
        "label": "Ban ngày (Tham quan & Ăn trưa)",
        "w_accom": 0.16,
        "w_attraction": 0.52,
        "w_fb": 0.24,
        "w_road": 0.08,
    },
    "night": {
        "label": "Ban đêm (Lưu trú & Phố đêm)",
        "w_accom": 0.54,
        "w_attraction": 0.10,
        "w_fb": 0.30,
        "w_road": 0.06,
    },
}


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


def _ward_local_monthly_spend_million(row: pd.Series) -> float:
    density = float(row.get("density", 0.0) or 0.0)
    unit_type = str(row.get("unit_type", "Phường") or "Phường")
    if density >= 2500:
        return LOCAL_MONTHLY_SPEND_MILLION["urban_core"]
    if unit_type == "Phường":
        return LOCAL_MONTHLY_SPEND_MILLION["urban_sub"]
    return LOCAL_MONTHLY_SPEND_MILLION["rural"]


def _estimate_ward_local_spending_bn(row: pd.Series) -> float:
    pop = int(row.get("population", 0) or 0)
    monthly_million = _ward_local_monthly_spend_million(row)
    # Annual local F&B + daily consumer service spending in billion VND
    return round((pop * monthly_million * 12.0) / 1000.0, 2)


def _service_gap_assessment(
    accom: int,
    fb: int,
    attr: int,
    pop: int,
    total_pois: int,
    visitors_year: int,
) -> tuple[str, str]:
    # Check insufficient data FIRST before applying opportunity rules
    if total_pois < 5:
        return (
            "Dữ liệu bản đồ còn thưa",
            "Ghi nhận dưới 5 điểm trên bản đồ mở — cần đi khảo sát thực tế trước khi quyết định đầu tư.",
        )
    if (fb + accom + attr) == 0:
        return (
            "Dữ liệu du lịch còn thưa",
            "Chưa ghi nhận quán ăn, chỗ ở hay điểm tham quan trên bản đồ mở — cần đi khảo sát thực tế trước khi quyết định đầu tư.",
        )
    if attr >= 15 and accom <= 10:
        return (
            "Ít chỗ ở được ghi nhận quanh cụm di sản",
            "Nhiều điểm di sản/tham quan nhưng ít cơ sở lưu trú trên bản đồ — đáng khảo sát cho homestay nhỏ & quán ăn trưa (cần kiểm tra quy hoạch bảo tồn).",
        )
    if (attr >= 8 or visitors_year >= 180_000) and fb < 55:
        return (
            "Ít quán ăn & điểm dừng chân",
            "Nằm gần tuyến tham quan hút khách nhưng số quán ăn/cà phê ghi nhận còn thưa — đáng khảo sát cho mô hình phục vụ khách tour & khách lẻ.",
        )
    if accom >= 50 and fb >= 200:
        return (
            "Sôi động nhất — Cạnh tranh cao",
            "Tập trung nhiều chỗ ở và quán xá nhất Huế — lượng khách cao nhưng cạnh tranh gắt, cần kiểm tra kỹ giá thuê và lượng khách mùa mưa.",
        )
    if pop >= 40_000 and (fb + accom) < 25:
        return (
            "Đông dân nhưng ít điểm dịch vụ",
            "Dân số tại chỗ đông và có tiềm năng kết hợp biển/đầm phá, nhưng quán ăn và chỗ ở ghi nhận trên bản đồ còn ít.",
        )
    return (
        "Cân bằng dân cư & du lịch",
        "Có sẵn dân cư ổn định và lượng quán ăn vừa phải — nên khảo sát thêm nhu cầu thực tế theo khung giờ.",
    )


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


def analyze_tourism_overview(
    store: SpatialStore,
    season: str = "all",
    time_of_day: str = "all",
    avg_spend_million: float = 2.1,
    intl_share_pct: float = 30.0,
) -> dict[str, Any]:
    season_key = season if season in SEASON_CONFIG else "all"
    time_key = time_of_day if time_of_day in TIME_OF_DAY_CONFIG else "all"
    season_cfg = SEASON_CONFIG[season_key]
    time_cfg = TIME_OF_DAY_CONFIG[time_key]

    avg_spend_million = max(0.5, min(10.0, float(avg_spend_million)))
    intl_share_pct = max(0.0, min(80.0, float(intl_share_pct)))

    agg = _get_static_tourism_aggregates(store)
    fb_segments = agg["fb_segments"]
    fb_by_ward = agg["fb_by_ward"]
    accom_by_ward = agg["accom_by_ward"]
    attr_by_ward = agg["attr_by_ward"]
    poi_count_by_ward = agg["poi_count_by_ward"]

    # Extra landmark anchor boost per ward
    landmark_boost_by_ward: dict[str, float] = {}
    for lm in HUE_KEY_LANDMARKS:
        wc = lm["ward_code"]
        time_bonus = 1.0
        if time_key == "day" and "Ban đêm" == lm["active_time"]:
            time_bonus = 0.25
        elif time_key == "night" and "Ban ngày" == lm["active_time"]:
            time_bonus = 0.25
        landmark_boost_by_ward[wc] = landmark_boost_by_ward.get(wc, 0.0) + lm["weight"] * time_bonus

    # Compute Tourism Attraction & Spending gravity weight per ward
    wards = store.wards_gdf.copy()
    raw_weights: list[float] = []
    ward_meta_rows: list[dict[str, Any]] = []

    max_accom = max(accom_by_ward.values(), default=1) or 1
    max_attr = max(attr_by_ward.values(), default=1) or 1
    max_fb = max(fb_by_ward.values(), default=1) or 1
    max_road = (
        float(wards["road_density_km_per_km2"].max())
        if (not wards.empty and "road_density_km_per_km2" in wards.columns)
        else 1.0
    )
    max_road = max(max_road, 0.1)

    for _, row in wards.iterrows():
        wc = str(row["ward_code"])
        fb_cnt = int(fb_by_ward.get(wc, 0))
        accom_cnt = int(accom_by_ward.get(wc, 0))
        attr_cnt = int(attr_by_ward.get(wc, 0))
        lm_boost = float(landmark_boost_by_ward.get(wc, 0.0))

        # Log-scaled normalized attraction factors so outer hubs (Lang Co, Bach Ma, Tam Giang) remain visible
        s_accom = math.log1p(accom_cnt) / math.log1p(max_accom)
        s_attr = math.log1p(attr_cnt + lm_boost * 6.0) / math.log1p(max_attr + 12.0)
        s_fb = math.log1p(fb_cnt) / math.log1p(max_fb)
        road_density = float(row.get("road_density_km_per_km2", 1.0) or 1.0)
        s_road = math.log1p(road_density) / math.log1p(max_road)

        # Combine weighted signals (square slightly so real tourism hubs carry realistic visitor share)
        linear_signal = (
            time_cfg["w_accom"] * s_accom
            + time_cfg["w_attraction"] * s_attr
            + time_cfg["w_fb"] * s_fb
            + time_cfg["w_road"] * s_road
        )
        # Wards with zero tourism POIs and zero landmarks receive 0 attributed tourist volume (no synthetic floor)
        has_tourism = (fb_cnt + accom_cnt + attr_cnt) > 0 or lm_boost > 0
        gravity = (linear_signal ** 1.8) * (1.0 + 0.35 * lm_boost) if has_tourism else 0.0

        raw_weights.append(gravity)
        ward_meta_rows.append({
            "row": row,
            "ward_code": wc,
            "fb_count": fb_cnt,
            "accom_count": accom_cnt,
            "attr_count": attr_cnt,
            "total_pois": int(poi_count_by_ward.get(wc, 0)),
            "gravity": gravity,
        })

    total_gravity = sum(raw_weights) or 1.0

    # Adjusted annual tourism totals based on user-selected season & assumptions
    # International visitors spend ~1.8x domestic visitors on average
    intl_ratio = intl_share_pct / 100.0
    baseline_mix_factor = 0.30 * 1.8 + 0.70 * 1.0
    current_mix_factor = intl_ratio * 1.8 + (1.0 - intl_ratio) * 1.0
    mix_spend_adjustment = current_mix_factor / baseline_mix_factor

    annual_visitors_scenario = int(round(HUE_TOURISM_MACRO_2025["total_visitors"] * season_cfg["visitor_multiplier"]))
    effective_avg_spend_million = round(
        avg_spend_million * season_cfg["spend_multiplier"] * mix_spend_adjustment,
        2,
    )
    annual_tourist_spending_bn = round((annual_visitors_scenario * effective_avg_spend_million) / 1000.0, 1)

    ward_results: list[dict[str, Any]] = []

    for item in ward_meta_rows:
        row = item["row"]
        wc = item["ward_code"]
        share = item["gravity"] / total_gravity
        est_visitors = int(round(annual_visitors_scenario * share))
        est_tourist_spend_bn = round(annual_tourist_spending_bn * share, 2)
        est_local_spend_bn = _estimate_ward_local_spending_bn(row)
        total_spend_bn = round(est_tourist_spend_bn + est_local_spend_bn, 2)

        tourist_share_pct = round(
            (est_tourist_spend_bn / total_spend_bn) * 100.0, 1
        ) if total_spend_bn > 0 else 0.0

        # Stability during Hue's rainy season (check data sufficiency first!)
        if item["total_pois"] < 5 or (item["fb_count"] + item["accom_count"] + item["attr_count"]) == 0:
            rainy_stability = "Chưa đủ dữ liệu trên bản đồ"
        elif tourist_share_pct <= 25.0:
            rainy_stability = "Nền dân cư lớn (ít phụ thuộc mùa du lịch)"
        elif tourist_share_pct <= 55.0:
            rainy_stability = "Cân bằng giữa dân địa phương & du khách"
        else:
            rainy_stability = "Phụ thuộc mạnh vào mùa du lịch"

        gap_label, gap_advice = _service_gap_assessment(
            accom=item["accom_count"],
            fb=item["fb_count"],
            attr=item["attr_count"],
            pop=int(row.get("population", 0) or 0),
            total_pois=item["total_pois"],
            visitors_year=est_visitors,
        )

        cluster = WARD_TO_CLUSTER.get(wc, TOURISM_CLUSTERS[0])
        geom = row.get("geometry")
        fallback_lon = float(geom.centroid.x) if geom is not None and not geom.is_empty else 107.5905
        fallback_lat = float(geom.centroid.y) if geom is not None and not geom.is_empty else 16.4637
        ward_results.append({
            "ward_code": wc,
            "ward_name": str(row.get("name", wc)),
            "unit_type": str(row.get("unit_type", "Phường")),
            "cluster_id": cluster["id"],
            "cluster_name": cluster["name"],
            "population": int(row.get("population", 0) or 0),
            "density": float(row.get("density", 0.0) or 0.0),
            "area_km2": float(row.get("area_km2", 1.0) or 1.0),
            "food_count": item["fb_count"],
            "accommodation_count": item["accom_count"],
            "attraction_count": item["attr_count"],
            "tourism_poi_count": item["fb_count"] + item["accom_count"] + item["attr_count"],
            "estimated_visitors_year": est_visitors,
            "estimated_visitors_month": int(round(est_visitors / 12.0)),
            "estimated_tourist_spending_bn": est_tourist_spend_bn,
            "estimated_local_spending_bn": est_local_spend_bn,
            "total_spending_bn": total_spend_bn,
            "tourist_spending_share_pct": tourist_share_pct,
            "rainy_season_stability": rainy_stability,
            "service_gap_label": gap_label,
            "service_gap_advice": gap_advice,
            "centroid_lon": float(row.get("centroid_lon", fallback_lon) or fallback_lon),
            "centroid_lat": float(row.get("centroid_lat", fallback_lat) or fallback_lat),
        })

    # Normalize tourism spending score [0..100] with log1p so the map choropleth shows clear contrast
    log_spends = [math.log1p(w["estimated_tourist_spending_bn"]) for w in ward_results]
    min_ls = min(log_spends) if log_spends else 0.0
    max_ls = max(log_spends) if log_spends else 1.0
    span_ls = max(max_ls - min_ls, 1e-6)

    for idx, w in enumerate(ward_results):
        score = round(((log_spends[idx] - min_ls) / span_ls) * 100.0, 1)
        w["tourism_spending_score"] = score

    ward_results.sort(key=lambda x: x["estimated_tourist_spending_bn"], reverse=True)
    for rank, w in enumerate(ward_results, start=1):
        w["tourism_rank"] = rank

    # Aggregate 5 clusters
    cluster_summaries = []
    for cluster in TOURISM_CLUSTERS:
        members = [w for w in ward_results if w["cluster_id"] == cluster["id"]]
        c_visitors = sum(w["estimated_visitors_year"] for w in members)
        c_tourist_bn = round(sum(w["estimated_tourist_spending_bn"] for w in members), 1)
        c_local_bn = round(sum(w["estimated_local_spending_bn"] for w in members), 1)
        c_pop = sum(w["population"] for w in members)
        c_fb = sum(w["food_count"] for w in members)
        c_accom = sum(w["accommodation_count"] for w in members)
        c_attr = sum(w["attraction_count"] for w in members)
        top_member = members[0] if members else None
        cluster_summaries.append({
            "id": cluster["id"],
            "name": cluster["name"],
            "short_name": cluster["short_name"],
            "color": cluster["color"],
            "peak_time": cluster["peak_time"],
            "highlight": cluster["highlight"],
            "ward_count": len(members),
            "population": c_pop,
            "food_count": c_fb,
            "accommodation_count": c_accom,
            "attraction_count": c_attr,
            "estimated_visitors_year": c_visitors,
            "estimated_tourist_spending_bn": c_tourist_bn,
            "estimated_local_spending_bn": c_local_bn,
            "total_spending_bn": round(c_tourist_bn + c_local_bn, 1),
            "focus_ward_code": top_member["ward_code"] if top_member else None,
            "focus_lon": top_member["centroid_lon"] if top_member else 107.5905,
            "focus_lat": top_member["centroid_lat"] if top_member else 16.4637,
        })
    cluster_summaries.sort(key=lambda x: x["estimated_tourist_spending_bn"], reverse=True)

    # Aggregate 3 strategic growth poles from the 5 clusters / 40 wards so totals stay consistent
    ward_by_code = {w["ward_code"]: w for w in ward_results}
    growth_pole_summaries = []
    for pole in GROWTH_POLES:
        pole_cluster_ids = set(pole["cluster_ids"])
        members = [w for w in ward_results if w["cluster_id"] in pole_cluster_ids]
        p_visitors = sum(w["estimated_visitors_year"] for w in members)
        p_tourist_bn = round(sum(w["estimated_tourist_spending_bn"] for w in members), 1)
        p_local_bn = round(sum(w["estimated_local_spending_bn"] for w in members), 1)
        focus_ward = ward_by_code.get(pole["focus_ward_code"]) or (members[0] if members else None)
        growth_pole_summaries.append({
            "id": pole["id"],
            "name": pole["name"],
            "color": pole["color"],
            "cluster_ids": list(pole["cluster_ids"]),
            "highlight": pole["highlight"],
            "ward_count": len(members),
            "population": sum(w["population"] for w in members),
            "food_count": sum(w["food_count"] for w in members),
            "accommodation_count": sum(w["accommodation_count"] for w in members),
            "attraction_count": sum(w["attraction_count"] for w in members),
            "estimated_visitors_year": p_visitors,
            "estimated_tourist_spending_bn": p_tourist_bn,
            "estimated_local_spending_bn": p_local_bn,
            "total_spending_bn": round(p_tourist_bn + p_local_bn, 1),
            "focus_ward_code": focus_ward["ward_code"] if focus_ward else pole["focus_ward_code"],
            "focus_lon": focus_ward["centroid_lon"] if focus_ward else 107.5905,
            "focus_lat": focus_ward["centroid_lat"] if focus_ward else 16.4637,
        })

    # Highlight top actionable opportunities / service gaps
    priority_gap_labels = {
        "Ít chỗ ở được ghi nhận quanh cụm di sản",
        "Ít quán ăn & điểm dừng chân",
        "Đông dân nhưng ít điểm dịch vụ",
        "Sôi động nhất — Cạnh tranh cao",
    }
    service_gaps = [
        {
            "ward_code": w["ward_code"],
            "ward_name": w["ward_name"],
            "cluster_name": w["cluster_name"],
            "gap_label": w["service_gap_label"],
            "advice": w["service_gap_advice"],
            "food_count": w["food_count"],
            "accommodation_count": w["accommodation_count"],
            "attraction_count": w["attraction_count"],
            "estimated_visitors_year": w["estimated_visitors_year"],
            "estimated_tourist_spending_bn": w["estimated_tourist_spending_bn"],
        }
        for w in ward_results
        if w["service_gap_label"] in priority_gap_labels
    ][:6]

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

    spending_breakdown = [
        {"category": "Lưu trú (Khách sạn, Homestay)", "share_pct": 32, "estimated_bn": round(annual_tourist_spending_bn * 0.32, 1)},
        {"category": "Ăn uống, Cà phê & Đặc sản", "share_pct": 28, "estimated_bn": round(annual_tourist_spending_bn * 0.28, 1)},
        {"category": "Mua sắm đặc sản & Di chuyển", "share_pct": 24, "estimated_bn": round(annual_tourist_spending_bn * 0.24, 1)},
        {"category": "Vé tham quan & Trải nghiệm", "share_pct": 16, "estimated_bn": round(annual_tourist_spending_bn * 0.16, 1)},
    ]

    return {
        "macro_2025": HUE_TOURISM_MACRO_2025,
        "macro_2026": HUE_TOURISM_MOMENTUM_2026,
        "finance_season_definition": {
            "peak_months": [1, 2, 3, 4, 5, 6, 7, 8],
            "rainy_months": [9, 10, 11, 12],
            "method": "editable_stress_scenario",
        },
        "scenario": {
            "season": season_key,
            "season_label": season_cfg["label"],
            "season_note": season_cfg["note"],
            "time_of_day": time_key,
            "time_of_day_label": time_cfg["label"],
            "avg_spend_million_vnd": avg_spend_million,
            "effective_avg_spend_million_vnd": effective_avg_spend_million,
            "intl_share_pct": intl_share_pct,
            "estimated_annual_visitors": annual_visitors_scenario,
            "estimated_monthly_visitors": int(round(annual_visitors_scenario / 12.0)),
            "estimated_annual_tourist_spending_bn": annual_tourist_spending_bn,
            "estimated_monthly_tourist_spending_bn": round(annual_tourist_spending_bn / 12.0, 1),
        },
        "kpis": {
            "total_tourism_pois": int(agg["fb_count"] + agg["accom_count"] + agg["attr_count"]),
            "food_beverage_count": int(agg["fb_count"]),
            "accommodation_count": int(agg["accom_count"]),
            "attraction_count": int(agg["attr_count"]),
            "total_population": int(wards["population"].sum()),
        },
        "assumptions_note": (
            "Số liệu 6,3 triệu khách và >13.000 tỷ (2025) là mốc tham khảo toàn TP. Huế (Sở Du lịch TP. Huế). "
            "Tỷ trọng cơ cấu chi tiêu (32/28/24/16%), hệ số khách quốc tế và mức phân bổ từng xã/phường là "
            "giả định minh họa để bạn so sánh khu vực — KHÔNG phải doanh thu thực tế hay cam kết lợi nhuận."
        ),
        "spending_breakdown": spending_breakdown,
        "fb_segments": fb_segments,
        "clusters": cluster_summaries,
        "growth_poles": growth_pole_summaries,
        "service_gaps": service_gaps,
        "wards": ward_results,
        "landmarks_geojson": landmarks_geojson,
    }


def compute_radius_tourism_context(
    store: SpatialStore,
    lon: float,
    lat: float,
    pois_in: pd.DataFrame,
    intersecting_wards: list[dict[str, Any]],
    estimated_population: int,
    season: str = "all",
    time_of_day: str = "all",
    avg_spend_million: float = 2.1,
    intl_share_pct: float = 30.0,
) -> dict[str, Any]:
    """Build scenario-consistent, easy-to-understand tourism & spending context for a radius survey point."""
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

    # Use active tourism scenario AND blend real in-circle tourism activity with exact areal share
    overview = analyze_tourism_overview(
        store,
        season=season,
        time_of_day=time_of_day,
        avg_spend_million=avg_spend_million,
        intl_share_pct=intl_share_pct,
    )
    ward_by_code = {w["ward_code"]: w for w in overview["wards"]}
    wards_indexed = store.wards_gdf.set_index("ward_code") if "ward_code" in store.wards_gdf.columns else None

    fb_in_by_ward = fb_in.groupby("ward_code").size().to_dict() if not fb_in.empty and "ward_code" in fb_in.columns else {}
    accom_in_by_ward = accom_in.groupby("ward_code").size().to_dict() if not accom_in.empty and "ward_code" in accom_in.columns else {}
    attr_in_by_ward = attr_in.groupby("ward_code").size().to_dict() if not attr_in.empty and "ward_code" in attr_in.columns else {}

    def _estimate_monthly_tourist_bn(target_ward_by_code: dict[str, dict[str, Any]]) -> float:
        total = 0.0
        for iw in intersecting_wards:
            wc = str(iw["ward_code"])
            w_info = target_ward_by_code.get(wc)
            area_share = float(iw.get("_exact_share", float(iw["overlap_pct"]) / 100.0))
            if w_info and w_info["estimated_tourist_spending_bn"] > 0:
                ward_activity = (
                    w_info["accommodation_count"] * 2.0
                    + w_info["attraction_count"] * 1.2
                    + w_info["food_count"] * 0.5
                )
                in_circle_activity = (
                    int(accom_in_by_ward.get(wc, 0)) * 2.0
                    + int(attr_in_by_ward.get(wc, 0)) * 1.2
                    + int(fb_in_by_ward.get(wc, 0)) * 0.5
                )
                if ward_activity > 0:
                    poi_share = min(1.0, in_circle_activity / ward_activity)
                    # Weight real in-circle tourism businesses heavily (75%) + land overlap (25%)
                    effective_share = 0.75 * poi_share + 0.25 * area_share
                else:
                    effective_share = area_share
                total += (w_info["estimated_tourist_spending_bn"] / 12.0) * effective_share
        return total

    monthly_tourist_bn = _estimate_monthly_tourist_bn(ward_by_code)
    monthly_local_bn = 0.0
    for iw in intersecting_wards:
        wc = str(iw["ward_code"])
        area_share = float(iw.get("_exact_share", float(iw["overlap_pct"]) / 100.0))

        # Consistent ward-specific local spending rate (eliminates population cliff!)
        if wards_indexed is not None and wc in wards_indexed.index:
            w_row = wards_indexed.loc[wc]
            if isinstance(w_row, pd.DataFrame):
                w_row = w_row.iloc[0]
            ward_local_rate = _ward_local_monthly_spend_million(w_row)
            ward_pop = float(w_row.get("population", 0) or 0)
            monthly_local_bn += (ward_pop * area_share * ward_local_rate) / 1000.0
        else:
            monthly_local_bn += (float(iw.get("estimated_population_in_radius", 0)) * LOCAL_MONTHLY_SPEND_MILLION["urban_sub"]) / 1000.0

    accom_cnt = int(len(accom_in))
    attr_cnt = int(len(attr_in))
    fb_cnt = int(len(fb_in))
    monthly_local_bn = round(monthly_local_bn, 2)
    monthly_tourist_bn = round(monthly_tourist_bn, 2)
    total_monthly_bn = round(monthly_local_bn + monthly_tourist_bn, 2)
    tourist_share_pct = round((monthly_tourist_bn / total_monthly_bn) * 100.0, 1) if total_monthly_bn > 0 else 0.0

    # Baseline (season="all") tourist share prevents double-counting seasonality inside financial stress tests
    if overview["scenario"]["season"] == "all":
        baseline_tourist_share_pct = tourist_share_pct
    else:
        baseline_overview = analyze_tourism_overview(
            store,
            season="all",
            time_of_day=time_of_day,
            avg_spend_million=avg_spend_million,
            intl_share_pct=intl_share_pct,
        )
        baseline_ward_by_code = {w["ward_code"]: w for w in baseline_overview["wards"]}
        baseline_monthly_tourist_bn = round(_estimate_monthly_tourist_bn(baseline_ward_by_code), 2)
        baseline_total_monthly_bn = round(monthly_local_bn + baseline_monthly_tourist_bn, 2)
        baseline_tourist_share_pct = (
            round((baseline_monthly_tourist_bn / baseline_total_monthly_bn) * 100.0, 1)
            if baseline_total_monthly_bn > 0
            else 0.0
        )

    # Concise single-line time badge
    if accom_cnt >= 15 and attr_cnt >= 6:
        best_time = "Đông cả ngày & đêm"
    elif accom_cnt >= 15:
        best_time = "Mạnh buổi tối & đêm"
    elif attr_cnt >= 6:
        best_time = "Mạnh ban ngày"
    else:
        best_time = "Chủ yếu dân địa phương"

    nearest_str = (
        f"cách {nearest_top3[0]['name']} khoảng {str(nearest_top3[0]['distance_km']).replace('.', ',')} km"
        if nearest_top3
        else ""
    )
    if accom_cnt >= 20 and fb_cnt >= 60:
        advice = (
            f"Điểm nằm ngay vùng lõi du lịch ({accom_cnt} chỗ ở, {fb_cnt} quán ăn/cà phê, {nearest_str}). "
            "Khách du lịch đông nhưng cạnh tranh cao — cần kiểm tra kỹ giá thuê và lượng khách mùa mưa."
        )
    elif attr_cnt >= 5 and accom_cnt < 10:
        advice = (
            f"Gần điểm tham quan ({attr_cnt} điểm, {nearest_str}) nhưng ít cơ sở lưu trú được ghi nhận ({accom_cnt}). "
            "Đáng khảo sát cho quán ăn trưa, đặc sản Huế, cà phê nghỉ chân hoặc homestay nhỏ."
        )
    elif estimated_population >= 20_000:
        pop_vi = f"{int(estimated_population):,}".replace(",", ".")
        advice = (
            f"Dân cư quanh đây đông (~{pop_vi} người, {nearest_str}) — "
            "có nền khách địa phương lớn giúp giảm rủi ro mùa mưa; nên khảo sát thêm lưu lượng xe theo khung giờ."
        )
    else:
        advice = (
            f"Mật độ dịch vụ quanh đây còn thoáng ({accom_cnt} chỗ ở, {fb_cnt} quán ăn, {nearest_str}). "
            "Nên khảo sát thực địa lưu lượng người qua lại trước khi thuê mặt bằng."
        )

    return {
        "nearby_accommodations": accom_cnt,
        "nearby_attractions": attr_cnt,
        "nearby_fb_count": fb_cnt,
        "fb_segments": fb_segments,
        "nearest_landmarks": nearest_top3,
        "estimated_monthly_local_spending_bn": monthly_local_bn,
        "estimated_monthly_tourist_spending_bn": monthly_tourist_bn,
        "estimated_monthly_total_spending_bn": total_monthly_bn,
        "tourist_share_pct": tourist_share_pct,
        "baseline_tourist_share_pct": baseline_tourist_share_pct,
        "best_time_label": best_time,
        "simple_advice": advice,
        "scenario_applied": {
            "season": overview["scenario"]["season"],
            "season_label": overview["scenario"]["season_label"],
            "time_of_day": overview["scenario"]["time_of_day"],
            "time_of_day_label": overview["scenario"]["time_of_day_label"],
            "avg_spend_million_vnd": overview["scenario"]["avg_spend_million_vnd"],
            "intl_share_pct": overview["scenario"]["intl_share_pct"],
        },
        "estimate_disclaimer": "Số liệu sức mua theo bán kính là ước tính minh họa theo giả định du lịch đang chọn, không phải doanh thu quán.",
    }
