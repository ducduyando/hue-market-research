"""REST API endpoints for the 6 core GIS layers (Province, Wards, Roads, POIs, Population, Companies)."""

from __future__ import annotations

import math
from typing import Optional

from fastapi import APIRouter, HTTPException, Query

from app.schemas import GeoJSONFeatureModel, GeoJSONResponse, PlacePhotosResponse, PopulationResponse
from app.services.place_photos import get_place_photos
from app.services.spatial_store import normalize_search, store

router = APIRouter(prefix="/api", tags=["GIS Layers"])


def _paginate(items: list, page: int, page_size: int) -> tuple[list, dict]:
    total = len(items)
    total_pages = max(1, math.ceil(total / page_size))
    start = (page - 1) * page_size
    end = start + page_size
    sliced = items[start:end]
    return sliced, {
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
        "returned": len(sliced),
    }


@router.get("/province", response_model=GeoJSONResponse)
def get_province():
    """Layer 1: Official 2025 Hue City province boundary (EPSG:4326 GeoJSON)."""
    return store.province_geojson


@router.get("/wards", response_model=GeoJSONResponse)
def get_wards(
    unit_type: Optional[str] = Query(None, description="Lọc theo loại đơn vị: Phường hoặc Xã"),
    search: Optional[str] = Query(None, description="Tìm kiếm theo tên xã/phường"),
    bbox: Optional[str] = Query(None, description="minLon,minLat,maxLon,maxLat"),
    include_geometry: bool = Query(True, description="Có trả về geometry GeoJSON hay không"),
):
    """Layer 2: All 40 post-2025 wards/communes of Hue City (Nghị quyết 1675/NQ-UBTVQH15)."""
    try:
        bbox_geom = store.parse_bbox(bbox)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    q = normalize_search(search) if search else None
    results = []
    for idx, feat in enumerate(store.wards_features):
        props = feat["properties"]
        if unit_type and props.get("unit_type", "").lower() != unit_type.lower():
            continue
        if q and q not in store.wards_gdf["_search"].iloc[idx]:
            continue
        if bbox_geom is not None and not store.wards_gdf.geometry.iloc[idx].intersects(bbox_geom):
            continue
        if include_geometry:
            results.append(feat)
        else:
            results.append({"type": "Feature", "id": feat["id"], "properties": props, "geometry": None})

    return {
        "type": "FeatureCollection",
        "features": results,
        "meta": {"total": len(results)},
    }


@router.get("/wards/{ward_code}", response_model=GeoJSONFeatureModel)
def get_ward_detail(ward_code: str):
    """Retrieve a single 2025 ward/commune feature with full metadata and geometry."""
    feat = store.wards_by_code.get(ward_code)
    if not feat:
        raise HTTPException(status_code=404, detail=f"Không tìm thấy xã/phường với mã '{ward_code}'")
    return feat


@router.get("/roads", response_model=GeoJSONResponse)
def get_roads(
    road_class: Optional[str] = Query(
        None,
        description="Danh sách cấp đường phân tách bằng dấu phẩy: expressway,national,provincial,main,residential,internal,alley",
    ),
    bbox: Optional[str] = Query(None, description="minLon,minLat,maxLon,maxLat"),
    zoom: Optional[float] = Query(None, ge=0, le=22, description="Mức zoom hiện tại để tối ưu lọc đường"),
    page: int = Query(1, ge=1),
    page_size: int = Query(5000, ge=1, le=20000),
):
    """Layer 3: Hue City road network with bbox spatial index & zoom-aware class filtering."""
    try:
        bbox_geom = store.parse_bbox(bbox)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    allowed_classes = (
        {c.strip().lower() for c in road_class.split(",") if c.strip()}
        if road_class
        else None
    )

    # Performance safeguard: when zoomed far out without explicit class filter, show major roads first
    if allowed_classes is None and zoom is not None:
        if zoom < 11:
            allowed_classes = {"expressway", "national", "provincial", "main"}
        elif zoom < 13:
            allowed_classes = {"expressway", "national", "provincial", "main", "residential"}

    if bbox_geom is not None:
        candidate_idxs = sorted(store.query_indices_by_bbox(store.roads_tree, bbox_geom))
    else:
        candidate_idxs = range(len(store.road_features))

    filtered = []
    for idx in candidate_idxs:
        feat = store.road_features[idx]
        if allowed_classes and feat["properties"]["road_class"] not in allowed_classes:
            continue
        filtered.append(feat)

    paged, meta = _paginate(filtered, page, page_size)
    return {
        "type": "FeatureCollection",
        "features": paged,
        "meta": meta,
    }


