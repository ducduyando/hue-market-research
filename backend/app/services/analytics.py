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

from decimal import Decimal, ROUND_HALF_UP
import heapq
import math
import re
from typing import Any, Literal, Optional

import numpy as np
import pandas as pd
from shapely import transform as shapely_transform, union_all
from shapely.geometry import Point, box, mapping
from shapely.ops import unary_union

from app.services.spatial_store import (
    SpatialStore,
    TO_UTM48N_TRANSFORMER,
    TO_WGS84_TRANSFORMER,
    normalize_search,
    place_provenance,
)
from app.services.tourism import (
    compute_radius_tourism_context,
    _clean_tourism_pois,
)

LOW_POI_COUNT_THRESHOLD = 5
# Business type presets mapping user-facing labels to market score weights.
BUSINESS_TYPE_PRESETS: dict[str, dict[str, Any]] = {
    "cafe": {
        "label": "Cà phê & trà sữa",
        "default_weights": {"pop_density": 0.30, "poi_density": 0.25, "low_competition": 0.20, "road_access": 0.15, "business_activity": 0.10},
    },
    "restaurant": {
        "label": "Nhà hàng & quán ăn",
        "default_weights": {"pop_density": 0.35, "poi_density": 0.20, "low_competition": 0.20, "road_access": 0.15, "business_activity": 0.10},
    },
    "homestay": {
        "label": "Homestay",
        "default_weights": {"pop_density": 0.10, "poi_density": 0.40, "low_competition": 0.25, "road_access": 0.15, "business_activity": 0.10},
    },
    "convenience": {
        "label": "Siêu thị & cửa hàng tiện lợi",
        "default_weights": {"pop_density": 0.35, "poi_density": 0.20, "low_competition": 0.20, "road_access": 0.15, "business_activity": 0.10},
    },
    "pharmacy": {
        "label": "Nhà thuốc & phòng khám",
        "default_weights": {"pop_density": 0.40, "poi_density": 0.15, "low_competition": 0.25, "road_access": 0.15, "business_activity": 0.05},
    },
    "hotel": {
        "label": "Khách sạn",
        "default_weights": {"pop_density": 0.15, "poi_density": 0.35, "low_competition": 0.15, "road_access": 0.20, "business_activity": 0.15},
    },
    "bank": {
        "label": "Ngân hàng",
        "default_weights": {"pop_density": 0.25, "poi_density": 0.20, "low_competition": 0.15, "road_access": 0.15, "business_activity": 0.25},
    },
    "education": {
        "label": "Giáo dục",
        "default_weights": {"pop_density": 0.40, "poi_density": 0.15, "low_competition": 0.20, "road_access": 0.20, "business_activity": 0.05},
    },
}


def get_business_presets() -> list[dict[str, Any]]:
    return [
        {
            "key": k,
            "label": v["label"],
            "default_weights": v["default_weights"],
        }
        for k, v in BUSINESS_TYPE_PRESETS.items()
    ]


def _name_keyword_mask(df: pd.DataFrame, keywords: list[str]) -> pd.Series:
    if not keywords:
        return pd.Series(False, index=df.index, dtype=bool)

    alternatives = "|".join(re.escape(normalize_search(keyword)) for keyword in keywords)
    pattern = re.compile(rf"(?<!\w)(?:{alternatives})(?!\w)")
    names = df["name"].fillna("").map(normalize_search)
    return names.str.contains(pattern, na=False)


def _has_specific_poi_subcategory(pois_df: pd.DataFrame) -> pd.Series:
    subcategories = pois_df["subcategory"].fillna("").astype(str).str.strip().str.lower()
    return ~subcategories.isin({"", "yes", "unknown", "other", "unmapped"})


def _min_max_norm(series: pd.Series) -> pd.Series:
    vmin = float(series.min()) if len(series) else 0.0
    vmax = float(series.max()) if len(series) else 1.0
    if vmax <= vmin:
        return pd.Series([50.0] * len(series), index=series.index)
    return ((series - vmin) / (vmax - vmin) * 100.0).round(2)


def _osm_identity(row: pd.Series | dict[str, Any]) -> tuple[str, str] | None:
    osm_type = row.get("osm_type")
    osm_id = row.get("osm_id")
    raw_object_id = row.get("id")
    object_id = "" if pd.isna(raw_object_id) else str(raw_object_id)
    encoded_identity = re.fullmatch(r"(?:poi|comp)_([nwr])_(\d+)", object_id)
    if pd.isna(osm_type):
        if encoded_identity is None:
            return None
        osm_type = {"n": "node", "w": "way", "r": "relation"}[
            encoded_identity.group(1)
        ]
    if pd.isna(osm_id):
        if encoded_identity is None:
            return None
        osm_id = encoded_identity.group(2)
    try:
        normalized_id = str(int(osm_id))
    except (TypeError, ValueError, OverflowError):
        normalized_id = str(osm_id)
    return str(osm_type).strip().lower(), normalized_id


def _norm_entity_name(val: Any) -> str:
    if val is None or (isinstance(val, float) and math.isnan(val)):
        return ""
    try:
        if pd.isna(val):
            return ""
    except (TypeError, ValueError):
        pass
    key = re.sub(r"[^a-z0-9]+", "", normalize_search(str(val)))
    if not key or (key.endswith("khongten") or key == "unnamed"):
        return ""
    return key


def _extract_utm_xy(row: pd.Series | dict[str, Any]) -> tuple[float, float] | None:
    raw_lon = row.get("lon")
    raw_lat = row.get("lat")
    if pd.isna(raw_lon) or pd.isna(raw_lat):
        return None
    try:
        lon = float(raw_lon)
        lat = float(raw_lat)
    except (TypeError, ValueError):
        return None
    if not (math.isfinite(lon) and math.isfinite(lat)):
        return None
    x, y = TO_UTM48N_TRANSFORMER.transform(lon, lat)
    return float(x), float(y)


_COMPANY_CATEGORY = {
    "Ẩm thực & F&B": "food_beverage",
    "Du lịch & Lưu trú": "accommodation",
    "Thương mại & Bán lẻ": "retail_market",
    "Y tế & Dược phẩm": "healthcare",
    "Tài chính - Ngân hàng - Bảo hiểm": "finance",
    "Giáo dục & Đào tạo": "education",
    "Sản xuất & Công nghiệp": "industrial",
}
# The source's broad industry classifier also matches "du lịch" in the
# name of the university. Prefer explicit educational institution names.
_SCHOOL_NAME = re.compile(
    r"\b(?:dai hoc|truong (?:thpt|thcs|tieu hoc|mam non|cao dang|trung hoc)|university)\b"
)


def _company_category(row: pd.Series) -> str:
    name = normalize_search(str(row.get("name", "")))
    if _SCHOOL_NAME.search(name):
        return "education"
    category = _COMPANY_CATEGORY.get(row.get("industry"), "")
    if category == "finance" and re.search(r"\batm\b", name):
        return "atm"
    return category


