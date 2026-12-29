"""REST API endpoints for Hue Tourism, F&B & Customer Spending Intelligence."""

from fastapi import APIRouter, Query

from app.services.spatial_store import store
from app.services.tourism import analyze_tourism_overview

router = APIRouter(prefix="/api/tourism", tags=["Hue Tourism Intelligence"])


@router.get("/overview")
def tourism_overview(
    season: str = Query("all", pattern="^(all|peak|rainy)$", description="Mùa du lịch: all, peak (T1-T8), rainy (T9-T12)"),
    time_of_day: str = Query("all", pattern="^(all|day|night)$", description="Khung giờ: all, day (ban ngày), night (ban đêm)"),
    avg_spend_million: float = Query(2.1, ge=0.5, le=10.0, description="Chi tiêu trung bình mỗi khách (triệu VNĐ/chuyến)"),
    intl_share_pct: float = Query(30.0, ge=0.0, le=80.0, description="Tỷ lệ khách quốc tế (%)"),
):
    """Return Hue tourism overview, 5 clusters, F&B segments, service gaps, landmarks & estimated spending per ward."""
    return analyze_tourism_overview(
        store,
        season=season,
        time_of_day=time_of_day,
        avg_spend_million=avg_spend_million,
        intl_share_pct=intl_share_pct,
    )
