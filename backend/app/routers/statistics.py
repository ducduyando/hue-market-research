"""REST API endpoints for Market Analytics KPIs, Charts & Data Quality Reports."""

from fastapi import APIRouter, HTTPException

from app.services.analytics import get_province_statistics, get_ward_statistics
from app.services.spatial_store import store

router = APIRouter(prefix="/api", tags=["Statistics & Metadata"])


@router.get("/statistics")
def statistics_overview():
    """Province-wide KPIs and chart datasets for Right Sidebar Analytics."""
    return get_province_statistics(store)


@router.get("/statistics/wards/{ward_code}")
def statistics_by_ward(ward_code: str):
    """Ward-specific KPIs, rankings & chart breakdown when a ward is selected on the map."""
    res = get_ward_statistics(store, ward_code)
    if res is None:
        raise HTTPException(status_code=404, detail=f"Không tìm thấy thống kê cho xã/phường '{ward_code}'")
    return res


@router.get("/metadata/filters")
def get_filter_options():
    """Return available dropdown filter options (wards, POI categories, company industries, road classes)."""
    wards = (
        store.wards_gdf[["ward_code", "name", "unit_type", "population", "density"]]
        .sort_values("name")
        .to_dict(orient="records")
    )
    poi_cats = (
        store.pois_gdf.groupby(["category", "category_vi"]).size().reset_index(name="count")
        .sort_values("count", ascending=False)
        .to_dict(orient="records")
    )
    industries = (
        store.companies_gdf.groupby("industry").size().reset_index(name="count")
        .sort_values("count", ascending=False)
        .to_dict(orient="records")
    )
    road_classes = (
        store.roads_gdf.groupby(["road_class", "road_class_vi"])
        .agg(count=("road_id", "count"), length_km=("length_km", "sum"))
        .reset_index()
    )
    road_classes["length_km"] = road_classes["length_km"].round(2)

    return {
        "wards": wards,
        "poi_categories": poi_cats,
        "company_industries": industries,
        "road_classes": road_classes.to_dict(orient="records"),
    }


@router.get("/data-quality")
def data_quality():
    """Return the ETL Data Sources & Quality Audit Report."""
    return store.quality_report