def resolve_company_entities(
    pois_df: pd.DataFrame,
    companies_df: pd.DataFrame,
    radius_m: float = 50.0,
) -> tuple[pd.DataFrame, dict[str, int]]:
    """Resolve against the full POI layer before slicing by sector or catchment.

    A typed OSM identity is definitive. Otherwise require a normalized name,
    compatible business category and proximity. Do not merge a branch with an
    ATM by brand name. Keep distinct companies where identity is uncertain.
    """
    counts = {
        "cross_layer_osm_overlap_count": 0,
        "cross_layer_spatial_overlap_count": 0,
        "cross_layer_overlap_count": 0,
    }
    if companies_df.empty:
        return companies_df.copy(), counts

    candidates = []
    seen = set()
    for pos, (_, row) in enumerate(companies_df.iterrows()):
        identity = _osm_identity(row)
        if identity is not None:
            if identity in seen:
                continue
            seen.add(identity)
        category = _company_category(row)
        name = _norm_entity_name(row.get("name"))
        candidates.append((pos, identity, (name, category), _extract_utm_xy(row)))

    # Restrict expensive projection to plausible matches. Overture and other
    # non-OSM rows may carry a stable string ID but no OSM identity.
    keys = {key for _, _, key, xy in candidates if xy and all(key)}
    poi_ids = set()
    nearby: dict[tuple[str, str], list[tuple[float, float]]] = {}
    cols = ["id", "osm_id", "osm_type", "name", "category", "subcategory", "lon", "lat"]
    for row in pois_df.reindex(columns=cols).to_dict("records"):
        identity = _osm_identity(row)
        if identity is not None:
            poi_ids.add(identity)
        if keys:
            category = "atm" if str(row["subcategory"]) == "atm" else row["category"]
            key = (_norm_entity_name(row["name"]), category)
            if key in keys and (xy := _extract_utm_xy(row)) is not None:
                nearby.setdefault(key, []).append(xy)

    retained = []
    for pos, identity, key, xy in candidates:
        if identity in poi_ids:
            counts["cross_layer_osm_overlap_count"] += 1
        elif xy and any(math.dist(xy, point) <= radius_m for point in nearby.get(key, ())):
            counts["cross_layer_spatial_overlap_count"] += 1
        else:
            retained.append(pos)
    counts["cross_layer_overlap_count"] = sum(counts.values())
    return companies_df.iloc[retained].copy(), counts


def _deduplicate_company_entities(
    pois_df: pd.DataFrame, companies_df: pd.DataFrame, radius_m: float = 50.0,
) -> tuple[pd.DataFrame, int]:
    unique, counts = resolve_company_entities(pois_df, companies_df, radius_m)
    return unique, counts["cross_layer_overlap_count"]


def _resolved_companies(store: SpatialStore) -> tuple[pd.DataFrame, dict[str, int]]:
    cached = getattr(store, "company_resolution", None)
    if cached is not None:
        return cached
    return resolve_company_entities(store.pois_gdf, store.companies_gdf)


def _weighted_market_score(
    df: pd.DataFrame,
    weights: dict[str, float],
) -> pd.Series:
    component_columns = {
        "pop_density": "score_pop_density",
        "poi_density": "score_poi_density",
        "low_competition": "score_low_competition",
        "road_access": "score_road_access",
        "business_activity": "score_business_activity",
    }
    return sum(
        df[column] * weights[key] for key, column in component_columns.items()
    ).round(2)


def _market_potential_sensitivity(
    df: pd.DataFrame,
    weights: dict[str, float],
) -> dict[str, Any]:
    baseline = (
        df.sort_values(
            ["market_potential_score", "ward_code"],
            ascending=[False, True],
            kind="mergesort",
        )
        .reset_index(drop=True)
    )
    baseline_top = baseline.head(10)
    baseline_rank = {
        str(row["ward_code"]): int(rank)
        for rank, (_, row) in enumerate(baseline.iterrows(), start=1)
    }
    ward_name_by_code = {
        str(row["ward_code"]): str(row["name"])
        for _, row in baseline.iterrows()
    }
    scenarios = []

    for weight_name, base_weight in weights.items():
        for change_pct in (-20, 20):
            scenario_weights = dict(weights)
            scenario_weights[weight_name] = base_weight * (1 + change_pct / 100)
            weight_sum = sum(scenario_weights.values())
            scenario_weights = {
                key: round(value / weight_sum, 4)
                for key, value in scenario_weights.items()
            }

            scenario = df[["ward_code"]].copy()
            scenario["score"] = _weighted_market_score(df, scenario_weights)
            scenario = scenario.sort_values(
                ["score", "ward_code"],
                ascending=[False, True],
                kind="mergesort",
            ).reset_index(drop=True)
            scenario_top = scenario.head(10)
            scenario_rank = {
                str(row["ward_code"]): int(rank)
                for rank, (_, row) in enumerate(scenario.iterrows(), start=1)
            }
            baseline_codes = set(baseline_top["ward_code"].astype(str))
            scenario_codes = set(scenario_top["ward_code"].astype(str))
            changed_codes = baseline_codes | scenario_codes

            scenarios.append({
                "weight": weight_name,
                "change_pct": change_pct,
                "baseline_weight": weights[weight_name],
                "scenario_weight": scenario_weights[weight_name],
                "top_10_overlap_count": len(baseline_codes & scenario_codes),
                "entered_top_10": [
                    {"ward_code": code, "ward_name": ward_name_by_code[code]}
                    for code in sorted(scenario_codes - baseline_codes)
                ],
                "left_top_10": [
                    {"ward_code": code, "ward_name": ward_name_by_code[code]}
                    for code in sorted(baseline_codes - scenario_codes)
                ],
                "rank_changes": [
                    {
                        "ward_code": code,
                        "ward_name": ward_name_by_code[code],
                        "baseline_rank": baseline_rank[code],
                        "scenario_rank": scenario_rank[code],
                        "rank_delta": scenario_rank[code] - baseline_rank[code],
                    }
                    for code in sorted(changed_codes)
                ],
            })

    return {
        "top_n": 10,
        "method": (
            "Vary one weight by -20% or +20% relative to its baseline value, "
            "keep the other weights fixed, then renormalize weights to sum to 1."
        ),
        "baseline_top_10": baseline_top["ward_code"].astype(str).tolist(),
        "baseline_top_10_wards": [
            {"ward_code": str(row["ward_code"]), "ward_name": str(row["name"])}
            for _, row in baseline_top.iterrows()
        ],
        "scenarios": scenarios,
    }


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
    *,
    resolved: bool = False,
    competition_level: Literal["direct", "indirect", "unknown"] = "direct",
) -> tuple[pd.DataFrame, pd.DataFrame, str]:
    bt = business_type.strip().lower()
    if not resolved:
        comps_df, _ = resolve_company_entities(pois_df, comps_df)
    label = BUSINESS_TYPE_PRESETS.get(bt, {}).get("label", business_type)
    poi_levels, company_levels = _classify_competitors(pois_df, comps_df, bt)
    return pois_df.loc[poi_levels == competition_level], comps_df.loc[company_levels == competition_level], label


def _classify_competitors(
    pois_df: pd.DataFrame, comps_df: pd.DataFrame, business_type: str,
) -> tuple[pd.Series, pd.Series]:
    """Classify matched POIs and resolved companies using the shared segment rules."""
    if business_type not in BUSINESS_TYPE_PRESETS:
        bt = business_type.strip().lower()
        has_specific = _has_specific_poi_subcategory(pois_df)
        poi_match = pois_df["subcategory"].fillna("").astype(str).str.lower() == bt
        poi_match |= (pois_df["category"].fillna("").astype(str).str.lower() == bt) & ~has_specific
        poi_match |= _name_keyword_mask(pois_df, [business_type]) & ~has_specific
        company_match = comps_df["industry"].fillna("").astype(str).str.lower() == bt
        company_match |= _name_keyword_mask(comps_df, [business_type])
        return (
            pd.Series(np.where(poi_match, "direct", "unrelated"), index=pois_df.index),
            pd.Series(np.where(company_match, "direct", "unrelated"), index=comps_df.index),
        )
    from app.services.business_segments import classify_competition

    poi_levels = classify_competition(pois_df, business_type, is_company=False)
    company_levels = classify_competition(comps_df, business_type, is_company=True)
    return poi_levels, company_levels


def _competition_count_dict(poi_levels: pd.Series, company_levels: pd.Series) -> dict[str, int]:
    levels = pd.concat([poi_levels, company_levels], ignore_index=True)
    return {level: int((levels == level).sum()) for level in ("direct", "indirect", "unknown")}


def _store_competition_levels(
    store: SpatialStore, business_type: str, companies: pd.DataFrame,
) -> tuple[pd.Series, pd.Series]:
    cache = getattr(store, "_competition_level_cache", None)
    if cache is None:
        cache = {}
        store._competition_level_cache = cache
    if business_type not in BUSINESS_TYPE_PRESETS:
        return _classify_competitors(store.pois_gdf, companies, business_type)
    key = (business_type, id(store.pois_gdf), id(companies))
    if key not in cache:
        cache[key] = _classify_competitors(store.pois_gdf, companies, business_type)
    return cache[key]


