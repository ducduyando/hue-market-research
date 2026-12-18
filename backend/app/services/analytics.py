"""
Market Research Spatial Analytics Engine for Hue City (2025).

Implements:
- 6.1 Demographics analysis (population distribution, density tiers, ward rankings)
- 6.2 Business concentration (companies/km², companies/1k pop, POIs/1k pop, commercial hubs)
- 6.3 Competitor analysis (filter by business type / category / subcategory / industry)
- 6.4 Radius site analysis (UTM 48N geodesic buffer, STRtree spatial filter, area-weighted population estimate)
- 6.5 Market Potential Score (transparent Min-Max normalized weighted heuristic model with user-adjustable weights)
"""

from __future__ import annotations

import math
from typing import Any, Optional

import pandas as pd
from shapely.geometry import Point, mapping
from shapely.ops import transform

from app.services.spatial_store import SpatialStore, TO_UTM48N, TO_WGS84, normalize_search

# Business type presets mapping user-friendly Vietnamese retail types -> POI & Company matchers
BUSINESS_TYPE_PRESETS: dict[str, dict[str, Any]] = {
    "cafe": {
        "label": "Quán cà phê & Trà sữa",
        "poi_subcategories": {"cafe", "ice_cream"},
        "poi_categories": set(),
        "keywords": ["cafe", "ca phe", "coffee", "tra sua", "highlands", "phuc long", "trung nguyen"],
        "company_industries": {"Ẩm thực & F&B"},
        "default_weights": {"pop_density": 0.30, "poi_density": 0.25, "low_competition": 0.20, "road_access": 0.15, "business_activity": 0.10},
    },
    "restaurant": {
        "label": "Nhà hàng & Quán ăn",
        "poi_subcategories": {"restaurant", "fast_food", "food_court", "bar", "pub"},
        "poi_categories": set(),
        "keywords": ["nha hang", "quan an", "bun bo", "com", "restaurant", "am thuc", "kfc", "lotteria", "jollibee"],
        "company_industries": {"Ẩm thực & F&B"},
        "default_weights": {"pop_density": 0.30, "poi_density": 0.25, "low_competition": 0.20, "road_access": 0.15, "business_activity": 0.10},
    },
    "convenience": {
        "label": "Siêu thị & Cửa hàng tiện lợi",
        "poi_subcategories": {"convenience", "supermarket", "department_store", "general", "greengrocer", "bakery"},
        "poi_categories": {"retail_market"},
        "keywords": ["winmart", "vinmart", "coopmart", "bach hoa", "sieu thi", "tien loi", "tap hoa", "mart"],
        "company_industries": {"Thương mại & Bán lẻ"},
        "default_weights": {"pop_density": 0.35, "poi_density": 0.20, "low_competition": 0.20, "road_access": 0.15, "business_activity": 0.10},
    },
    "pharmacy": {
        "label": "Nhà thuốc & Phòng khám",
        "poi_subcategories": {"pharmacy", "clinic", "doctors", "dentist", "hospital"},
        "poi_categories": {"healthcare"},
        "keywords": ["nha thuoc", "duoc", "long chau", "pharmacity", "phong kham", "benh vien"],
        "company_industries": {"Y tế & Dược phẩm"},
        "default_weights": {"pop_density": 0.40, "poi_density": 0.15, "low_competition": 0.25, "road_access": 0.15, "business_activity": 0.05},
    },
    "hotel": {
        "label": "Khách sạn & Lưu trú du lịch",
        "poi_subcategories": {"hotel", "motel", "guest_house", "hostel", "resort", "apartment"},
        "poi_categories": {"accommodation"},
        "keywords": ["hotel", "khach san", "resort", "homestay", "nha nghi", "villa"],
        "company_industries": {"Du lịch & Lưu trú"},
        "default_weights": {"pop_density": 0.15, "poi_density": 0.35, "low_competition": 0.15, "road_access": 0.20, "business_activity": 0.15},
    },
    "bank": {
        "label": "Ngân hàng & Tài chính",
        "poi_subcategories": {"bank", "atm"},
        "poi_categories": {"finance"},
        "keywords": ["ngan hang", "bank", "atm", "vietcombank", "bidv", "vietinbank", "agribank", "bao hiem"],
        "company_industries": {"Tài chính - Ngân hàng - Bảo hiểm"},
        "default_weights": {"pop_density": 0.25, "poi_density": 0.20, "low_competition": 0.15, "road_access": 0.15, "business_activity": 0.25},
    },
    "education": {
        "label": "Giáo dục & Đào tạo",
        "poi_subcategories": {"school", "university", "college", "kindergarten", "language_school"},
        "poi_categories": {"education"},
        "keywords": ["truong", "dai hoc", "anh ngu", "trung tam dao tao", "mam non"],
        "company_industries": set(),
        "default_weights": {"pop_density": 0.40, "poi_density": 0.15, "low_competition": 0.20, "road_access": 0.20, "business_activity": 0.05},
    },
}


