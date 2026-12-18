"""Pydantic response & query schemas for Hue City Market Research GIS API."""

from typing import Any, Optional
from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: str
    storage_engine: str
    province: str
    ward_count: int
    poi_count: int
    company_count: int
    road_count: int


class PaginationMeta(BaseModel):
    total: int
    page: int
    page_size: int
    total_pages: int
    returned: int


class GeoJSONResponse(BaseModel):
    type: str = "FeatureCollection"
    features: list[dict[str, Any]]
    meta: Optional[dict[str, Any]] = None


class RadiusAnalysisResponse(BaseModel):
    center: dict[str, float]
    radius_m: float
    radius_km: float
    distance_type: str = Field(
        default="straight_line_geodesic",
        description="Bán kính địa lý đường chim bay (EPSG:32648), KHÔNG phải khoảng cách di chuyển theo mạng lưới đường.",
    )
    distance_note: str
    area_km2: float
    intersecting_wards: list[dict[str, Any]]
    estimated_population: int
    population_estimation_method: str
    poi_count: int
    company_count: int
    poi_by_category: list[dict[str, Any]]
    companies_by_industry: list[dict[str, Any]]
    competitor_filter: Optional[str] = None
    competitor_count: int
    competitors: list[dict[str, Any]]
    buffer_geojson: dict[str, Any]
    pois_in_radius: list[dict[str, Any]]
    companies_in_radius: list[dict[str, Any]]