def analyze_competitors(
    store: SpatialStore,
    business_type: str,
    ward_code: Optional[str] = None,
    competition_level: Literal["direct", "indirect", "unknown"] = "direct",
) -> dict[str, Any]:
    companies, _ = _resolved_companies(store)
    label = BUSINESS_TYPE_PRESETS.get(business_type.strip().lower(), {}).get("label", business_type)
    poi_levels, company_levels = _store_competition_levels(
        store, business_type.strip().lower(), companies
    )
    competition_counts = _competition_count_dict(poi_levels, company_levels)
    pois_m = store.pois_gdf.loc[poi_levels == competition_level]
    comps_m = companies.loc[company_levels == competition_level]

    competitor_features: list[dict[str, Any]] = []
    ward_comp_counts: dict[str, int] = {}

    for _, r in pois_m.iterrows():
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
                **place_provenance(r),
                "entity_source": "POI",
                "competition_level": competition_level,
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
                **place_provenance(r),
                "entity_source": "Company",
                "competition_level": competition_level,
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

    poi_counts_by_ward: dict[str, int] = {}
    if (
        "poi_count" not in store.wards_gdf.columns
        and store.pois_gdf is not None
        and not store.pois_gdf.empty
        and "ward_code" in store.pois_gdf.columns
    ):
        poi_counts_by_ward = (
            store.pois_gdf["ward_code"].astype(str).value_counts().to_dict()
        )

    ward_rows = []
    for _, w in store.wards_gdf.iterrows():
        wc = str(w["ward_code"])
        cnt = ward_comp_counts.get(wc, 0)
        area = float(w["area_km2"])
        pop = int(w["population"])
        density_km2 = round(cnt / area, 3) if area > 0 else 0.0
        per_1k = round(cnt * 1000.0 / pop, 3) if pop > 0 else 0.0
        if "poi_count" in w and not pd.isna(w["poi_count"]):
            poi_cnt = int(w["poi_count"])
        else:
            poi_cnt = int(poi_counts_by_ward.get(wc, 0))
        ward_rows.append({
            "ward_code": wc,
            "ward_name": str(w["name"]),
            "unit_type": str(w["unit_type"]),
            "competitor_count": cnt,
            "area_km2": area,
            "population": pop,
            "competitors_per_km2": density_km2,
            "competitors_per_1k_pop": per_1k,
            "residents_per_competitor": int(round(pop / cnt)) if cnt > 0 else None,
            "poi_count": poi_cnt,
            "poi_data_sufficient": poi_cnt >= LOW_POI_COUNT_THRESHOLD,
        })

    ward_rows.sort(key=lambda x: x["competitor_count"], reverse=True)
    # Assign competition level tier
    max_cnt = max((r["competitor_count"] for r in ward_rows), default=1) or 1
    for r in ward_rows:
        if not r["poi_data_sufficient"]:
            r["competition_level"] = "Thiếu dữ liệu"
            continue
        ratio = r["competitor_count"] / max_cnt
        r["competition_level"] = "Cao" if ratio >= 0.5 else ("Trung bình" if ratio >= 0.15 else "Thấp")

    return {
        "business_type": business_type,
        "business_label": label,
        "available_presets": [{"key": k, "label": v["label"]} for k, v in BUSINESS_TYPE_PRESETS.items()],
        "total_competitors": len(pois_m) + len(comps_m),
        "filtered_competitors": len(competitor_features),
        "competition_counts": competition_counts if not ward_code else {
            level: int(sum(
                (poi_levels == level) & (store.pois_gdf["ward_code"].astype(str) == str(ward_code))
            ) + sum(
                (company_levels == level) & (companies["ward_code"].astype(str) == str(ward_code))
            ))
            for level in ("direct", "indirect", "unknown")
        },
        "wards_with_competitors": sum(1 for r in ward_rows if r["competitor_count"] > 0),
        "by_ward": ward_rows,
        "geojson": {"type": "FeatureCollection", "features": competitor_features},
    }


def _project_geometry(geom, transformer):
    def _transform_coords(coords: np.ndarray) -> np.ndarray:
        x, y = transformer.transform(coords[:, 0], coords[:, 1])
        return np.column_stack((x, y))

    return shapely_transform(geom, _transform_coords)


def _extract_polygonal(geom):
    if geom.is_empty:
        return geom
    if geom.geom_type in ("Polygon", "MultiPolygon"):
        return geom
    if hasattr(geom, "geoms"):
        polys = [g for g in geom.geoms if g.geom_type in ("Polygon", "MultiPolygon") and not g.is_empty]
        if polys:
            merged = unary_union(polys)
            if merged.geom_type in ("Polygon", "MultiPolygon"):
                return merged
    return geom


def _dijkstra_distances(
    adj: list[list[tuple[int, float, int, bool]]],
    start_node: int,
    max_minutes: float,
) -> dict[int, float]:
    dist: dict[int, float] = {start_node: 0.0}
    heap: list[tuple[float, int]] = [(0.0, start_node)]
    while heap:
        cur_d, u = heapq.heappop(heap)
        if cur_d > dist.get(u, math.inf):
            continue
        if cur_d >= max_minutes:
            continue
        for v, w, *_ in adj[u]:
            nd = cur_d + w
            if nd <= max_minutes and nd < dist.get(v, math.inf):
                dist[v] = nd
                heapq.heappush(heap, (nd, v))
    return dist


_ISO_GRID_MM = 60_000
_ISO_FRAC_SCALE = 1_000_000
_ISO_GRID_SCALED = _ISO_GRID_MM * _ISO_FRAC_SCALE


def _add_exact_point_cells_mm(
    x_mm: int,
    y_mm: int,
    cells_by_row: dict[int, set[int]],
) -> None:
    gx_lo = (x_mm - 1) // _ISO_GRID_MM
    gx_hi = x_mm // _ISO_GRID_MM
    gy_lo = (y_mm - 1) // _ISO_GRID_MM
    gy_hi = y_mm // _ISO_GRID_MM
    xs = range(gx_lo, gx_hi + 1)
    for gy in range(gy_lo, gy_hi + 1):
        row = cells_by_row.get(gy)
        if row is None:
            cells_by_row[gy] = set(xs)
        else:
            row.update(xs)


def _rasterize_exact_subseg(
    ax: int,
    ay: int,
    bx: int,
    by: int,
    k_lo: int,
    k_hi: int,
    cells_by_row: dict[int, set[int]],
) -> None:
    dx0 = bx - ax
    dy0 = by - ay
    p0x = ax * _ISO_FRAC_SCALE + k_lo * dx0
    p0y = ay * _ISO_FRAC_SCALE + k_lo * dy0
    p1x = ax * _ISO_FRAC_SCALE + k_hi * dx0
    p1y = ay * _ISO_FRAC_SCALE + k_hi * dy0

    if p0x > p1x:
        p0x, p1x = p1x, p0x
        p0y, p1y = p1y, p0y

    gx_lo = (p0x - 1) // _ISO_GRID_SCALED
    gx_hi = p1x // _ISO_GRID_SCALED

    if p0x == p1x:
        y_lo, y_hi = (p0y, p1y) if p0y <= p1y else (p1y, p0y)
        gy_lo = (y_lo - 1) // _ISO_GRID_SCALED
        gy_hi = y_hi // _ISO_GRID_SCALED
        xs = range(gx_lo, gx_hi + 1)
        for gy in range(gy_lo, gy_hi + 1):
            row = cells_by_row.get(gy)
            if row is None:
                cells_by_row[gy] = set(xs)
            else:
                row.update(xs)
        return

    dx = p1x - p0x
    dy = p1y - p0y
    den = dx * _ISO_GRID_SCALED
    for gx in range(gx_lo, gx_hi + 1):
        x_left = gx * _ISO_GRID_SCALED
        x_right = x_left + _ISO_GRID_SCALED
        cx_lo = p0x if p0x > x_left else x_left
        cx_hi = p1x if p1x < x_right else x_right
        if dy >= 0:
            num_lo = p0y * dx + dy * (cx_lo - p0x)
            num_hi = p0y * dx + dy * (cx_hi - p0x)
        else:
            num_lo = p0y * dx + dy * (cx_hi - p0x)
            num_hi = p0y * dx + dy * (cx_lo - p0x)
        gy_lo = (num_lo - 1) // den
        gy_hi = num_hi // den
        for gy in range(gy_lo, gy_hi + 1):
            row = cells_by_row.get(gy)
            if row is None:
                cells_by_row[gy] = {gx}
            else:
                row.add(gx)


