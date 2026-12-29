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
import math
import re
from typing import Any, Optional

import numpy as np
import pandas as pd
from shapely import transform as shapely_transform
from shapely.geometry import Point, mapping

from app.services.spatial_store import (
    SpatialStore,
    TO_UTM48N_TRANSFORMER,
    TO_WGS84_TRANSFORMER,
    normalize_search,
)
from app.services.tourism import (
    HUE_KEY_LANDMARKS,
    analyze_tourism_overview,
    compute_radius_tourism_context,
)

LOW_POI_COUNT_THRESHOLD = 5
URBAN_RENT_WARD_CODES = {"19753", "19774", "19777", "19813", "19815"}
_PHO_TAY_LANDMARK = next(
    (lm for lm in HUE_KEY_LANDMARKS if lm["id"] == "lm_pho_tay"),
    {"lon": 107.594159, "lat": 16.469621},
)
_PHO_TAY_UTM = Point(*TO_UTM48N_TRANSFORMER.transform(_PHO_TAY_LANDMARK["lon"], _PHO_TAY_LANDMARK["lat"]))
UNIT_ECONOMICS_DISCLAIMER = (
    "Ước tính sơ bộ theo giả định vận hành và dữ liệu GIS tham khảo — "
    "hãy chỉnh tiền thuê và giá bán theo mặt bằng thực tế trước khi ký hợp đồng."
)
UNSUPPORTED_FINANCE_NOTE = (
    "Mô hình này phụ thuộc vốn lưu động/giấy phép đặc thù, không áp dụng mẫu ước tính F&B/Lưu trú."
)