def _min_max_norm(series: pd.Series) -> pd.Series:
    vmin = float(series.min()) if len(series) else 0.0
    vmax = float(series.max()) if len(series) else 1.0
    if vmax <= vmin:
        return pd.Series([50.0] * len(series), index=series.index)
    return ((series - vmin) / (vmax - vmin) * 100.0).round(2)


def get_province_statistics(store: SpatialStore) -> dict[str, Any]:
    wards = store.wards_gdf
    pois = store.pois_gdf
    comps = store.companies_gdf
    roads = store.roads_gdf
    prov = store.province_gdf.iloc[0]

    total_pop = int(wards["population"].sum())
    total_area = float(prov["area_km2"])
    density = round(total_pop / total_area, 2) if total_area > 0 else 0.0

    top_pop = (
        wards.sort_values("population", ascending=False)
        .head(10)[["ward_code", "name", "unit_type", "population", "area_km2", "density", "poi_count", "company_count"]]
        .to_dict(orient="records")
    )
    top_density = (
        wards.sort_values("density", ascending=False)
        .head(10)[["ward_code", "name", "unit_type", "population", "area_km2", "density"]]
        .to_dict(orient="records")
    )

    poi_by_cat = (
        pois.groupby(["category", "category_vi"]).size().reset_index(name="count")
        .sort_values("count", ascending=False)
        .to_dict(orient="records")
    )
    comp_by_ind = (
        comps.groupby("industry").size().reset_index(name="count")
        .sort_values("count", ascending=False)
        .to_dict(orient="records")
    )
    comp_by_ward = (
        wards.sort_values("company_count", ascending=False)
        .head(12)[["ward_code", "name", "company_count", "companies_per_km2", "companies_per_1k_pop"]]
        .to_dict(orient="records")
    )
    road_by_class = (
        roads.groupby(["road_class", "road_class_vi"])
        .agg(count=("road_id", "count"), length_km=("length_km", "sum"))
        .reset_index()
        .sort_values("length_km", ascending=False)
    )
    road_by_class["length_km"] = road_by_class["length_km"].round(2)

    pop_dist = (
        wards.sort_values("population", ascending=False)[
            ["ward_code", "name", "short_name", "unit_type", "population", "area_km2", "density"]
        ].to_dict(orient="records")
    )

    return {
        "scope": "province",
        "province_code": str(prov["province_code"]),
        "province_name": str(prov["name"]),
        "decree": str(prov["decree"]),
        "kpis": {
            "total_population": total_pop,
            "total_area_km2": round(total_area, 2),
            "population_density": density,
            "ward_count": int(len(wards)),
            "phuong_count": int((wards["unit_type"] == "Phường").sum()),
            "xa_count": int((wards["unit_type"] == "Xã").sum()),
            "total_pois": int(len(pois)),
            "total_companies": int(len(comps)),
            "total_roads": int(len(roads)),
            "total_road_length_km": round(float(roads["length_km"].sum()), 2),
            "companies_per_km2": round(len(comps) / total_area, 3),
            "companies_per_1k_pop": round(len(comps) * 1000.0 / max(total_pop, 1), 3),
            "pois_per_1k_pop": round(len(pois) * 1000.0 / max(total_pop, 1), 3),
        },
        "top_10_population_wards": top_pop,
        "top_10_density_wards": top_density,
        "population_by_ward": pop_dist,
        "poi_by_category": poi_by_cat,
        "companies_by_industry": comp_by_ind,
        "companies_by_ward": comp_by_ward,
        "roads_by_class": road_by_class.to_dict(orient="records"),
    }