def _build_grid_polygon(cells_by_row: dict[int, set[int]], grid_size: float):
    rects = []
    for gy, cols in cells_by_row.items():
        if not cols:
            continue
        sorted_cols = sorted(cols)
        y0 = gy * grid_size
        y1 = (gy + 1) * grid_size
        run_start = run_end = sorted_cols[0]
        for col in sorted_cols[1:]:
            if col == run_end + 1:
                run_end = col
            else:
                rects.append(box(run_start * grid_size, y0, (run_end + 1) * grid_size, y1))
                run_start = run_end = col
        rects.append(box(run_start * grid_size, y0, (run_end + 1) * grid_size, y1))
    return union_all(rects)


def _build_catchment_utm(
    store: SpatialStore,
    lon: float,
    lat: float,
    radius_m: float,
    travel_mode: Literal["radius", "walk", "motorbike"] = "radius",
    travel_minutes: Optional[int] = None,
):
    center_wgs = Point(lon, lat)
    center_utm = _project_geometry(center_wgs, TO_UTM48N_TRANSFORMER)

    if travel_mode == "radius":
        buffer_utm = center_utm.buffer(radius_m, quad_segs=48)
        return (
            buffer_utm,
            "straight_line_geodesic",
            "Đây là khoảng cách tính theo đường chim bay, có thể ngắn hơn quãng đường di chuyển thực tế trên đường phố.",
            None,
            False,
        )

    mins = int(travel_minutes or 10)
    mode_vi = "đi bộ" if travel_mode == "walk" else "xe máy"
    store.ensure_road_network()

    snap_tree = store.road_snap_tree
    snap_nodes = store.road_snap_nodes
    fallback_dist = float(mins * (65.0 if travel_mode == "walk" else 250.0))

    if snap_tree is None or not snap_nodes:
        fb_geom = center_utm.buffer(fallback_dist, quad_segs=36)
        return (
            fb_geom,
            f"fallback_radius_{travel_mode}",
            (
                f"Khu vực này chưa có đủ dữ liệu đường OSM để lập vùng đẳng thời; "
                f"hệ thống tạm dùng bán kính tham chiếu {int(round(fallback_dist))} m cho {mins} phút {mode_vi}."
            ),
            mins,
            True,
        )

    nearest_idx = int(snap_tree.nearest(center_utm))
    snap_node = snap_nodes[nearest_idx]
    snap_pt = Point(store.road_node_coords[snap_node])
    snap_dist = float(center_utm.distance(snap_pt))
    access_mins = snap_dist / (75.0 if travel_mode == "walk" else 180.0)
    remaining_mins = float(mins) - access_mins

    if snap_dist > 1500.0 or remaining_mins <= 0.5:
        fb_geom = center_utm.buffer(fallback_dist, quad_segs=36)
        if snap_dist > 1500.0:
            reason = (
                f"Khu vực thưa dữ liệu đường OSM (đoạn đường gần nhất cách {int(round(snap_dist))} m)"
            )
        else:
            reason = (
                f"Thời gian tiếp cận mạng lưới đường (~{access_mins:.1f} phút, cách {int(round(snap_dist))} m) "
                f"gần hết quỹ {mins} phút {mode_vi}"
            )
        return (
            fb_geom,
            f"fallback_radius_{travel_mode}",
            (
                f"{reason}; hệ thống tạm ước tính vùng {mins} phút {mode_vi} bằng "
                f"bán kính tham chiếu {int(round(fallback_dist))} m."
            ),
            mins,
            True,
        )

    adj = store.adj_walk if travel_mode == "walk" else store.adj_moto_inbound
    dists = _dijkstra_distances(adj, snap_node, remaining_mins)

    grid_size = float(_ISO_GRID_MM) / 1000.0
    coords = store.road_node_coords
    edges_mm = getattr(store, "road_edges_mm", None)
    if edges_mm is None or (not edges_mm and store.road_edges):
        edges_mm = [
            tuple((int(round(p[0] * 1000.0)), int(round(p[1] * 1000.0))) for p in e)
            for e in store.road_edges
        ]
    edge_cumlens = store.road_edge_cumlens
    sx, sy = coords[snap_node]
    cells_by_row: dict[int, set[int]] = {}
    _add_exact_point_cells_mm(int(round(sx * 1000.0)), int(round(sy * 1000.0)), cells_by_row)
    seen_full: set[int] = set()
    for u, du in dists.items():
        for v, w, edge_id, is_forward in adj[u]:
            if w <= 0.0:
                continue
            pts = edges_mm[edge_id]
            if du + w <= remaining_mins:
                if edge_id in seen_full:
                    continue
                seen_full.add(edge_id)
                for k in range(len(pts) - 1):
                    _rasterize_exact_subseg(
                        pts[k][0],
                        pts[k][1],
                        pts[k + 1][0],
                        pts[k + 1][1],
                        0,
                        _ISO_FRAC_SCALE,
                        cells_by_row,
                    )
            elif du < remaining_mins:
                cl = edge_cumlens[edge_id]
                tot = cl[-1]
                if tot <= 0.0:
                    continue
                target_m = ((remaining_mins - du) / w) * tot
                if is_forward:
                    for k in range(len(pts) - 1):
                        sl = cl[k + 1] - cl[k]
                        if sl <= 0.0:
                            continue
                        if cl[k + 1] <= target_m:
                            _rasterize_exact_subseg(
                                pts[k][0],
                                pts[k][1],
                                pts[k + 1][0],
                                pts[k + 1][1],
                                0,
                                _ISO_FRAC_SCALE,
                                cells_by_row,
                            )
                        else:
                            kf = int(math.floor(max(0.0, min(1.0, (target_m - cl[k]) / sl)) * _ISO_FRAC_SCALE))
                            _rasterize_exact_subseg(
                                pts[k][0],
                                pts[k][1],
                                pts[k + 1][0],
                                pts[k + 1][1],
                                0,
                                kf,
                                cells_by_row,
                            )
                            break
                else:
                    for k in range(len(pts) - 2, -1, -1):
                        d0 = tot - cl[k + 1]
                        d1 = tot - cl[k]
                        sl = d1 - d0
                        if sl <= 0.0:
                            continue
                        if d1 <= target_m:
                            _rasterize_exact_subseg(
                                pts[k][0],
                                pts[k][1],
                                pts[k + 1][0],
                                pts[k + 1][1],
                                0,
                                _ISO_FRAC_SCALE,
                                cells_by_row,
                            )
                        else:
                            kf = int(math.floor(max(0.0, min(1.0, (target_m - d0) / sl)) * _ISO_FRAC_SCALE))
                            _rasterize_exact_subseg(
                                pts[k][0],
                                pts[k][1],
                                pts[k + 1][0],
                                pts[k + 1][1],
                                _ISO_FRAC_SCALE - kf,
                                _ISO_FRAC_SCALE,
                                cells_by_row,
                            )
                            break

    grid_geom = _build_grid_polygon(cells_by_row, grid_size)
    poly = grid_geom.buffer(30.0, quad_segs=2)
    catchment_utm = poly.union(center_utm.buffer(35.0, quad_segs=6))
    if not catchment_utm.is_valid:
        catchment_utm = catchment_utm.buffer(0)
    catchment_utm = _extract_polygonal(catchment_utm)

    road_count = len(store.roads_gdf) if store.roads_gdf is not None else 0
    road_count_vi = f"{road_count:,}".replace(",", ".")
    note = (
        f"Vùng tiếp cận {mins} phút {mode_vi} tính trên {road_count_vi} đoạn đường OSM "
        "theo tốc độ trung bình (không bao gồm kẹt xe thời gian thực)."
    )
    if travel_mode == "motorbike":
        note = (
            f"Vùng tiếp cận {mins} phút {mode_vi} tính trên {road_count_vi} đoạn đường OSM "
            "theo tốc độ trung bình, có xét đường 1 chiều (không bao gồm kẹt xe thời gian thực)."
        )
    return (
        catchment_utm,
        f"network_isochrone_{travel_mode}",
        note,
        mins,
        False,
    )