# Business type presets mapping user-friendly Vietnamese retail types -> POI & Company matchers
BUSINESS_TYPE_PRESETS: dict[str, dict[str, Any]] = {
    "cafe": {
        "label": "Quán cà phê & Trà sữa",
        "poi_subcategories": {"cafe", "ice_cream"},
        "poi_categories": set(),
        "keywords": ["cafe", "ca phe", "coffee", "tra sua", "highlands", "phuc long", "trung nguyen"],
        "company_industries": {"Ẩm thực & F&B"},
        "default_weights": {"pop_density": 0.30, "poi_density": 0.25, "low_competition": 0.20, "road_access": 0.15, "business_activity": 0.10},
        "finance_defaults": {
            "supported": True,
            "mode": "orders",
            "initial_capex_million": 180,
            "avg_ticket_vnd": 45000,
            "contribution_margin_pct": 60,
            "fixed_staff_overhead_million": 28,
            "peak_orders_per_day": 95,
        },
    },
    "hue_specialty": {
        "label": "Quán đặc sản Huế (Bún bò, Cơm hến, Bánh)",
        "poi_subcategories": set(),
        "poi_categories": set(),
        "keywords": ["bun bo", "com hen", "banh beo", "banh khoai", "banh ep", "banh loc", "nem lui", "che", "com cung dinh", "mon hue", "dac san"],
        "company_industries": set(),
        "default_weights": {"pop_density": 0.25, "poi_density": 0.30, "low_competition": 0.25, "road_access": 0.15, "business_activity": 0.05},
        "finance_defaults": {
            "supported": True,
            "mode": "orders",
            "initial_capex_million": 150,
            "avg_ticket_vnd": 55000,
            "contribution_margin_pct": 55,
            "fixed_staff_overhead_million": 28,
            "peak_orders_per_day": 95,
        },
    },
    "restaurant": {
        "label": "Nhà hàng & Quán ăn",
        "poi_subcategories": {"restaurant", "fast_food", "food_court", "bar", "pub"},
        "poi_categories": set(),
        "keywords": ["nha hang", "quan an", "bun bo", "com", "restaurant", "am thuc", "kfc", "lotteria", "jollibee"],
        "company_industries": {"Ẩm thực & F&B"},
        "default_weights": {"pop_density": 0.35, "poi_density": 0.20, "low_competition": 0.20, "road_access": 0.15, "business_activity": 0.10},
        "finance_defaults": {
            "supported": True,
            "mode": "orders",
            "initial_capex_million": 300,
            "avg_ticket_vnd": 150000,
            "contribution_margin_pct": 50,
            "fixed_staff_overhead_million": 52,
            "peak_orders_per_day": 65,
        },
    },
    "homestay": {
        "label": "Homestay & Lưu trú nhỏ",
        "poi_subcategories": {"guest_house", "hostel", "apartment", "chalet"},
        "poi_categories": set(),
        "keywords": ["homestay", "nha nghi", "villa", "hostel", "guest house"],
        "company_industries": set(),
        "default_weights": {"pop_density": 0.10, "poi_density": 0.40, "low_competition": 0.25, "road_access": 0.15, "business_activity": 0.10},
        "finance_defaults": {
            "supported": True,
            "mode": "rooms",
            "initial_capex_million": 350,
            "adr_vnd": 600000,
            "room_count": 6,
            "contribution_margin_pct": 70,
            "fixed_staff_overhead_million": 15,
            "peak_occupancy_pct": 65,
        },
    },
    "convenience": {
        "label": "Siêu thị & Cửa hàng tiện lợi",
        "poi_subcategories": {"convenience", "supermarket", "department_store", "general", "greengrocer", "bakery"},
        "poi_categories": {"retail_market"},
        "keywords": ["winmart", "vinmart", "coopmart", "bach hoa", "sieu thi", "tien loi", "tap hoa", "mart"],
        "company_industries": {"Thương mại & Bán lẻ"},
        "default_weights": {"pop_density": 0.35, "poi_density": 0.20, "low_competition": 0.20, "road_access": 0.15, "business_activity": 0.10},
        "finance_defaults": {
            "supported": True,
            "mode": "orders",
            "initial_capex_million": 180,
            "avg_ticket_vnd": 75000,
            "contribution_margin_pct": 22,
            "fixed_staff_overhead_million": 20,
            "peak_orders_per_day": 145,
        },
    },
    "pharmacy": {
        "label": "Nhà thuốc & Phòng khám",
        "poi_subcategories": {"pharmacy", "clinic", "doctors", "dentist", "hospital"},
        "poi_categories": {"healthcare"},
        "keywords": ["nha thuoc", "duoc", "long chau", "pharmacity", "phong kham", "benh vien"],
        "company_industries": {"Y tế & Dược phẩm"},
        "default_weights": {"pop_density": 0.40, "poi_density": 0.15, "low_competition": 0.25, "road_access": 0.15, "business_activity": 0.05},
        "finance_defaults": {"supported": False},
    },
    "hotel": {
        "label": "Khách sạn & Lưu trú du lịch",
        "poi_subcategories": {"hotel", "motel", "guest_house", "hostel", "resort", "apartment", "chalet"},
        "poi_categories": {"accommodation"},
        "keywords": ["hotel", "khach san", "resort", "homestay", "nha nghi", "villa"],
        "company_industries": {"Du lịch & Lưu trú"},
        "default_weights": {"pop_density": 0.15, "poi_density": 0.35, "low_competition": 0.15, "road_access": 0.20, "business_activity": 0.15},
        "finance_defaults": {
            "supported": True,
            "mode": "rooms",
            "initial_capex_million": 1200,
            "adr_vnd": 900000,
            "room_count": 18,
            "contribution_margin_pct": 65,
            "fixed_staff_overhead_million": 60,
            "peak_occupancy_pct": 62,
        },
    },
    "bank": {
        "label": "Ngân hàng & Tài chính",
        "poi_subcategories": {"bank", "atm"},
        "poi_categories": {"finance"},
        "keywords": ["ngan hang", "bank", "atm", "vietcombank", "bidv", "vietinbank", "agribank", "bao hiem"],
        "company_industries": {"Tài chính - Ngân hàng - Bảo hiểm"},
        "default_weights": {"pop_density": 0.25, "poi_density": 0.20, "low_competition": 0.15, "road_access": 0.15, "business_activity": 0.25},
        "finance_defaults": {"supported": False},
    },
    "education": {
        "label": "Giáo dục & Đào tạo",
        "poi_subcategories": {"school", "university", "college", "kindergarten", "language_school"},
        "poi_categories": {"education"},
        "keywords": ["truong", "dai hoc", "anh ngu", "trung tam dao tao", "mam non"],
        "company_industries": set(),
        "default_weights": {"pop_density": 0.40, "poi_density": 0.15, "low_competition": 0.20, "road_access": 0.20, "business_activity": 0.05},
        "finance_defaults": {"supported": False},
    },
}


