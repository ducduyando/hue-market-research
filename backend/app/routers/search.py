"""Unified Vietnamese diacritic-insensitive search across Wards, POIs, and Companies."""

from fastapi import APIRouter, Query

from app.services.spatial_store import normalize_search, store

router = APIRouter(prefix="/api", tags=["Search"])


@router.get("/search")
def unified_search(
    q: str = Query(..., min_length=1, max_length=120, description="Từ khóa tìm kiếm địa điểm, xã/phường hoặc doanh nghiệp"),
    limit: int = Query(20, ge=1, le=50),
):
    nq = normalize_search(q)
    if not nq:
        return {"query": q, "total": 0, "results": []}

    results = []

    # 1. Search Wards
    w_matches = store.wards_gdf[store.wards_gdf["_search"].str.contains(nq, regex=False)].head(8)
    for _, r in w_matches.iterrows():
        results.append({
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
    p_matches = store.pois_gdf[store.pois_gdf["_search"].str.contains(nq, regex=False)].head(limit)
    for _, r in p_matches.iterrows():
        results.append({
            "type": "poi",
            "id": str(r["id"]),
            "name": str(r["name"]),
            "subtitle": f"{r['category_vi']} • {r['ward_name']}",
            "category": str(r["category"]),
            "ward_code": str(r["ward_code"]),
            "ward_name": str(r["ward_name"]),
            "address": str(r["address"] or ""),
            "lon": float(r["lon"]),
            "lat": float(r["lat"]),
        })

    # 3. Search Companies
    c_matches = store.companies_gdf[store.companies_gdf["_search"].str.contains(nq, regex=False)].head(limit)
    for _, r in c_matches.iterrows():
        results.append({
            "type": "company",
            "id": str(r["id"]),
            "name": str(r["name"]),
            "subtitle": f"{r['industry']} • {r['ward_name']}",
            "industry": str(r["industry"]),
            "ward_code": str(r["ward_code"]),
            "ward_name": str(r["ward_name"]),
            "address": str(r["address"] or ""),
            "lon": float(r["lon"]),
            "lat": float(r["lat"]),
        })

    # Rank exact prefix matches higher
    results.sort(key=lambda item: (0 if normalize_search(item["name"]).startswith(nq) else 1, item["type"] != "ward"))
    return {
        "query": q,
        "total": len(results),
        "results": results[:limit],
    }
