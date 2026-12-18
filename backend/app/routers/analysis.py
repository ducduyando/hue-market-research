"""REST API endpoints for Market Research Analysis (Business Concentration, Competitors, Radius, Market Potential)."""

from typing import Optional

from fastapi import APIRouter, HTTPException, Query

from app.services.analytics import (
    BUSINESS_TYPE_PRESETS,
    analyze_business_concentration,
    analyze_competitors,
    analyze_market_potential,
    analyze_radius,
)
from app.services.spatial_store import store

router = APIRouter(prefix="/api/analysis", tags=["Market Analysis"])


@router.get("/business-concentration")
def business_concentration():
    """Section 6.2: Business density per km², companies per 1,000 residents, POIs per 1,000 residents."""
    return analyze_business_concentration(store)


@router.get("/competitors")
def competitors(
    business_type: str = Query(
        "cafe",
        description="Loại hình kinh doanh: cafe, restaurant, convenience, pharmacy, hotel, bank, education hoặc từ khóa",
    ),
    ward_code: Optional[str] = Query(None, description="Lọc theo mã xã/phường"),
):
    """Section 6.3: Competitor mapping, density and ward-level comparison by business type."""
    return analyze_competitors(store, business_type=business_type, ward_code=ward_code)


@router.get("/radius")
def radius_analysis(
    lat: float = Query(..., ge=15.5, le=17.2, description="Vĩ độ tâm khảo sát (WGS84)"),
    lon: float = Query(..., ge=106.5, le=108.6, description="Kinh độ tâm khảo sát (WGS84)"),
    radius_m: float = Query(1000, ge=100, le=15000, description="Bán kính khảo sát (mét), VD: 500, 1000, 2000, 5000"),
    business_type: Optional[str] = Query(None, description="Tùy chọn lọc đối thủ trong bán kính"),
):
    """Section 6.4: Straight-line geographic radius site analysis (UTM 48N buffer + STRtree index)."""
    if not (106.5 <= lon <= 108.6 and 15.5 <= lat <= 17.2):
        raise HTTPException(status_code=400, detail="Tọa độ nằm ngoài phạm vi địa lý Thành phố Huế.")
    return analyze_radius(store, lon=lon, lat=lat, radius_m=radius_m, business_type=business_type)


@router.get("/market-potential")
def market_potential(
    business_type: str = Query("cafe", description="Loại hình kinh doanh mục tiêu"),
    w_pop_density: Optional[float] = Query(None, ge=0, le=100),
    w_poi_density: Optional[float] = Query(None, ge=0, le=100),
    w_low_competition: Optional[float] = Query(None, ge=0, le=100),
    w_road_access: Optional[float] = Query(None, ge=0, le=100),
    w_business_activity: Optional[float] = Query(None, ge=0, le=100),
):
    """Section 6.5: Multi-criteria heuristic Market Potential Score with customizable weights."""
    return analyze_market_potential(
        store,
        business_type=business_type,
        w_pop_density=w_pop_density,
        w_poi_density=w_poi_density,
        w_low_competition=w_low_competition,
        w_road_access=w_road_access,
        w_business_activity=w_business_activity,
    )


@router.get("/presets")
def business_presets():
    """Return available business-type presets and their default Market Potential weights."""
    return {
        "presets": [
            {"key": k, "label": v["label"], "default_weights": v["default_weights"]}
            for k, v in BUSINESS_TYPE_PRESETS.items()
        ]
    }