def get_business_presets() -> list[dict[str, Any]]:
    return [
        {
            "key": k,
            "label": v["label"],
            "default_weights": v["default_weights"],
            "finance_defaults": v["finance_defaults"],
        }
        for k, v in BUSINESS_TYPE_PRESETS.items()
    ]


def _get_rent_tier(
    ward_code: str,
    density: float,
    distance_to_pho_tay_m: Optional[float] = None,
) -> dict[str, Any]:
    if ward_code == "19789" and (distance_to_pho_tay_m is None or distance_to_pho_tay_m <= 1800.0):
        return {
            "rent_tier": "prime",
            "rent_tier_label": "Phố Tây / Mặt tiền lõi Thuận Hóa",
            "rent_range_million": [30, 100],
            "suggested_rent_million": 45.0,
            "deposit_months": 3,
        }
    if ward_code in URBAN_RENT_WARD_CODES or ward_code == "19789" or density >= 1800.0:
        return {
            "rent_tier": "urban",
            "rent_tier_label": "Lõi Di sản & Nội đô (Phú Xuân, Kim Long, Vỹ Dạ, An Cựu, Thủy Xuân)",
            "rent_range_million": [15, 40],
            "suggested_rent_million": 22.0,
            "deposit_months": 3,
        }
    if density < 250.0:
        return {
            "rent_tier": "outer",
            "rent_tier_label": "Vùng ven, Biển/Phá & Chân Mây – Lăng Cô",
            "rent_range_million": [5, 12],
            "suggested_rent_million": 8.0,
            "deposit_months": 2,
        }
    return {
        "rent_tier": "outer",
        "rent_tier_label": "Vùng ven, Biển/Phá & Chân Mây – Lăng Cô",
        "rent_range_million": [8, 20],
        "suggested_rent_million": 12.0,
        "deposit_months": 2,
    }


def _round1(val: float) -> float:
    rounded = float(Decimal(f"{val:.12f}").quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))
    return 0.0 if rounded == 0.0 else rounded


def _fit_status_for_ceiling(req_cap: float, comfortable_max: float, tight_max: float) -> str:
    if req_cap <= comfortable_max:
        return "comfortable"
    if req_cap <= tight_max:
        return "tight"
    return "over_budget"