def get_ward_statistics(store: SpatialStore, ward_code: str) -> Optional[dict[str, Any]]:
    wdf = store.wards_gdf[store.wards_gdf["ward_code"] == ward_code]
    if wdf.empty:
        return None
    w = wdf.iloc[0]
    pois = store.pois_gdf[store.pois_gdf["ward_code"] == ward_code]
    comps = store.companies_gdf[store.companies_gdf["ward_code"] == ward_code]

    # Rank among all 40 wards
    pop_rank = int((store.wards_gdf["population"] > w["population"]).sum()) + 1
    density_rank = int((store.wards_gdf["density"] > w["density"]).sum()) + 1
    comp_rank = int((store.wards_gdf["company_count"] > w["company_count"]).sum()) + 1
    poi_rank = int((store.wards_gdf["poi_count"] > w["poi_count"]).sum()) + 1

    poi_by_cat = (
        pois.groupby(["category", "category_vi"]).size().reset_index(name="count")
        .sort_values("count", ascending=False)
        .to_dict(orient="records")
        if not pois.empty
        else []
    )
    comp_by_ind = (
        comps.groupby("industry").size().reset_index(name="count")
        .sort_values("count", ascending=False)
        .to_dict(orient="records")
        if not comps.empty
        else []
    )

    return {
        "scope": "ward",
        "ward_code": ward_code,
        "ward_name": str(w["name"]),
        "unit_type": str(w["unit_type"]),
        "merged_from": str(w.get("merged_from") or ""),
        "admin_center": str(w.get("admin_center") or ""),
        "data_type": str(w.get("data_type") or "official"),
        "source": str(w.get("source") or ""),
        "kpis": {
            "total_population": int(w["population"]),
            "total_area_km2": float(w["area_km2"]),
            "population_density": float(w["density"]),
            "total_pois": int(len(pois)),
            "total_companies": int(len(comps)),
            "road_length_km": float(w["road_length_km"]),
            "road_density_km_per_km2": float(w["road_density_km_per_km2"]),
            "companies_per_km2": float(w["companies_per_km2"]),
            "companies_per_1k_pop": float(w["companies_per_1k_pop"]),
            "pois_per_1k_pop": float(w["pois_per_1k_pop"]),
        },
        "rankings": {
            "population_rank": pop_rank,
            "density_rank": density_rank,
            "company_rank": comp_rank,
            "poi_rank": poi_rank,
            "out_of": int(len(store.wards_gdf)),
        },
        "poi_by_category": poi_by_cat,
        "companies_by_industry": comp_by_ind,
    }


def analyze_business_concentration(store: SpatialStore) -> dict[str, Any]:
    wards = store.wards_gdf.copy()
    records = (
        wards[[
            "ward_code", "name", "unit_type", "population", "area_km2", "density",
            "poi_count", "company_count", "road_length_km",
            "companies_per_km2", "companies_per_1k_pop", "pois_per_1k_pop",
        ]]
        .sort_values("companies_per_km2", ascending=False)
        .to_dict(orient="records")
    )
    return {
        "summary": {
            "top_commercial_hub": records[0]["name"] if records else None,
            "avg_companies_per_km2": round(float(wards["companies_per_km2"].mean()), 3),
            "avg_companies_per_1k_pop": round(float(wards["companies_per_1k_pop"].mean()), 3),
            "avg_pois_per_1k_pop": round(float(wards["pois_per_1k_pop"].mean()), 3),
        },
        "wards": records,
    }


