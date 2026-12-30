"""REST API endpoints for Hue Tourism & F&B Intelligence."""

from fastapi import APIRouter

from app.schemas import TourismOverviewResponse
from app.services.spatial_store import store
from app.services.tourism import analyze_tourism_overview

router = APIRouter(prefix="/api/tourism", tags=["Hue Tourism Intelligence"])


@router.get("/overview", response_model=TourismOverviewResponse)
def tourism_overview():
    return analyze_tourism_overview(store)