def compute_unit_economics(
    business_type: Optional[str],
    ward_code: str,
    density: float,
    baseline_tourist_share_pct: float,
    distance_to_pho_tay_m: Optional[float] = None,
    monthly_rent_million: Optional[float] = None,
    initial_capex_million: Optional[float] = None,
    avg_ticket_vnd: Optional[float] = None,
    peak_orders_per_day: Optional[float] = None,
    adr_vnd: Optional[float] = None,
    room_count: Optional[int] = None,
    peak_occupancy_pct: Optional[float] = None,
) -> dict[str, Any]:
    rent_info = _get_rent_tier(ward_code, density, distance_to_pho_tay_m=distance_to_pho_tay_m)
    user_override = monthly_rent_million is not None and monthly_rent_million > 0
    rent_val = float(monthly_rent_million) if user_override else float(rent_info["suggested_rent_million"])
    deposit_months = int(rent_info["deposit_months"])

    bt = (business_type or "").strip().lower()
    preset = BUSINESS_TYPE_PRESETS.get(bt)
    fd = preset["finance_defaults"] if preset else {"supported": False}
    if not fd.get("supported", False):
        return {
            "status": "unsupported",
            "mode": None,
            "note": UNSUPPORTED_FINANCE_NOTE,
            "assumptions": {
                "rent_tier": rent_info["rent_tier"],
                "rent_tier_label": rent_info["rent_tier_label"],
                "rent_range_million": rent_info["rent_range_million"],
                "monthly_rent_million": round(rent_val, 1),
                "deposit_months": deposit_months,
                "rent_source": "user_input" if user_override else "tier_assumption",
            },
            "warnings": [],
            "disclaimer": UNIT_ECONOMICS_DISCLAIMER,
        }

    mode = str(fd["mode"])
    D = 30.0
    capex_val = (
        float(initial_capex_million)
        if (initial_capex_million is not None and initial_capex_million > 0)
        else float(fd["initial_capex_million"])
    )
    overhead_val = float(fd["fixed_staff_overhead_million"])
    contribution_margin_pct = float(fd["contribution_margin_pct"])
    M = max(contribution_margin_pct / 100.0, 1e-6)
    F = rent_val + overhead_val

    s = max(0.0, min(1.0, float(baseline_tourist_share_pct) / 100.0))
    s_eff = max(s, 0.70) if bt in {"homestay", "hotel"} else s
    s_eff_pct = round(s_eff * 100.0, 1)
    s_calc = s_eff_pct / 100.0

    used_avg_ticket_vnd: Optional[float] = None
    used_peak_orders_per_day: Optional[float] = None
    used_adr_vnd: Optional[float] = None
    used_room_count: Optional[int] = None
    used_peak_occupancy_pct: Optional[float] = None
    break_even_orders_per_day: Optional[int] = None
    break_even_occupancy_raw: Optional[float] = None

    break_even_revenue_raw = F / M
    if mode == "orders":
        used_avg_ticket_vnd = (
            float(avg_ticket_vnd)
            if (avg_ticket_vnd is not None and avg_ticket_vnd > 0)
            else float(fd["avg_ticket_vnd"])
        )
        used_peak_orders_per_day = (
            float(peak_orders_per_day)
            if (peak_orders_per_day is not None and peak_orders_per_day > 0)
            else float(fd["peak_orders_per_day"])
        )
        P = max(used_avg_ticket_vnd / 1_000_000.0, 1e-9)
        break_even_orders_per_day = int(math.ceil(F / (P * M * D)))
        r_peak = used_peak_orders_per_day * D * P
    else:
        used_adr_vnd = (
            float(adr_vnd)
            if (adr_vnd is not None and adr_vnd > 0)
            else float(fd["adr_vnd"])
        )
        used_room_count = (
            int(room_count)
            if (room_count is not None and room_count >= 1)
            else int(fd["room_count"])
        )
        used_peak_occupancy_pct = (
            float(peak_occupancy_pct)
            if (peak_occupancy_pct is not None and peak_occupancy_pct > 0)
            else float(fd["peak_occupancy_pct"])
        )
        A = max(used_adr_vnd / 1_000_000.0, 1e-9)
        N = max(used_room_count, 1)
        break_even_occupancy_raw = 100.0 * F / (N * D * A * M)
        r_peak = N * D * A * (used_peak_occupancy_pct / 100.0)

    cf_peak_raw = r_peak * M - F
    retention_raw = s_calc * 0.40 + (1.0 - s_calc) * 0.90
    r_rainy = r_peak * retention_raw
    cf_rainy_raw = r_rainy * M - F
    rainy_4m_deficit_raw = 4.0 * max(0.0, -cf_rainy_raw)
    recommended_reserve_raw = max(3.0 * F, rainy_4m_deficit_raw)
    deposit_raw = rent_val * deposit_months
    required_capital_raw = capex_val + deposit_raw + recommended_reserve_raw
    annual_raw = 8.0 * cf_peak_raw + 4.0 * cf_rainy_raw

    payback_months: Optional[int] = None
    if annual_raw > 0:
        balance = -capex_val
        for i in range(120):
            month = (i % 12) + 1
            balance += cf_peak_raw if month <= 8 else cf_rainy_raw
            if balance >= 0:
                payback_months = i + 1
                break

    warnings: list[str] = []
    if mode == "rooms" and break_even_occupancy_raw is not None and break_even_occupancy_raw > 100.0:
        warnings.append("UNREACHABLE_BREAK_EVEN")
    if cf_peak_raw <= 0:
        warnings.append("PEAK_NEGATIVE_CASHFLOW")
    if annual_raw <= 0:
        warnings.append("NEGATIVE_ANNUAL_CASHFLOW")
    if cf_rainy_raw < 0:
        warnings.append("RAINY_SEASON_LOSS")

    return {
        "status": "calculated",
        "mode": mode,
        "assumptions": {
            "rent_tier": rent_info["rent_tier"],
            "rent_tier_label": rent_info["rent_tier_label"],
            "rent_range_million": rent_info["rent_range_million"],
            "monthly_rent_million": _round1(rent_val),
            "initial_capex_million": _round1(capex_val),
            "fixed_staff_overhead_million": _round1(overhead_val),
            "contribution_margin_pct": _round1(contribution_margin_pct),
            "deposit_months": deposit_months,
            "avg_ticket_vnd": used_avg_ticket_vnd,
            "peak_orders_per_day": used_peak_orders_per_day,
            "adr_vnd": used_adr_vnd,
            "room_count": used_room_count,
            "peak_occupancy_pct": used_peak_occupancy_pct,
            "baseline_tourist_share_pct": s_eff_pct,
            "rent_source": "user_input" if user_override else "tier_assumption",
        },
        "break_even": {
            "revenue_million": _round1(break_even_revenue_raw),
            "orders_per_day": break_even_orders_per_day,
            "occupancy_pct": (
                _round1(break_even_occupancy_raw)
                if break_even_occupancy_raw is not None
                else None
            ),
        },
        "peak": {"revenue_million": _round1(r_peak), "cashflow_million": _round1(cf_peak_raw)},
        "rainy": {
            "retention_pct": _round1(retention_raw * 100.0),
            "revenue_million": _round1(r_rainy),
            "cashflow_million": _round1(cf_rainy_raw),
            "four_month_deficit_million": _round1(rainy_4m_deficit_raw),
        },
        "capital": {
            "deposit_million": _round1(deposit_raw),
            "reserve_million": _round1(recommended_reserve_raw),
            "required_million": _round1(required_capital_raw),
        },
        "annual_cashflow_million": _round1(annual_raw),
        "payback_months": payback_months,
        "warnings": warnings,
        "disclaimer": UNIT_ECONOMICS_DISCLAIMER,
    }