def _match_business_type(
    pois_df: pd.DataFrame,
    comps_df: pd.DataFrame,
    business_type: str,
) -> tuple[pd.DataFrame, pd.DataFrame, str]:
    bt = business_type.strip().lower()
    if bt in BUSINESS_TYPE_PRESETS:
        preset = BUSINESS_TYPE_PRESETS[bt]
        label = preset["label"]
        poi_mask = (
            pois_df["subcategory"].isin(preset["poi_subcategories"])
            | pois_df["category"].isin(preset["poi_categories"])
        )
        if preset["keywords"]:
            kw_mask = pois_df["_search"].apply(lambda s: any(k in s for k in preset["keywords"]))
            poi_mask = poi_mask | kw_mask

        comp_mask = comps_df["industry"].isin(preset["company_industries"])
        if preset["keywords"]:
            ckw = comps_df["_search"].apply(lambda s: any(k in s for k in preset["keywords"]))
            comp_mask = comp_mask | ckw
        return pois_df[poi_mask], comps_df[comp_mask], label

    # Fallback: match against category, subcategory, industry, or keyword
    q = normalize_search(business_type)
    poi_mask = (
        (pois_df["category"].str.lower() == bt)
        | (pois_df["subcategory"].str.lower() == bt)
        | (pois_df["_search"].str.contains(q, regex=False))
    )
    comp_mask = comps_df["_search"].str.contains(q, regex=False)
    return pois_df[poi_mask], comps_df[comp_mask], business_type


def analyze_competitors(store: SpatialStore, business_type: str, ward_code: Optional[str] = None) -> dict[str, Any]:
    pois_m, comps_m, label = _match_business_type(store.pois_gdf, store.companies_gdf, business_type)

    # Deduplicate overlapping OSM IDs between POIs and Companies so a single bank/hotel/cafe isn't double-counted
    seen_osm_ids: set[int] = set()
    competitor_features: list[dict[str, Any]] = []
    ward_comp_counts: dict[str, int] = {}

    for _, r in pois_m.iterrows():
        oid = int(r["osm_id"])
        seen_osm_ids.add(oid)
        wc = str(r["ward_code"])
        ward_comp_counts[wc] = ward_comp_counts.get(wc, 0) + 1
        if ward_code and wc != ward_code:
            continue
        competitor_features.append({
            "type": "Feature",
            "id": str(r["id"]),
            "properties": {
                "id": str(r["id"]),
                "name": str(r["name"]),
                "entity_source": "POI",
                "category": str(r["category_vi"]),
                "subcategory": str(r["subcategory"]),
                "address": str(r["address"] or ""),
                "ward_code": wc,
                "ward_name": str(r["ward_name"]),
                "lon": float(r["lon"]),
                "lat": float(r["lat"]),
            },
            "geometry": mapping(r.geometry),
        })

    for _, r in comps_m.iterrows():
        oid = int(r["osm_id"])
        if oid in seen_osm_ids:
            continue
        seen_osm_ids.add(oid)
        wc = str(r["ward_code"])
        ward_comp_counts[wc] = ward_comp_counts.get(wc, 0) + 1
        if ward_code and wc != ward_code:
            continue
        competitor_features.append({
            "type": "Feature",
            "id": str(r["id"]),
            "properties": {
                "id": str(r["id"]),
                "name": str(r["name"]),
                "entity_source": "Company",
                "category": str(r["industry"]),
                "subcategory": str(r["industry"]),
                "address": str(r["address"] or ""),
                "ward_code": wc,
                "ward_name": str(r["ward_name"]),
                "lon": float(r["lon"]),
                "lat": float(r["lat"]),
            },
            "geometry": mapping(r.geometry),
        })

    ward_rows = []
    for _, w in store.wards_gdf.iterrows():
        wc = str(w["ward_code"])
        cnt = ward_comp_counts.get(wc, 0)
        area = float(w["area_km2"])
        pop = int(w["population"])
        density_km2 = round(cnt / area, 3) if area > 0 else 0.0
        per_1k = round(cnt * 1000.0 / pop, 3) if pop > 0 else 0.0
        ward_rows.append({
            "ward_code": wc,
            "ward_name": str(w["name"]),
            "unit_type": str(w["unit_type"]),
            "competitor_count": cnt,
            "area_km2": area,
            "population": pop,
            "competitors_per_km2": density_km2,
            "competitors_per_1k_pop": per_1k,
        })

    ward_rows.sort(key=lambda x: x["competitor_count"], reverse=True)
    # Assign competition level tier
    max_cnt = max((r["competitor_count"] for r in ward_rows), default=1) or 1
    for r in ward_rows:
        ratio = r["competitor_count"] / max_cnt
        r["competition_level"] = "Cao" if ratio >= 0.5 else ("Trung bình" if ratio >= 0.15 else "Thấp")

    return {
        "business_type": business_type,
        "business_label": label,
        "available_presets": [{"key": k, "label": v["label"]} for k, v in BUSINESS_TYPE_PRESETS.items()],
        "total_competitors": sum(ward_comp_counts.values()),
        "filtered_competitors": len(competitor_features),
        "wards_with_competitors": sum(1 for r in ward_rows if r["competitor_count"] > 0),
        "by_ward": ward_rows,
        "geojson": {"type": "FeatureCollection", "features": competitor_features},
    }


