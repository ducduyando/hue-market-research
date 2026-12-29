"""REST API endpoints for Market Research Analysis (Business Concentration, Competitors, Radius, Market Potential)."""

from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from shapely.geometry import Point

from app.services.analytics import (
    analyze_business_concentration,
    analyze_competitors,
    analyze_market_potential,
    analyze_radius,
    get_business_presets,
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
    season: str = Query("all", pattern="^(all|peak|rainy)$", description="Mùa du lịch áp dụng cho ước tính"),
    time_of_day: str = Query("all", pattern="^(all|day|night)$", description="Khung giờ áp dụng cho ước tính"),
    avg_spend_million: float = Query(2.1, ge=0.5, le=10.0, description="Chi tiêu TB/khách (triệu VNĐ)"),
    intl_share_pct: float = Query(30.0, ge=0.0, le=80.0, description="Tỷ lệ khách quốc tế (%)"),
    monthly_rent_million: Optional[float] = Query(None, gt=0, le=500, description="Tiền thuê mặt bằng dự kiến (triệu VNĐ/tháng)"),
    initial_capex_million: Optional[float] = Query(None, gt=0, le=50000, description="Chi phí đầu tư ban đầu (triệu VNĐ)"),
    avg_ticket_vnd: Optional[float] = Query(None, gt=0, le=50000000, description="Giá trị hóa đơn trung bình (VNĐ)"),
    peak_orders_per_day: Optional[float] = Query(None, gt=0, le=10000, description="Số đơn/ngày mùa cao điểm"),
    adr_vnd: Optional[float] = Query(None, gt=0, le=50000000, description="Giá phòng trung bình/đêm (VNĐ)"),
    room_count: Optional[int] = Query(None, ge=1, le=500, description="Số phòng khai thác"),
    peak_occupancy_pct: Optional[float] = Query(None, gt=0, le=100, description="Công suất phòng mùa cao điểm (%)"),
):
    """Section 6.4: Straight-line geographic radius site analysis (UTM 48N buffer + STRtree index)."""
    if not store.province_gdf.empty:
        province_geom = store.province_gdf.geometry.iloc[0]
        if not province_geom.covers(Point(lon, lat)):
            raise HTTPException(status_code=400, detail="Tọa độ nằm ngoài địa giới Thành phố Huế.")
    return analyze_radius(
        store,
        lon=lon,
        lat=lat,
        radius_m=radius_m,
        business_type=business_type,
        season=season,
        time_of_day=time_of_day,
        avg_spend_million=avg_spend_million,
        intl_share_pct=intl_share_pct,
        monthly_rent_million=monthly_rent_million,
        initial_capex_million=initial_capex_million,
        avg_ticket_vnd=avg_ticket_vnd,
        peak_orders_per_day=peak_orders_per_day,
        adr_vnd=adr_vnd,
        room_count=room_count,
        peak_occupancy_pct=peak_occupancy_pct,
    )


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
    return {"presets": get_business_presets()}