def _name_keyword_mask(df: pd.DataFrame, keywords: list[str]) -> pd.Series:
    if not keywords:
        return pd.Series(False, index=df.index, dtype=bool)

    alternatives = "|".join(re.escape(normalize_search(keyword)) for keyword in keywords)
    pattern = re.compile(rf"(?<!\w)(?:{alternatives})(?!\w)")
    names = df["name"].fillna("").map(normalize_search)
    return names.str.contains(pattern, na=False)


def _has_specific_poi_subcategory(pois_df: pd.DataFrame) -> pd.Series:
    subcategories = pois_df["subcategory"].fillna("").astype(str).str.strip().str.lower()
    return ~subcategories.isin({"", "yes", "unknown", "other"})


def _min_max_norm(series: pd.Series) -> pd.Series:
    vmin = float(series.min()) if len(series) else 0.0
    vmax = float(series.max()) if len(series) else 1.0
    if vmax <= vmin:
        return pd.Series([50.0] * len(series), index=series.index)
    return ((series - vmin) / (vmax - vmin) * 100.0).round(2)


def _osm_identity(row: pd.Series) -> tuple[str, str] | None:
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


def _deduplicate_company_entities(
    pois_df: pd.DataFrame,
    companies_df: pd.DataFrame,
) -> tuple[pd.DataFrame, int]:
    if companies_df.empty:
        return companies_df.copy(), 0

    poi_keys = {
        key
        for _, row in pois_df.iterrows()
        if (key := _osm_identity(row)) is not None
    }
    if not {"osm_id", "id"}.intersection(companies_df.columns):
        return companies_df.copy(), 0

    company_keys = companies_df.apply(_osm_identity, axis=1)
    identified = company_keys.notna()
    duplicate_within_layer = company_keys.duplicated(keep="first") & identified
    unique_companies = companies_df.loc[~duplicate_within_layer]
    unique_keys = company_keys.loc[~duplicate_within_layer]
    duplicate_mask = unique_keys.isin(poi_keys) & unique_keys.notna()
    duplicate_count = int(duplicate_mask.sum())
    return unique_companies.loc[~duplicate_mask], duplicate_count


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
) -> tuple[pd.DataFrame, pd.DataFrame, str]:
    bt = business_type.strip().lower()
    has_specific_subcategory = _has_specific_poi_subcategory(pois_df)

    # Resolve overlapping OSM entities that already carry a specific POI subcategory:
    # broad company industry labels (e.g., "Ẩm thực & F&B" or "Thương mại & Bán lẻ")
    # must not override a more specific OSM tag (e.g., fast_food KFC or mobile_phone shop).
    specific_poi_identities = {
        identity
        for _, row in pois_df.loc[has_specific_subcategory].iterrows()
        if (identity := _osm_identity(row)) is not None
    }
    if specific_poi_identities and not comps_df.empty:
        comp_deferred_to_specific_poi = comps_df.apply(
            lambda row: (identity := _osm_identity(row)) is not None and identity in specific_poi_identities,
            axis=1,
        )
    else:
        comp_deferred_to_specific_poi = pd.Series(False, index=comps_df.index, dtype=bool)

    if bt in BUSINESS_TYPE_PRESETS:
        preset = BUSINESS_TYPE_PRESETS[bt]
        label = preset["label"]
        poi_mask = pois_df["subcategory"].isin(preset["poi_subcategories"])
        poi_mask |= pois_df["category"].isin(preset["poi_categories"]) & ~has_specific_subcategory
        if preset["keywords"]:
            # For narrow name-based segments (hue_specialty inside food_beverage, homestay inside accommodation),
            # allow matching explicit names even when OSM uses a broader subcategory like "restaurant" or "hotel".
            if bt == "hue_specialty":
                poi_mask |= _name_keyword_mask(pois_df, preset["keywords"]) & (pois_df["category"] == "food_beverage")
            elif bt == "homestay":
                poi_mask |= _name_keyword_mask(pois_df, preset["keywords"]) & (pois_df["category"] == "accommodation")
            else:
                poi_mask |= _name_keyword_mask(pois_df, preset["keywords"]) & ~has_specific_subcategory

        comp_mask = comps_df["industry"].isin(preset["company_industries"])
        if preset["keywords"]:
            comp_mask |= _name_keyword_mask(comps_df, preset["keywords"])
        comp_mask &= ~comp_deferred_to_specific_poi
        return pois_df[poi_mask], comps_df[comp_mask], label

    poi_mask = pois_df["subcategory"].fillna("").astype(str).str.lower() == bt
    poi_mask |= (pois_df["category"].fillna("").astype(str).str.lower() == bt) & ~has_specific_subcategory
    poi_mask |= _name_keyword_mask(pois_df, [business_type]) & ~has_specific_subcategory
    comp_mask = comps_df["industry"].fillna("").astype(str).str.lower() == bt
    comp_mask |= _name_keyword_mask(comps_df, [business_type])
    comp_mask &= ~comp_deferred_to_specific_poi
    return pois_df[poi_mask], comps_df[comp_mask], business_type