def analyze_radius(
    store: SpatialStore,
    lon: float,
    lat: float,
    radius_m: float,
    business_type: Optional[str] = None,
) -> dict[str, Any]:
    # Transform center to UTM 48N (meters) and create accurate circular buffer
    center_wgs = Point(lon, lat)
    center_utm = transform(TO_UTM48N, center_wgs)
    buffer_utm = center_utm.buffer(radius_m, quad_segs=48)
    buffer_wgs = transform(TO_WGS84, buffer_utm)
    area_km2 = round(buffer_utm.area / 1_000_000.0, 3)

    # Spatial index query on POIs & Companies (UTM 48N)
    poi_idxs = list(store.pois_utm_tree.query(buffer_utm, predicate="intersects"))
    comp_idxs = list(store.companies_utm_tree.query(buffer_utm, predicate="intersects"))
    ward_idxs = list(store.wards_utm_tree.query(buffer_utm, predicate="intersects"))

    pois_in = store.pois_gdf.iloc[poi_idxs].copy() if poi_idxs else store.pois_gdf.iloc[0:0].copy()
    comps_in = store.companies_gdf.iloc[comp_idxs].copy() if comp_idxs else store.companies_gdf.iloc[0:0].copy()

    # Exact straight-line distances in meters
    if not pois_in.empty:
        pois_in["distance_m"] = [
            round(float(center_utm.distance(store.pois_utm_gdf.geometry.iloc[i])), 1)
            for i in poi_idxs
        ]
        pois_in = pois_in.sort_values("distance_m")
    if not comps_in.empty:
        comps_in["distance_m"] = [
            round(float(center_utm.distance(store.companies_utm_gdf.geometry.iloc[i])), 1)
            for i in comp_idxs
        ]
        comps_in = comps_in.sort_values("distance_m")

    # Area-weighted population estimate across intersecting wards (explicitly marked as estimated!)
    intersecting_wards = []
    est_pop_total = 0.0
    for wi in ward_idxs:
        w_utm_geom = store.wards_utm_gdf.geometry.iloc[wi]
        inter = buffer_utm.intersection(w_utm_geom)
        if inter.is_empty:
            continue
        inter_km2 = inter.area / 1_000_000.0
        ward_geom_km2 = w_utm_geom.area / 1_000_000.0
        share = min(1.0, inter_km2 / ward_geom_km2) if ward_geom_km2 > 0 else 0.0
        w_row = store.wards_gdf.iloc[wi]
        est_w_pop = float(w_row["population"]) * share
        est_pop_total += est_w_pop
        intersecting_wards.append({
            "ward_code": str(w_row["ward_code"]),
            "ward_name": str(w_row["name"]),
            "overlap_area_km2": round(inter_km2, 3),
            "overlap_pct": round(share * 100.0, 2),
            "ward_official_population": int(w_row["population"]),
            "estimated_population_in_radius": int(round(est_w_pop)),
        })
    intersecting_wards.sort(key=lambda x: x["overlap_area_km2"], reverse=True)

    poi_by_cat = (
        pois_in.groupby(["category", "category_vi"]).size().reset_index(name="count")
        .sort_values("count", ascending=False)
        .to_dict(orient="records")
        if not pois_in.empty
        else []
    )
    comp_by_ind = (
        comps_in.groupby("industry").size().reset_index(name="count")
        .sort_values("count", ascending=False)
        .to_dict(orient="records")
        if not comps_in.empty
        else []
    )

    # Competitors inside radius if business_type specified
    competitors_list = []
    if business_type:
        pm, cm, _ = _match_business_type(pois_in, comps_in, business_type)
        seen = set()
        for _, r in pm.iterrows():
            seen.add(int(r["osm_id"]))
            competitors_list.append({
                "id": str(r["id"]),
                "name": str(r["name"]),
                "type": str(r["category_vi"]),
                "address": str(r["address"] or ""),
                "ward_name": str(r["ward_name"]),
                "distance_m": float(r["distance_m"]),
                "lon": float(r["lon"]),
                "lat": float(r["lat"]),
            })
        for _, r in cm.iterrows():
            if int(r["osm_id"]) in seen:
                continue
            competitors_list.append({
                "id": str(r["id"]),
                "name": str(r["name"]),
                "type": str(r["industry"]),
                "address": str(r["address"] or ""),
                "ward_name": str(r["ward_name"]),
                "distance_m": float(r["distance_m"]),
                "lon": float(r["lon"]),
                "lat": float(r["lat"]),
            })
        competitors_list.sort(key=lambda x: x["distance_m"])

    pois_preview = [
        {
            "id": str(r["id"]),
            "name": str(r["name"]),
            "category": str(r["category"]),
            "category_vi": str(r["category_vi"]),
            "address": str(r["address"] or ""),
            "ward_name": str(r["ward_name"]),
            "distance_m": float(r["distance_m"]),
            "lon": float(r["lon"]),
            "lat": float(r["lat"]),
        }
        for _, r in pois_in.head(100).iterrows()
    ]
    comps_preview = [
        {
            "id": str(r["id"]),
            "name": str(r["name"]),
            "industry": str(r["industry"]),
            "address": str(r["address"] or ""),
            "ward_name": str(r["ward_name"]),
            "distance_m": float(r["distance_m"]),
            "lon": float(r["lon"]),
            "lat": float(r["lat"]),
        }
        for _, r in comps_in.head(100).iterrows()
    ]

    return {
        "center": {"lon": round(lon, 6), "lat": round(lat, 6)},
        "radius_m": radius_m,
        "radius_km": round(radius_m / 1000.0, 2),
        "distance_type": "straight_line_geodesic",
        "distance_note": (
            "Đây là bán kính địa lý đường chim bay (Euclidean buffer trên hệ quy chiếu UTM Zone 48N / EPSG:32648), "
            "khác với khoảng cách di chuyển thực tế theo mạng lưới đường giao thông (isochrone / routing)."
        ),
        "area_km2": area_km2,
        "intersecting_wards": intersecting_wards,
        "estimated_population": int(round(est_pop_total)),
        "population_estimation_method": (
            "Ước tính phân bổ đồng đều theo tỷ lệ diện tích giao cắt (Areal Interpolation) từ số liệu dân số "
            "chính thức cấp xã/phường năm 2025. Lưu ý: giả định mật độ dân cư phân bố đều trong từng xã/phường."
        ),
        "poi_count": int(len(pois_in)),
        "company_count": int(len(comps_in)),
        "poi_by_category": poi_by_cat,
        "companies_by_industry": comp_by_ind,
        "competitor_filter": business_type,
        "competitor_count": len(competitors_list),
        "competitors": competitors_list[:80],
        "buffer_geojson": {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "properties": {"radius_m": radius_m, "area_km2": area_km2},
                    "geometry": mapping(buffer_wgs),
                }
            ],
        },
        "pois_in_radius": pois_preview,
        "companies_in_radius": comps_preview,
    }