@router.get("/pois", response_model=GeoJSONResponse)
def get_pois(
    ward_code: Optional[str] = Query(None, description="Lọc theo mã xã/phường"),
    category: Optional[str] = Query(None, description="Danh sách mã danh mục POI, cách nhau bằng dấu phẩy"),
    search: Optional[str] = Query(None, description="Tìm theo tên/địa chỉ POI"),
    bbox: Optional[str] = Query(None, description="minLon,minLat,maxLon,maxLat"),
    page: int = Query(1, ge=1),
    page_size: int = Query(5000, ge=1, le=25000),
):
    """Layer 4: Points of Interest (POIs) in Hue City with spatial index, filters & pagination."""
    try:
        bbox_geom = store.parse_bbox(bbox)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    allowed_cats = {c.strip().lower() for c in category.split(",") if c.strip()} if category else None
    q = normalize_search(search) if search else None

    candidate_idxs = (
        sorted(store.query_indices_by_bbox(store.pois_tree, bbox_geom))
        if bbox_geom is not None
        else range(len(store.poi_features))
    )

    filtered = []
    for idx in candidate_idxs:
        feat = store.poi_features[idx]
        props = feat["properties"]
        if ward_code and props["ward_code"] != ward_code:
            continue
        if allowed_cats and props["category"] not in allowed_cats:
            continue
        if q and q not in store.pois_gdf["_search"].iloc[idx]:
            continue
        filtered.append(feat)

    paged, meta = _paginate(filtered, page, page_size)
    return {
        "type": "FeatureCollection",
        "features": paged,
        "meta": meta,
    }


@router.get("/companies", response_model=GeoJSONResponse)
def get_companies(
    ward_code: Optional[str] = Query(None, description="Lọc theo mã xã/phường"),
    industry: Optional[str] = Query(None, description="Danh sách ngành nghề, cách nhau bằng dấu phẩy"),
    search: Optional[str] = Query(None, description="Tìm theo tên/địa chỉ/ngành nghề doanh nghiệp"),
    bbox: Optional[str] = Query(None, description="minLon,minLat,maxLon,maxLat"),
    page: int = Query(1, ge=1),
    page_size: int = Query(5000, ge=1, le=15000),
):
    """Layer 6: Commercial enterprises & companies in Hue City with filters, bbox & pagination."""
    try:
        bbox_geom = store.parse_bbox(bbox)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    allowed_inds = {i.strip().lower() for i in industry.split(",") if i.strip()} if industry else None
    q = normalize_search(search) if search else None

    candidate_idxs = (
        sorted(store.query_indices_by_bbox(store.companies_tree, bbox_geom))
        if bbox_geom is not None
        else range(len(store.company_features))
    )

    filtered = []
    for idx in candidate_idxs:
        feat = store.company_features[idx]
        props = feat["properties"]
        if ward_code and props["ward_code"] != ward_code:
            continue
        if allowed_inds and props["industry"].lower() not in allowed_inds:
            continue
        if q and q not in store.companies_gdf["_search"].iloc[idx]:
            continue
        filtered.append(feat)

    paged, meta = _paginate(filtered, page, page_size)
    return {
        "type": "FeatureCollection",
        "features": paged,
        "meta": meta,
    }


@router.get("/population", response_model=PopulationResponse)
def get_population(
    sort_by: str = Query("population", pattern="^(population|density|area_km2|name)$"),
    order: str = Query("desc", pattern="^(asc|desc)$"),
    unit_type: Optional[str] = Query(None, description="Phường hoặc Xã"),
    ward_code: Optional[str] = Query(None),
):
    """Layer 5: Official 2025 population distribution & density rankings across all 40 wards/communes."""
    df = store.wards_gdf[[
        "ward_code", "name", "unit_type", "population", "area_km2", "density",
        "stat_year", "data_type", "source", "poi_count", "company_count",
        "centroid_lon", "centroid_lat",
    ]].copy()

    if unit_type:
        df = df[df["unit_type"].str.lower() == unit_type.lower()]
    if ward_code:
        df = df[df["ward_code"] == ward_code]

    df = df.sort_values(sort_by, ascending=(order == "asc")).reset_index(drop=True)
    df["rank"] = df.index + 1

    # Compute choropleth breaks for population and density
    all_pop = store.wards_gdf["population"]
    all_den = store.wards_gdf["density"]

    return {
        "summary": {
            "total_population": int(df["population"].sum()),
            "total_area_km2": round(float(df["area_km2"].sum()), 2),
            "avg_density": round(float(df["population"].sum() / max(df["area_km2"].sum(), 1)), 2),
            "ward_count": int(len(df)),
            "data_type_note": "100% số liệu chính thức theo Nghị quyết 1675/NQ-UBTVQH15 (nguồn sapnhap.bando.com.vn).",
            "choropleth_breaks": {
                "population": [
                    int(all_pop.quantile(0.2)),
                    int(all_pop.quantile(0.4)),
                    int(all_pop.quantile(0.6)),
                    int(all_pop.quantile(0.8)),
                    int(all_pop.max()),
                ],
                "density": [
                    round(float(all_den.quantile(0.2)), 1),
                    round(float(all_den.quantile(0.4)), 1),
                    round(float(all_den.quantile(0.6)), 1),
                    round(float(all_den.quantile(0.8)), 1),
                    round(float(all_den.max()), 1),
                ],
            },
        },
        "items": df.to_dict(orient="records"),
    }


@router.get("/places/{place_id}/photos", response_model=PlacePhotosResponse)
def get_verified_place_photos(place_id: str):
    """Return pre-verified $0-cost real photos (Wikimedia Commons, Hue tourism portals, official websites)."""
    return get_place_photos(place_id)