def analyze_competitors(store: SpatialStore, business_type: str, ward_code: Optional[str] = None) -> dict[str, Any]:
    pois_m, comps_m, label = _match_business_type(store.pois_gdf, store.companies_gdf, business_type)

    # Deduplicate overlapping OSM IDs between POIs and Companies so a single bank/hotel/cafe isn't double-counted
    seen_osm_ids: set[tuple[str, str]] = set()
    competitor_features: list[dict[str, Any]] = []
    ward_comp_counts: dict[str, int] = {}

    for _, r in pois_m.iterrows():
        identity = _osm_identity(r)
        if identity is not None:
            seen_osm_ids.add(identity)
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
        identity = _osm_identity(r)
        if identity is not None and identity in seen_osm_ids:
            continue
        if identity is not None:
            seen_osm_ids.add(identity)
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


def _project_geometry(geom, transformer):
    def _transform_coords(coords: np.ndarray) -> np.ndarray:
        x, y = transformer.transform(coords[:, 0], coords[:, 1])
        return np.column_stack((x, y))

    return shapely_transform(geom, _transform_coords)


def analyze_radius(
    store: SpatialStore,
    lon: float,
    lat: float,
    radius_m: float,
    business_type: Optional[str] = None,
    season: str = "all",
    time_of_day: str = "all",
    avg_spend_million: float = 2.1,
    intl_share_pct: float = 30.0,
    monthly_rent_million: Optional[float] = None,
    initial_capex_million: Optional[float] = None,
    avg_ticket_vnd: Optional[float] = None,
    peak_orders_per_day: Optional[float] = None,
    adr_vnd: Optional[float] = None,
    room_count: Optional[int] = None,
    peak_occupancy_pct: Optional[float] = None,
) -> dict[str, Any]:
    # Transform center to UTM 48N (meters) and create accurate circular buffer
    center_wgs = Point(lon, lat)
    center_utm = _project_geometry(center_wgs, TO_UTM48N_TRANSFORMER)
    buffer_utm = center_utm.buffer(radius_m, quad_segs=48)
    buffer_wgs = _project_geometry(buffer_utm, TO_WGS84_TRANSFORMER)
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
        est_w_pop = float(w_row["population"]) * share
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
    buffer_coverage_pct = (
        round(min(100.0, (total_overlap_area_km2 / buffer_area_exact_km2) * 100.0), 1)
        if buffer_area_exact_km2 > 0
        else 0.0
    )
    is_partially_outside_province = buffer_coverage_pct < 98.0
    coverage_note = (
        f"Lưu ý vùng biên: chỉ {buffer_coverage_pct}% diện tích vòng tròn nằm trong địa giới Thành phố Huế; "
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

    # Competitors inside radius if business_type specified
    competitors_list = []
    if business_type:
        pm, cm, _ = _match_business_type(pois_in, comps_in, business_type)
        seen_osm_ids: set[tuple[str, str]] = set()
        for _, r in pm.iterrows():
            identity = _osm_identity(r)
            if identity is not None and identity in seen_osm_ids:
                continue
            if identity is not None:
                seen_osm_ids.add(identity)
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
            identity = _osm_identity(r)
            if identity is not None and identity in seen_osm_ids:
                continue
            if identity is not None:
                seen_osm_ids.add(identity)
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

    tourism_context = compute_radius_tourism_context(
        store=store,
        lon=lon,
        lat=lat,
        pois_in=pois_in,
        intersecting_wards=intersecting_wards,
        estimated_population=int(round(est_pop_total)),
        season=season,
        time_of_day=time_of_day,
        avg_spend_million=avg_spend_million,
        intl_share_pct=intl_share_pct,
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
    center_ward_density = 0.0
    if center_ward_code and "ward_code" in store.wards_gdf.columns and "density" in store.wards_gdf.columns:
        matched_ward = store.wards_gdf[store.wards_gdf["ward_code"] == center_ward_code]
        if not matched_ward.empty:
            center_ward_density = float(matched_ward.iloc[0].get("density", 0.0) or 0.0)
    distance_to_pho_tay_m = float(center_utm.distance(_PHO_TAY_UTM))
    unit_economics = compute_unit_economics(
        business_type=business_type,
        ward_code=center_ward_code,
        density=center_ward_density,
        baseline_tourist_share_pct=float(tourism_context.get("baseline_tourist_share_pct", tourism_context.get("tourist_share_pct", 0.0))),
        distance_to_pho_tay_m=distance_to_pho_tay_m,
        monthly_rent_million=monthly_rent_million,
        initial_capex_million=initial_capex_million,
        avg_ticket_vnd=avg_ticket_vnd,
        peak_orders_per_day=peak_orders_per_day,
        adr_vnd=adr_vnd,
        room_count=room_count,
        peak_occupancy_pct=peak_occupancy_pct,
    )

    return {
        "center": {"lon": round(lon, 6), "lat": round(lat, 6)},
        "center_ward_code": center_ward_code,
        "center_ward_name": center_ward_name,
        "radius_m": radius_m,
        "radius_km": round(radius_m / 1000.0, 2),
        "distance_type": "straight_line_geodesic",
        "distance_note": (
            "Đây là khoảng cách tính theo đường chim bay, có thể ngắn hơn quãng đường di chuyển thực tế trên đường phố."
        ),
        "area_km2": area_km2,
        "buffer_coverage_pct": buffer_coverage_pct,
        "is_partially_outside_province": is_partially_outside_province,
        "coverage_note": coverage_note,
        "intersecting_wards": public_intersecting_wards,
        "estimated_population": int(round(est_pop_total)),
        "population_estimation_method": (
            "Dân số trong vòng tròn được ước tính theo tỷ lệ diện tích giao cắt với các xã/phường (số liệu dân số chính thức 2025)."
        ),
        "poi_count": int(len(pois_in)),
        "company_count": int(len(comps_in)),
        "poi_by_category": poi_by_cat,
        "companies_by_industry": comp_by_ind,
        "competitor_filter": business_type,
        "competitor_count": len(competitors_list),
        "competitors": competitors_list[:80],
        "tourism_context": tourism_context,
        "unit_economics": unit_economics,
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
    unique_companies, cross_layer_duplicate_count = _deduplicate_company_entities(
        store.pois_gdf, store.companies_gdf
    )
    unique_company_counts = unique_companies.groupby("ward_code").size().to_dict()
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

    sensitivity_analysis = _market_potential_sensitivity(df, weights)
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
    baseline_overview = analyze_tourism_overview(store, season="all")
    baseline_share_by_ward = {
        w["ward_code"]: float(w["tourist_spending_share_pct"])
        for w in baseline_overview["wards"]
    }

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
            strength = f"Tập trung {accom_cnt} chỗ ở & lưu lượng du lịch cao"
        elif attr_cnt >= 15:
            strength = f"Gần {attr_cnt} điểm di sản/tham quan và {pop_vi} dân"
        elif float(r["density"]) >= 3000:
            strength = f"Mật độ dân cư cao ({density_vi} ng/km²)"
        else:
            strength = f"Mặt bằng thoáng, {pop_vi} dân tại chỗ"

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
        ue = compute_unit_economics(
            business_type=business_type,
            ward_code=wc,
            density=ward_density,
            baseline_tourist_share_pct=baseline_share_by_ward.get(wc, 0.0),
        )
        ue_assumptions = ue["assumptions"]
        if ue["status"] == "calculated":
            req_cap: Optional[float] = float(ue["capital"]["required_million"])
            rainy_cf: Optional[float] = float(ue["rainy"]["cashflow_million"])
            annual_cf: Optional[float] = float(ue["annual_cashflow_million"])
            fit_by_tier = {
                "under_300": _fit_status_for_ceiling(req_cap, 255.0, 300.0),
                "300_800": _fit_status_for_ceiling(req_cap, 680.0, 800.0),
                "over_800": _fit_status_for_ceiling(req_cap, 1600.0, 2500.0),
            }
        else:
            req_cap = None
            rainy_cf = None
            annual_cf = None
            fit_by_tier = {
                "under_300": "unsupported",
                "300_800": "unsupported",
                "over_800": "unsupported",
            }
        budget_fit = {
            "rent_tier": ue_assumptions["rent_tier"],
            "rent_tier_label": ue_assumptions["rent_tier_label"],
            "rent_range_million": ue_assumptions["rent_range_million"],
            "suggested_rent_million": ue_assumptions["monthly_rent_million"],
            "required_capital_million": req_cap,
            "rainy_cashflow_million": rainy_cf,
            "annual_cashflow_million": annual_cf,
            "fit_by_tier": fit_by_tier,
        }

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
            "budget_fit": budget_fit,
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
            "cross_layer_osm_overlap_count": cross_layer_duplicate_count,
            "business_activity_counting": (
                "Đếm company OSM duy nhất theo (osm_type, osm_id), loại các thực thể đã có "
                "trong lớp POI trước khi tính thành phần hoạt động kinh doanh."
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