def analyze_market_potential(
    store: SpatialStore,
    business_type: str = "cafe",
    w_pop_density: Optional[float] = None,
    w_poi_density: Optional[float] = None,
    w_low_competition: Optional[float] = None,
    w_road_access: Optional[float] = None,
    w_business_activity: Optional[float] = None,
) -> dict[str, Any]:
    preset = BUSINESS_TYPE_PRESETS.get(business_type.lower(), BUSINESS_TYPE_PRESETS["cafe"])
    dw = preset["default_weights"]

    weights_raw = {
        "pop_density": dw["pop_density"] if w_pop_density is None else max(0.0, w_pop_density),
        "poi_density": dw["poi_density"] if w_poi_density is None else max(0.0, w_poi_density),
        "low_competition": dw["low_competition"] if w_low_competition is None else max(0.0, w_low_competition),
        "road_access": dw["road_access"] if w_road_access is None else max(0.0, w_road_access),
        "business_activity": dw["business_activity"] if w_business_activity is None else max(0.0, w_business_activity),
    }
    w_sum = sum(weights_raw.values())
    if w_sum <= 0:
        weights = dict(dw)
    else:
        weights = {k: round(v / w_sum, 4) for k, v in weights_raw.items()}

    comp_analysis = analyze_competitors(store, business_type)
    comp_per_1k_map = {r["ward_code"]: r["competitors_per_1k_pop"] for r in comp_analysis["by_ward"]}
    comp_count_map = {r["ward_code"]: r["competitor_count"] for r in comp_analysis["by_ward"]}

    df = store.wards_gdf.copy()
    # Use log1p before Min-Max normalization for heavily right-skewed urban-vs-mountainous indicators
    # so mountainous communes aren't crushed to 0 while urban core isn't the sole non-zero cluster
    df["poi_density_km2"] = df["poi_count"] / df["area_km2"].replace(0, 1)
    df["sector_comp_per_1k"] = df["ward_code"].map(lambda c: comp_per_1k_map.get(c, 0.0))
    df["sector_comp_count"] = df["ward_code"].map(lambda c: comp_count_map.get(c, 0))

    df["score_pop_density"] = _min_max_norm(df["density"].apply(math.log1p))
    df["score_poi_density"] = _min_max_norm(df["poi_density_km2"].apply(math.log1p))
    # Lower competitor saturation per 1,000 residents -> higher opportunity score (100 - norm)
    df["score_low_competition"] = (100.0 - _min_max_norm(df["sector_comp_per_1k"].apply(math.log1p))).round(2)
    df["score_road_access"] = _min_max_norm(df["road_density_km_per_km2"].apply(math.log1p))
    df["score_business_activity"] = _min_max_norm(df["companies_per_1k_pop"].apply(math.log1p))

    df["market_potential_score"] = (
        df["score_pop_density"] * weights["pop_density"]
        + df["score_poi_density"] * weights["poi_density"]
        + df["score_low_competition"] * weights["low_competition"]
        + df["score_road_access"] * weights["road_access"]
        + df["score_business_activity"] * weights["business_activity"]
    ).round(2)

    df = df.sort_values("market_potential_score", ascending=False).reset_index(drop=True)
    df["rank"] = df.index + 1

    def tier(score: float) -> str:
        if score >= 70:
            return "Rất cao"
        if score >= 55:
            return "Cao"
        if score >= 40:
            return "Trung bình"
        return "Thấp"

    rankings = []
    features = []
    for _, r in df.iterrows():
        score_val = float(r["market_potential_score"])
        t = tier(score_val)
        rec = {
            "rank": int(r["rank"]),
            "ward_code": str(r["ward_code"]),
            "ward_name": str(r["name"]),
            "unit_type": str(r["unit_type"]),
            "market_potential_score": score_val,
            "potential_tier": t,
            "population": int(r["population"]),
            "area_km2": float(r["area_km2"]),
            "density": float(r["density"]),
            "poi_count": int(r["poi_count"]),
            "company_count": int(r["company_count"]),
            "sector_competitors": int(r["sector_comp_count"]),
            "road_density_km_per_km2": float(r["road_density_km_per_km2"]),
            "components": {
                "pop_density": float(r["score_pop_density"]),
                "poi_density": float(r["score_poi_density"]),
                "low_competition": float(r["score_low_competition"]),
                "road_access": float(r["score_road_access"]),
                "business_activity": float(r["score_business_activity"]),
            },
        }
        rankings.append(rec)
        features.append({
            "type": "Feature",
            "id": str(r["ward_code"]),
            "properties": {
                **{k: v for k, v in rec.items() if k != "components"},
                "score_pop_density": float(r["score_pop_density"]),
                "score_poi_density": float(r["score_poi_density"]),
                "score_low_competition": float(r["score_low_competition"]),
                "score_road_access": float(r["score_road_access"]),
                "score_business_activity": float(r["score_business_activity"]),
            },
            "geometry": mapping(r.geometry),
        })

    return {
        "business_type": business_type,
        "business_label": preset["label"],
        "weights": weights,
        "methodology": {
            "formula": (
                "Score = w1·Norm(ln(1+PopDensity)) + w2·Norm(ln(1+POIDensity)) + "
                "w3·(100 - Norm(ln(1+CompetitorsPer1kPop))) + w4·Norm(ln(1+RoadDensity)) + "
                "w5·Norm(ln(1+CompaniesPer1kPop))"
            ),
            "normalization": "Log1p + Min-Max Scaling [0, 100] trên 40 xã/phường Thành phố Huế (2025).",
            "assumptions": [
                "Mật độ dân số và mật độ POI cao phản ánh lưu lượng khách hàng tiềm năng lớn.",
                "Mật độ đối thủ trên 1.000 dân thấp hơn cho thấy dư địa bão hòa thấp hơn.",
                "Mật độ mạng lưới đường phản ánh khả năng tiếp cận mặt bằng và hạ tầng.",
            ],
            "limitations_disclaimer": (
                "CẢNH BÁO KHOA HỌC: Market Potential Score là chỉ số heuristic tổng hợp đa tiêu chí phục vụ sàng lọc "
                "khu vực ưu tiên khảo sát thực địa. Điểm số này KHÔNG phải dự báo doanh thu, lợi nhuận hay xác suất "
                "thành công đã được kiểm chứng, vì chưa bao gồm giá thuê mặt bằng, thu nhập hộ gia đình hay lưu lượng giao thông thực tế."
            ),
        },
        "rankings": rankings,
        "geojson": {"type": "FeatureCollection", "features": features},
    }
