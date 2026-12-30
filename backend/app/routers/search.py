"""Unified Vietnamese diacritic-insensitive search across Wards, POIs, and Companies."""

from fastapi import APIRouter, Query
import pandas as pd

from app.schemas import SearchResponse
from app.services.spatial_store import normalize_search, place_provenance, store

router = APIRouter(prefix="/api", tags=["Search"])

POI_SEARCH_ALIASES = {
    "poi_n_5182931945": ("Đại Nội",),
}


@router.get("/search", response_model=SearchResponse)
def unified_search(
    q: str = Query(..., min_length=1, max_length=120, description="Từ khóa tìm kiếm địa điểm, xã/phường hoặc doanh nghiệp"),
    limit: int = Query(20, ge=1, le=50),
):
    nq = normalize_search(q)
    if not nq:
        return {"query": q, "total": 0, "results": []}

    results_by_type = {"ward": [], "poi": [], "company": []}

    # 1. Search Wards
    w_matches = store.wards_gdf[store.wards_gdf["_search"].str.contains(nq, regex=False)]
    total_matches = len(w_matches)
    w_matches = w_matches.head(min(limit, 8))
    for _, r in w_matches.iterrows():
        results_by_type["ward"].append({
            "type": "ward",
            "id": str(r["ward_code"]),
            "name": str(r["name"]),
            "subtitle": f"{r['unit_type']} • Dân số: {int(r['population']):,} • {float(r['area_km2'])} km²",
            "ward_code": str(r["ward_code"]),
            "ward_name": str(r["name"]),
            "lon": float(r["centroid_lon"]),
            "lat": float(r["centroid_lat"]),
        })

    # 2. Search POIs
    p_matches = store.pois_gdf[store.pois_gdf["_search"].str.contains(nq, regex=False)]
    # Queries such as "Thuy Tien" may match a long chain name as well as the
    # actual place called "Nhà Hàng Thủy Tiên". Bring the most specific name
    # matches into the first page, independent of source ingestion order.
    p_matches = p_matches.assign(
        _query_name_len=p_matches["name"].fillna("").map(lambda name: len(normalize_search(name)))
    ).sort_values("_query_name_len", kind="stable")
    alias_matches = []
    for poi_id, aliases in POI_SEARCH_ALIASES.items():
        if any(nq in normalize_search(alias) for alias in aliases):
            alias_matches.append(poi_id)
    if alias_matches:
        alias_rows = store.pois_gdf[store.pois_gdf["id"].isin(alias_matches)]
        p_matches = pd.concat([alias_rows, p_matches]).drop_duplicates("id")
    total_matches += len(p_matches)
    p_matches = p_matches.head(limit)
    for _, r in p_matches.iterrows():
        alias = next(
            (
                alias
                for alias in POI_SEARCH_ALIASES.get(str(r["id"]), ())
                if nq in normalize_search(alias)
            ),
            None,
        )
        results_by_type["poi"].append({
            "type": "poi",
            "id": str(r["id"]),
            "name": str(r["name"]),
            "subtitle": (
                f"Tên gọi khác: {alias} • {r['category_vi']} • {r['ward_name']}"
                if alias
                else f"{r['category_vi']} • {r['ward_name']}"
            ),
            "category": str(r["category"]),
            "ward_code": str(r["ward_code"]),
            "ward_name": str(r["ward_name"]),
            "address": str(r["address"] or ""),
            **place_provenance(r),
            "lon": float(r["lon"]),
            "lat": float(r["lat"]),
        })

    # 3. Search Companies
    c_matches = store.companies_gdf[store.companies_gdf["_search"].str.contains(nq, regex=False)]
    total_matches += len(c_matches)
    c_matches = c_matches.head(limit)
    for _, r in c_matches.iterrows():
        results_by_type["company"].append({
            "type": "company",
            "id": str(r["id"]),
            "name": str(r["name"]),
            "subtitle": f"{r['industry']} • {r['ward_name']}",
            "industry": str(r["industry"]),
            "ward_code": str(r["ward_code"]),
            "ward_name": str(r["ward_name"]),
            "address": str(r["address"] or ""),
            **place_provenance(r),
            "lon": float(r["lon"]),
            "lat": float(r["lat"]),
        })

    def _sort_tier(item: dict) -> int:
        norm_name = normalize_search(item["name"])
        if norm_name == nq:
            return 0
        if item["type"] == "poi" and any(
            normalize_search(alias) == nq for alias in POI_SEARCH_ALIASES.get(item["id"], ())
        ):
            return 0
        if norm_name.startswith(nq):
            return 1
        return 2

    for items in results_by_type.values():
        items.sort(key=_sort_tier)

    results = []
    type_order = ("ward", "poi", "company")
    while len(results) < limit and any(results_by_type[k] for k in type_order):
        for result_type in type_order:
            if results_by_type[result_type] and len(results) < limit:
                results.append(results_by_type[result_type].pop(0))

    return {
        "query": q,
        "total": total_matches,
        "results": results,
    }