def _compute_road_context(
    store: SpatialStore,
    lon: float,
    lat: float,
    center_utm: Point,
) -> Optional[dict[str, Any]]:
    roads_gdf = getattr(store, "roads_gdf", None)
    if roads_gdf is None or roads_gdf.empty:
        return None

    ensure_fn = getattr(store, "ensure_roads_utm", None)
    if ensure_fn is not None:
        ensure_fn()
        roads_utm_tree = getattr(store, "roads_utm_tree", None)
        roads_utm_gdf = getattr(store, "roads_utm_gdf", None)
        if roads_utm_tree is None or roads_utm_gdf is None or roads_utm_gdf.empty:
            return None
        nearest_idx = int(roads_utm_tree.nearest(center_utm))
        geom_utm = roads_utm_gdf.geometry.iloc[nearest_idx]
        if geom_utm is None or geom_utm.is_empty:
            return None
        best_dist = float(center_utm.distance(geom_utm))
        if best_dist > 1500.0:
            return None
        best_idx = nearest_idx
    else:
        roads_tree = getattr(store, "roads_tree", None)
        if roads_tree is None:
            return None

        cand_idxs = list(roads_tree.query(box(lon - 0.002, lat - 0.002, lon + 0.002, lat + 0.002), predicate="intersects"))
        if not cand_idxs:
            cand_idxs = list(roads_tree.query(box(lon - 0.008, lat - 0.008, lon + 0.008, lat + 0.008), predicate="intersects"))
        if not cand_idxs:
            return None

        best_idx = -1
        best_dist = math.inf
        for idx in cand_idxs:
            i = int(idx)
            geom_wgs = roads_gdf.geometry.iloc[i]
            if geom_wgs is None or geom_wgs.is_empty:
                continue
            geom_utm = _project_geometry(geom_wgs, TO_UTM48N_TRANSFORMER)
            d = float(center_utm.distance(geom_utm))
            if d < best_dist:
                best_dist = d
                best_idx = i

        if best_idx < 0 or best_dist > 1500.0:
            return None

    row = roads_gdf.iloc[best_idx]
    name_val = str(row.get("name") or "").strip() or "Đường chưa đặt tên"
    ow_raw = str(row.get("oneway") or "").strip().lower()
    return {
        "nearest_road_name": name_val,
        "road_class": str(row.get("road_class") or "residential"),
        "road_class_vi": str(row.get("road_class_vi") or "Đường dân sinh"),
        "oneway": ow_raw in ("yes", "true", "1", "-1"),
        "distance_m": round(best_dist, 1),
    }


_ANCHOR_LABELS: dict[str, str] = {
    "education": "Cơ sở giáo dục",
    "healthcare": "Bệnh viện & phòng khám",
    "markets": "Chợ & Siêu thị",
    "lodging": "Lưu trú gần đây",
    "heritage": "Di tích & tham quan",
    "finance_office": "Ngân hàng & Doanh nghiệp",
}


def _compute_synergy_anchors(
    pois_in: pd.DataFrame,
    comps_in: pd.DataFrame,
    business_type: Optional[str],
    *,
    resolved: bool = False,
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    if not resolved:
        comps_in, _ = resolve_company_entities(pois_in, comps_in)
    sub = pois_in.get("subcategory", pd.Series("", index=pois_in.index)).fillna("").str.lower()
    cat = pois_in.get("category", pd.Series("", index=pois_in.index)).fillna("").str.lower()
    counts = {
        "education": int(sub.isin({"school", "university", "college", "tutoring_service", "language_school", "kindergarten"}).sum()),
        "healthcare": int(sub.isin({"hospital", "clinic", "doctors", "primary_care_or_general_clinic"}).sum()),
        "markets": int((sub.isin({"market", "marketplace", "supermarket", "mall", "shopping_mall"}) | (cat == "shopping_mall")).sum()),
        "lodging": int((sub.isin({"hotel", "guest_house", "hostel", "motel", "resort"}) | (cat == "accommodation")).sum()),
        "heritage": int(sub.isin({"attraction", "ruins", "city_gate", "tomb", "museum", "place_of_worship"}).sum()),
        "finance_office": int(sub.isin({"bank", "atm", "government"}).sum()) + len(comps_in),
    }

    bt = (business_type or "").strip().lower()
    if bt in {"cafe", "restaurant"}:
        order = ["lodging", "education", "finance_office", "heritage"]
    elif bt == "pharmacy":
        order = ["healthcare", "markets", "education", "finance_office"]
    elif bt in {"homestay", "hotel"}:
        order = ["heritage", "markets", "finance_office", "education"]
    else:
        order = ["education", "markets", "finance_office", "lodging"]

    selected = [{"key": k, "label": _ANCHOR_LABELS[k], "count": counts[k]} for k in order]
    return selected, counts


_FRONTAGE_LABELS: dict[str, str] = {
    "national": "Gần Quốc lộ",
    "provincial": "Gần Tỉnh lộ",
    "main": "Gần đường chính",
    "residential": "Gần đường dân sinh",
    "internal": "Gần đường nội bộ",
    "alley": "Gần kiệt / hẻm",
}


def _compute_location_dna(
    road_context: Optional[dict[str, Any]],
    anchor_counts: dict[str, int],
    business_type: Optional[str],
    competitor_count: int,
    residents_per_competitor: Optional[int],
    est_pop_total: int,
    poi_count: int = 0,
) -> list[str]:
    pills: list[str] = []

    if road_context and road_context["distance_m"] <= 80.0:
        frontage = _FRONTAGE_LABELS.get(road_context["road_class"])
        if frontage:
            pills.append(frontage)
        if road_context["oneway"]:
            pills.append("Đường 1 chiều")

    signal_pills: list[str] = []
    if anchor_counts.get("lodging", 0) >= 10 or anchor_counts.get("heritage", 0) >= 8:
        signal_pills.append("Cụm du lịch – lưu trú")
    if anchor_counts.get("education", 0) >= 4:
        signal_pills.append("Vành đai trường học")
    if anchor_counts.get("markets", 0) >= 2 or anchor_counts.get("finance_office", 0) >= 15:
        signal_pills.append("Khu giao thương – dịch vụ")
    if anchor_counts.get("healthcare", 0) >= 2:
        signal_pills.append("Cận bệnh viện – y tế")
    pills.extend(signal_pills[:2])

    if business_type and poi_count >= LOW_POI_COUNT_THRESHOLD:
        if competitor_count == 0 and est_pop_total >= 5000:
            pills.append("Chưa ghi nhận đối thủ")
        elif residents_per_competitor is not None and residents_per_competitor >= 5000:
            pills.append("Cạnh tranh thấp")
        elif residents_per_competitor is not None and residents_per_competitor <= 1200:
            pills.append("Cạnh tranh dày đặc")

    deduped: list[str] = []
    for p in pills:
        if p not in deduped:
            deduped.append(p)
        if len(deduped) >= 4:
            break
    return deduped


def analyze_radius(
    store: SpatialStore,
    lon: float,
    lat: float,
    radius_m: float,
    business_type: Optional[str] = None,
    travel_mode: Literal["radius", "walk", "motorbike"] = "radius",
    travel_minutes: Optional[int] = None,
) -> dict[str, Any]:
    # Transform center to UTM 48N (meters) and build geodesic radius or road network isochrone
    center_wgs = Point(lon, lat)
    center_utm = _project_geometry(center_wgs, TO_UTM48N_TRANSFORMER)
    buffer_utm, distance_type, distance_note, effective_minutes, isochrone_fallback = _build_catchment_utm(
        store,
        lon=lon,
        lat=lat,
        radius_m=radius_m,
        travel_mode=travel_mode,
        travel_minutes=travel_minutes,
    )
    buffer_wgs = _project_geometry(buffer_utm, TO_WGS84_TRANSFORMER)
    if not buffer_wgs.is_valid:
        buffer_wgs = buffer_wgs.buffer(0)
    buffer_wgs = _extract_polygonal(buffer_wgs)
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
    total_overlap_area_km2 = 0.0
    for wi in ward_idxs:
        w_utm_geom = store.wards_utm_gdf.geometry.iloc[wi]
        inter = buffer_utm.intersection(w_utm_geom)
        if inter.is_empty:
            continue
        inter_km2 = inter.area / 1_000_000.0
        total_overlap_area_km2 += inter_km2
        ward_geom_km2 = w_utm_geom.area / 1_000_000.0
        share = min(1.0, inter_km2 / ward_geom_km2) if ward_geom_km2 > 0 else 0.0
        w_row = store.wards_gdf.iloc[wi]
        grid = getattr(store, "population_grid", None)
        est_w_pop = (
            float(grid.estimate(inter, str(w_row["ward_code"])))
            if grid is not None
            else float(w_row["population"]) * share
        )
        est_pop_total += est_w_pop
        intersecting_wards.append({
            "ward_code": str(w_row["ward_code"]),
            "ward_name": str(w_row["name"]),
            "overlap_area_km2": round(inter_km2, 3),
            "overlap_pct": round(share * 100.0, 2),
            "_exact_share": share,
            "ward_official_population": int(w_row["population"]),
            "estimated_population_in_radius": int(round(est_w_pop)),
        })
    intersecting_wards.sort(key=lambda x: x["overlap_area_km2"], reverse=True)
    buffer_area_exact_km2 = buffer_utm.area / 1_000_000.0
    prov_utm_geom = getattr(store, "province_utm_geom", None)
    if prov_utm_geom is not None:
        prov_inter = buffer_utm.intersection(prov_utm_geom)
        province_overlap_km2 = (
            float(prov_inter.area) / 1_000_000.0 if not prov_inter.is_empty else 0.0
        )
    else:
        province_overlap_km2 = total_overlap_area_km2
    buffer_coverage_pct = (
        round(min(100.0, (province_overlap_km2 / buffer_area_exact_km2) * 100.0), 1)
        if buffer_area_exact_km2 > 0
        else 0.0
    )
    is_partially_outside_province = buffer_coverage_pct < 98.0
    coverage_note = (
        f"Lưu ý vùng biên: chỉ {buffer_coverage_pct}% diện tích vùng khảo sát nằm trong địa giới Thành phố Huế; "
        "dân số ước tính và POI/đối thủ chỉ phản ánh phần nằm trong tỉnh."
        if is_partially_outside_province
        else None
    )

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

    # Keep the raw layers available in their own previews. For combined
    # metrics use the same citywide canonical entity even at buffer edges.
    canonical_companies, _ = _resolved_companies(store)
    local_companies = comps_in.loc[comps_in.index.isin(canonical_companies.index)]
    competitors_list = []
    radius_competition_counts = {"direct": 0, "indirect": 0, "unknown": 0}
    if business_type:
        poi_levels, company_levels = _classify_competitors(
            pois_in, local_companies, business_type.strip().lower()
        )
        radius_competition_counts = _competition_count_dict(poi_levels, company_levels)
        pm = pois_in.loc[poi_levels == "direct"]
        cm = local_companies.loc[company_levels == "direct"]
        for _, r in pm.iterrows():
            competitors_list.append({
                **place_provenance(r),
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
            competitors_list.append({
                **place_provenance(r),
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
            **place_provenance(r),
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
            **place_provenance(r),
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

    tourism_context = compute_radius_tourism_context(
        lon=lon, lat=lat, pois_in=pois_in,
    )
    public_intersecting_wards = [
        {k: v for k, v in iw.items() if not k.startswith("_")}
        for iw in intersecting_wards
    ]

    center_ward_code = ""
    center_ward_name = ""
    for wi in ward_idxs:
        if store.wards_utm_gdf.geometry.iloc[wi].covers(center_utm):
            cw_row = store.wards_gdf.iloc[wi]
            center_ward_code = str(cw_row.get("ward_code", ""))
            center_ward_name = str(cw_row.get("name", ""))
            break
    if not center_ward_code and intersecting_wards:
        center_ward_code = intersecting_wards[0]["ward_code"]
        center_ward_name = intersecting_wards[0]["ward_name"]

    est_pop_int = int(round(est_pop_total))
    competitor_count = len(competitors_list)
    residents_per_competitor = (
        int(round(est_pop_int / competitor_count))
        if business_type and competitor_count > 0
        else None
    )
    road_context = _compute_road_context(store, lon=lon, lat=lat, center_utm=center_utm)
    synergy_anchors, anchor_counts = _compute_synergy_anchors(pois_in, local_companies, business_type, resolved=True)
    location_dna = _compute_location_dna(
        road_context=road_context,
        anchor_counts=anchor_counts,
        business_type=business_type,
        competitor_count=competitor_count,
        residents_per_competitor=residents_per_competitor,
        est_pop_total=est_pop_int,
        poi_count=int(len(pois_in)),
    )

    pop_method = (
        "Dân số ước tính từ lưới WorldPop 100 m, đã hiệu chỉnh để tổng theo từng xã/phường khớp dân số chính thức năm 2025; không phải số đo trực tiếp."
        if getattr(store, "population_grid", None) is not None
        else "Dân số được ước tính theo tỷ trọng diện tích giao cắt với dân số chính thức năm 2025 của từng xã/phường, giả định dân cư phân bố đồng đều trong mỗi đơn vị; không phải số đo trực tiếp."
    )
    feature_props: dict[str, Any] = {
        "radius_m": radius_m,
        "area_km2": area_km2,
        "travel_mode": travel_mode,
    }


    if effective_minutes is not None:
        feature_props["travel_minutes"] = effective_minutes

    return {
        "center": {"lon": round(lon, 6), "lat": round(lat, 6)},
        "center_ward_code": center_ward_code,
        "center_ward_name": center_ward_name,
        "radius_m": radius_m,
        "radius_km": round(radius_m / 1000.0, 2),
        "travel_mode": travel_mode,
        "travel_minutes": effective_minutes,
        "distance_type": distance_type,
        "distance_note": distance_note,
        "isochrone_fallback": isochrone_fallback,
        "area_km2": area_km2,
        "buffer_coverage_pct": buffer_coverage_pct,
        "is_partially_outside_province": is_partially_outside_province,
        "coverage_note": coverage_note,
        "intersecting_wards": public_intersecting_wards,
        "estimated_population": est_pop_int,
        "population_estimation_method": pop_method,
        "poi_count": int(len(pois_in)),
        "company_count": int(len(comps_in)),
        "poi_by_category": poi_by_cat,
        "companies_by_industry": comp_by_ind,
        "competitor_filter": business_type,
        "competitor_count": competitor_count,
        "competition_counts": radius_competition_counts,
        "residents_per_competitor": residents_per_competitor,
        "competitors": competitors_list[:80],
        "road_context": road_context,
        "synergy_anchors": synergy_anchors,
        "location_dna": location_dna,
        "tourism_context": tourism_context,
        "buffer_geojson": {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "properties": feature_props,
                    "geometry": mapping(buffer_wgs),
                }
            ],
        },
        "pois_in_radius": pois_preview,
        "companies_in_radius": comps_preview,
    }


def analyze_radius_places(
    store: SpatialStore,
    lon: float,
    lat: float,
    radius_m: float,
    group: Literal["competitors", "accommodation", "food_beverage"],
    business_type: Optional[str] = None,
    travel_mode: Literal["radius", "walk", "motorbike"] = "radius",
    travel_minutes: Optional[int] = None,
    competition_level: Literal["direct", "indirect", "unknown"] = "direct",
) -> dict[str, Any]:
    """Return all matching place points within the exact radius-analysis catchment."""
    if group == "competitors" and not business_type:
        return {"type": "FeatureCollection", "features": []}
    buffer_utm, *_ = _build_catchment_utm(
        store, lon=lon, lat=lat, radius_m=radius_m,
        travel_mode=travel_mode, travel_minutes=travel_minutes,
    )
    poi_idxs = list(store.pois_utm_tree.query(buffer_utm, predicate="intersects"))
    pois = store.pois_gdf.iloc[poi_idxs].copy() if poi_idxs else store.pois_gdf.iloc[0:0].copy()
    if group == "competitors":
        comp_idxs = list(store.companies_utm_tree.query(buffer_utm, predicate="intersects"))
        comps = store.companies_gdf.iloc[comp_idxs]
        canonical, _ = _resolved_companies(store)
        comps = comps.loc[comps.index.isin(canonical.index)]
        if business_type:
            poi_levels, company_levels = _classify_competitors(
                pois, comps, business_type.strip().lower()
            )
            pois = pois.loc[poi_levels == competition_level]
            comps = comps.loc[company_levels == competition_level]
    else:
        pois = _clean_tourism_pois(pois)
        pois = pois.loc[pois["category"] == group]
        comps = store.companies_gdf.iloc[0:0]

    features = []
    for frame, is_company in ((pois, False), (comps, True)):
        for _, row in frame.iterrows():
            def val(key: str, fallback: Any = None):
                value = row.get(key, fallback)
                if value is None or pd.isna(value):
                    return None
                return value.item() if isinstance(value, np.generic) else value

            place_id = str(val("id", ""))
            props = {
                "id": place_id,
                "name": str(val("name", "")),
                "category": str(val("category", "business" if is_company else "")),
                "category_vi": str(val("category_vi", val("industry", ""))),
                "subcategory": val("subcategory"),
                "address": val("address"), "phone": val("phone"),
                "website": val("website"), "opening_hours": val("opening_hours"),
                "ward_name": val("ward_name"), "status": val("status"),
                "industry": val("industry"), **place_provenance(row),
            }
            if group == "competitors":
                props["competition_level"] = competition_level
            features.append({
                "type": "Feature", "id": place_id, "properties": props,
                "geometry": {"type": "Point", "coordinates": [float(val("lon")), float(val("lat"))]},
            })
    return {"type": "FeatureCollection", "features": features}

def _estimate_area_weighted_population(store: SpatialStore, geom_utm) -> float:
    """Estimate population by ward, using the reweighted grid when available."""
    if geom_utm.is_empty:
        return 0.0
    ward_idxs = list(store.wards_utm_tree.query(geom_utm, predicate="intersects"))
    est_pop = 0.0
    grid = getattr(store, "population_grid", None)
    for wi in ward_idxs:
        ward_row = store.wards_gdf.iloc[wi]
        ward_geom = store.wards_utm_gdf.geometry.iloc[wi]
        inter = geom_utm.intersection(ward_geom)
        if inter.is_empty:
            continue
        if grid is not None:
            est_pop += float(grid.estimate(inter, str(ward_row["ward_code"])))
        else:
            ward_area = ward_geom.area
            share = min(1.0, inter.area / ward_area) if ward_area > 0 else 0.0
            est_pop += float(ward_row["population"]) * share
    return est_pop


def analyze_compare_overlap(
    store: SpatialStore,
    sites: list[dict[str, Any]],
    radius_m: float = 1000.0,
    travel_mode: Literal["radius", "walk", "motorbike"] = "radius",
    travel_minutes: Optional[int] = None,
) -> dict[str, Any]:
    geoms = []
    fallback_flags: list[bool] = []
    effective_minutes: Optional[int] = None
    for site in sites:
        g, _, _, eff_min, is_fb = _build_catchment_utm(
            store,
            lon=float(site["lon"]),
            lat=float(site["lat"]),
            radius_m=float(radius_m),
            travel_mode=travel_mode,
            travel_minutes=travel_minutes,
        )
        geoms.append(g)
        fallback_flags.append(bool(is_fb))
        effective_minutes = eff_min

    union_geom = unary_union(geoms)
    sum_area_exact = sum(g.area for g in geoms) / 1_000_000.0
    net_area_exact = union_geom.area / 1_000_000.0

    site_pops = [_estimate_area_weighted_population(store, g) for g in geoms]
    sum_est_pop = int(round(sum(site_pops)))
    net_est_pop = int(round(_estimate_area_weighted_population(store, union_geom)))

    pairwise_inters = []
    pairs: list[dict[str, Any]] = []
    for i in range(len(sites)):
        for j in range(i + 1, len(sites)):
            inter = geoms[i].intersection(geoms[j])
            if not inter.is_empty:
                pairwise_inters.append(inter)
            inter_area = float(inter.area) / 1_000_000.0 if not inter.is_empty else 0.0
            pair_denom = min(geoms[i].area, geoms[j].area) / 1_000_000.0
            pair_pct = (
                round(min(100.0, (inter_area / pair_denom) * 100.0), 1)
                if pair_denom > 0
                else 0.0
            )
            pairs.append({
                "from_label": str(sites[i]["label"]),
                "to_label": str(sites[j]["label"]),
                "overlap_area_km2": round(inter_area, 3),
                "overlap_pct": pair_pct,
            })

    multi_covered = unary_union(pairwise_inters) if pairwise_inters else None
    overlap_area_exact = (
        float(multi_covered.area) / 1_000_000.0
        if (multi_covered is not None and not multi_covered.is_empty)
        else 0.0
    )
    overlap_est_pop = (
        int(round(_estimate_area_weighted_population(store, multi_covered)))
        if (multi_covered is not None and not multi_covered.is_empty)
        else 0
    )
    overlap_pct = (
        round(min(100.0, (overlap_area_exact / net_area_exact) * 100.0), 1)
        if net_area_exact > 0
        else 0.0
    )

    if overlap_pct < 15.0:
        assessment = "Ít trùng vùng khách — độ phủ tốt"
    elif overlap_pct < 40.0:
        assessment = "Trùng một phần vùng khách"
    else:
        assessment = "Trùng nhiều — cân nhắc tránh tự giành khách"

    return {
        "site_count": len(sites),
        "travel_mode": travel_mode,
        "travel_minutes": effective_minutes,
        "net_area_km2": round(net_area_exact, 3),
        "sum_area_km2": round(sum_area_exact, 3),
        "overlap_area_km2": round(overlap_area_exact, 3),
        "overlap_pct": overlap_pct,
        "net_estimated_population": net_est_pop,
        "sum_estimated_population": sum_est_pop,
        "overlap_estimated_population": overlap_est_pop,
        "pairs": pairs,
        "assessment": assessment,
        "has_fallback": any(fallback_flags),
        "overlap_method_note": (
            "Tỷ lệ trùng chung tính bằng diện tích phủ bởi từ 2 điểm trở lên chia tổng diện tích phủ ròng (dân số trùng tính trên cùng vùng phủ ≥2 điểm); từng cặp tính trên diện tích vùng nhỏ hơn."
        ),
    }


def analyze_market_potential(
    store: SpatialStore,
    business_type: str = "cafe",
    w_pop_density: Optional[float] = None,
    w_poi_density: Optional[float] = None,
    w_low_competition: Optional[float] = None,
    w_road_access: Optional[float] = None,
    w_business_activity: Optional[float] = None,
    *, radar: bool = False,
) -> dict[str, Any]:
    preset = BUSINESS_TYPE_PRESETS.get(business_type.lower(), BUSINESS_TYPE_PRESETS["cafe"])
    dw = preset["default_weights"]

    weights_raw = {
        "pop_density": dw["pop_density"] * 100.0 if w_pop_density is None else max(0.0, w_pop_density),
        "poi_density": dw["poi_density"] * 100.0 if w_poi_density is None else max(0.0, w_poi_density),
        "low_competition": dw["low_competition"] * 100.0 if w_low_competition is None else max(0.0, w_low_competition),
        "road_access": dw["road_access"] * 100.0 if w_road_access is None else max(0.0, w_road_access),
        "business_activity": dw["business_activity"] * 100.0 if w_business_activity is None else max(0.0, w_business_activity),
    }
    w_sum = sum(weights_raw.values())
    if w_sum <= 0:
        weights = dict(dw)
    else:
        weights = {k: round(v / w_sum, 4) for k, v in weights_raw.items()}

    resolved_companies, overlap_counts = _resolved_companies(store)
    poi_levels, company_levels = _store_competition_levels(
        store, business_type.strip().lower(), resolved_companies
    )
    direct_wards = pd.concat(
        [
            store.pois_gdf.loc[poi_levels == "direct", ["ward_code"]],
            resolved_companies.loc[company_levels == "direct", ["ward_code"]],
        ],
        ignore_index=True,
    )
    comp_count_map = direct_wards["ward_code"].astype(str).value_counts().to_dict()
    population_by_ward = store.wards_gdf.set_index(
        store.wards_gdf["ward_code"].astype(str)
    )["population"].to_dict()
    comp_per_1k_map = {
        code: round(count * 1000.0 / population_by_ward[code], 3)
        if population_by_ward.get(code, 0) > 0 else 0.0
        for code, count in comp_count_map.items()
    }

    df = store.wards_gdf.copy()
    unique_company_counts = resolved_companies.groupby("ward_code").size().to_dict()
    df["unique_company_count"] = df["ward_code"].map(
        lambda code: int(unique_company_counts.get(code, 0))
    )
    df["unique_companies_per_1k_pop"] = (
        df["unique_company_count"] * 1000.0 / df["population"].replace(0, 1)
    )
    # Use log1p before Min-Max normalization for heavily right-skewed urban-vs-mountainous indicators
    # so mountainous communes aren't crushed to 0 while urban core isn't the sole non-zero cluster
    df["poi_density_km2"] = df["poi_count"] / df["area_km2"].replace(0, 1)
    df["sector_comp_per_1k"] = df["ward_code"].map(lambda c: comp_per_1k_map.get(c, 0.0))
    df["sector_comp_count"] = df["ward_code"].map(lambda c: comp_count_map.get(c, 0))

    df["score_pop_density"] = _min_max_norm(df["density"].apply(math.log1p))
    df["score_poi_density"] = _min_max_norm(df["poi_density_km2"].apply(math.log1p))
    # Lower competitor saturation per 1,000 residents -> higher opportunity score (100 - norm)
    df["score_low_competition"] = (100.0 - _min_max_norm(df["sector_comp_per_1k"].apply(math.log1p))).round(2)
    df["poi_data_sufficient"] = df["poi_count"] >= LOW_POI_COUNT_THRESHOLD
    df.loc[~df["poi_data_sufficient"], "score_low_competition"] = 50.0
    df["score_road_access"] = _min_max_norm(df["road_density_km_per_km2"].apply(math.log1p))
    df["score_business_activity"] = _min_max_norm(df["unique_companies_per_1k_pop"].apply(math.log1p))

    df["market_potential_score"] = _weighted_market_score(df, weights)

    sensitivity_analysis = None if radar else _market_potential_sensitivity(df, weights)
    df = df.sort_values(
        ["market_potential_score", "ward_code"],
        ascending=[False, True],
        kind="mergesort",
    ).reset_index(drop=True)
    df["rank"] = df.index + 1

    def tier(score: float) -> str:
        if score >= 70:
            return "Rất cao"
        if score >= 55:
            return "Cao"
        if score >= 40:
            return "Trung bình"
        return "Thấp"

    # Share the cleaned tourism POI aggregation so attraction/accommodation counts match /api/tourism/overview
    from app.services.tourism import _get_static_tourism_aggregates

    tourism_static = _get_static_tourism_aggregates(store)
    accom_by_ward = tourism_static["accom_by_ward"]
    attr_by_ward = tourism_static["attr_by_ward"]
    rankings = []
    for _, r in df.iterrows():
        score_val = float(r["market_potential_score"])
        t = tier(score_val)
        wc = str(r["ward_code"])
        accom_cnt = int(accom_by_ward.get(wc, 0))
        attr_cnt = int(attr_by_ward.get(wc, 0))
        comp_cnt = int(r["sector_comp_count"])
        poi_sufficient = bool(r["poi_data_sufficient"])

        # Clear plain-Vietnamese strength & main risk for investor decision cards
        pop_vi = f"{int(r['population']):,}".replace(",", ".")
        density_vi = f"{int(round(float(r['density']))):,}".replace(",", ".")
        if accom_cnt >= 30:
            strength = f"Tập trung {accom_cnt} cơ sở lưu trú trên bản đồ"
        elif attr_cnt >= 15:
            strength = f"Gần {attr_cnt} điểm di sản/tham quan và {pop_vi} dân"
        elif float(r["density"]) >= 3000:
            strength = f"Mật độ dân cư cao ({density_vi} ng/km²)"
        else:
            strength = f"{pop_vi} dân trong khu vực"

        if not poi_sufficient:
            main_risk = f"Ít dữ liệu bản đồ ({int(r['poi_count'])} điểm) — cần khảo sát thực tế"
        elif comp_cnt >= 40:
            main_risk = f"Cạnh tranh rất cao ({comp_cnt} đối thủ) — cần kiểm tra giá thuê & ngày mưa"
        elif comp_cnt >= 15:
            main_risk = f"Đã có {comp_cnt} đối thủ — cần chọn phân khúc rõ nét"
        elif accom_cnt <= 5 and business_type.lower() in {"hotel", "homestay"}:
            main_risk = "Cần kiểm tra quy hoạch khu vực & thói quen lưu trú qua đêm"
        else:
            main_risk = "Cần kiểm tra lưu lượng xe thực tế và sức mua mùa mưa"

        ward_density = float(r["density"])
        if radar:
            rankings.append({
                "business": business_type,
                "ward_code": wc,
                "ward_name": str(r["name"]),
                "market_potential_score": score_val,
                "potential_tier": t,
                "poi_data_sufficient": poi_sufficient,
                "data_status": "đủ dữ liệu" if poi_sufficient else "thiếu dữ liệu",
                "sector_competitors": comp_cnt,
                "population": int(r["population"]),
                "poi_count": int(r["poi_count"]),
                "accommodation_count": accom_cnt,
                "attraction_count": attr_cnt,
                "density": ward_density,
                "road_density": float(r["road_density_km_per_km2"]),
                "components": {
                    "pop_density": float(r["score_pop_density"]),
                    "poi_density": float(r["score_poi_density"]),
                    "low_competition": float(r["score_low_competition"]),
                    "road_access": float(r["score_road_access"]),
                    "business_activity": float(r["score_business_activity"]),
                },
            })
            continue
        rec = {
            "rank": int(r["rank"]),
            "ward_code": wc,
            "ward_name": str(r["name"]),
            "unit_type": str(r["unit_type"]),
            "market_potential_score": score_val,
            "potential_tier": t,
            "population": int(r["population"]),
            "area_km2": float(r["area_km2"]),
            "density": float(r["density"]),
            "poi_count": int(r["poi_count"]),
            "accommodation_count": accom_cnt,
            "attraction_count": attr_cnt,
            "company_count": int(r["company_count"]),
            "unique_company_count": int(r["unique_company_count"]),
            "sector_competitors": comp_cnt,
            "residents_per_competitor": int(round(int(r["population"]) / comp_cnt)) if comp_cnt > 0 else None,
            "strength": strength,
            "main_risk": main_risk,
            "data_status": (
                "đủ dữ liệu" if poi_sufficient else "thiếu dữ liệu"
            ),
            "poi_data_sufficient": poi_sufficient,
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
            "low_poi_count_threshold": LOW_POI_COUNT_THRESHOLD,
            "low_poi_policy": (
                "Xã/phường có ít hơn ngưỡng POI được gắn cờ 'thiếu dữ liệu'; thành phần "
                "điểm cạnh tranh được đặt ở mức trung tính 50, không suy diễn ít POI thành "
                "cạnh tranh thấp."
            ),
            **overlap_counts,
            "business_activity_counting": (
                "Ưu tiên POI, loại doanh nghiệp trùng mã và loại đối tượng OSM hoặc cùng tên "
                "chuẩn hóa, cùng nhóm ngành trong 50 m. Tách ATM và chi nhánh ngân hàng."
            ),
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
        "sensitivity_analysis": sensitivity_analysis,
    }
