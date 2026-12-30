"""Pydantic response & query schemas for Hue City Market Research GIS API."""

from typing import Annotated, Any, Literal, Optional, Union
from pydantic import BaseModel, ConfigDict, Field, StrictFloat, StrictInt, field_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class HealthResponse(StrictModel):
    status: str
    storage_engine: str
    province: str
    ward_count: int
    poi_count: int
    company_count: int
    road_count: int


CoordNumber = Union[Annotated[StrictFloat, Field(allow_inf_nan=False)], StrictInt]
Position = Annotated[list[CoordNumber], Field(min_length=2, max_length=3)]


def _validate_linear_ring(ring: list[Position]) -> list[Position]:
    if ring[0] != ring[-1]:
        raise ValueError(
            "Linear ring must be closed (first and last positions must match)"
        )
    return ring


class GeoJSONPoint(StrictModel):
    type: Literal["Point"]
    coordinates: Position


class GeoJSONMultiPoint(StrictModel):
    type: Literal["MultiPoint"]
    coordinates: list[Position]


class GeoJSONLineString(StrictModel):
    type: Literal["LineString"]
    coordinates: Annotated[list[Position], Field(min_length=2)]


class GeoJSONMultiLineString(StrictModel):
    type: Literal["MultiLineString"]
    coordinates: list[Annotated[list[Position], Field(min_length=2)]]


class GeoJSONPolygon(StrictModel):
    type: Literal["Polygon"]
    coordinates: list[Annotated[list[Position], Field(min_length=4)]]

    @field_validator("coordinates")
    @classmethod
    def validate_rings_closed(
        cls, rings: list[list[Position]]
    ) -> list[list[Position]]:
        for ring in rings:
            _validate_linear_ring(ring)
        return rings


class GeoJSONMultiPolygon(StrictModel):
    type: Literal["MultiPolygon"]
    coordinates: list[list[Annotated[list[Position], Field(min_length=4)]]]

    @field_validator("coordinates")
    @classmethod
    def validate_rings_closed(
        cls, polygons: list[list[list[Position]]]
    ) -> list[list[list[Position]]]:
        for polygon in polygons:
            for ring in polygon:
                _validate_linear_ring(ring)
        return polygons


class GeoJSONGeometryCollection(StrictModel):
    type: Literal["GeometryCollection"]
    geometries: list["GeoJSONGeometry"]


GeoJSONGeometry = Annotated[
    Union[
        GeoJSONPoint,
        GeoJSONMultiPoint,
        GeoJSONLineString,
        GeoJSONMultiLineString,
        GeoJSONPolygon,
        GeoJSONMultiPolygon,
        GeoJSONGeometryCollection,
    ],
    Field(discriminator="type"),
]


class GeoJSONMeta(StrictModel):
    total: int
    page: Optional[int] = None
    page_size: Optional[int] = None
    total_pages: Optional[int] = None
    returned: Optional[int] = None


class GeoJSONFeatureModel(StrictModel):
    type: Literal["Feature"] = "Feature"
    id: Optional[str | int] = None
    properties: dict[str, Any]
    geometry: Optional[GeoJSONGeometry] = None


class GeoJSONResponse(StrictModel):
    type: Literal["FeatureCollection"] = "FeatureCollection"
    features: list[GeoJSONFeatureModel]
    meta: Optional[GeoJSONMeta] = None


GeoJSONGeometryCollection.model_rebuild()
GeoJSONFeatureModel.model_rebuild()
GeoJSONResponse.model_rebuild()


class PointCoord(StrictModel):
    lon: float
    lat: float


class CategoryCount(StrictModel):
    category: str
    category_vi: str
    count: int


class IndustryCount(StrictModel):
    industry: str
    count: int


class RoadClassSummary(StrictModel):
    road_class: str
    road_class_vi: str
    count: int
    length_km: float


class WardFilterOption(StrictModel):
    ward_code: str
    name: str
    unit_type: str
    population: int
    density: float


class FilterOptionsResponse(StrictModel):
    wards: list[WardFilterOption]
    poi_categories: list[CategoryCount]
    company_industries: list[IndustryCount]
    road_classes: list[RoadClassSummary]


class ChoroplethBreaks(StrictModel):
    population: list[int]
    density: list[float]


class PopulationSummary(StrictModel):
    total_population: int
    total_area_km2: float
    avg_density: float
    ward_count: int
    data_type_note: str
    choropleth_breaks: ChoroplethBreaks


class PopulationWardItem(StrictModel):
    ward_code: str
    name: str
    unit_type: str
    population: int
    area_km2: float
    density: float
    stat_year: int
    data_type: str
    source: str
    poi_count: int
    company_count: int
    centroid_lon: float
    centroid_lat: float
    rank: int


class PopulationResponse(StrictModel):
    summary: PopulationSummary
    items: list[PopulationWardItem]


class ProvinceKPIs(StrictModel):
    total_population: int
    total_area_km2: float
    population_density: float
    ward_count: int
    phuong_count: int
    xa_count: int
    total_pois: int
    total_companies: int
    total_roads: int
    total_road_length_km: float
    companies_per_km2: float
    companies_per_1k_pop: float
    pois_per_1k_pop: float


class TopPopulationWard(StrictModel):
    ward_code: str
    name: str
    unit_type: str
    population: int
    area_km2: float
    density: float
    poi_count: int
    company_count: int


class TopDensityWard(StrictModel):
    ward_code: str
    name: str
    unit_type: str
    population: int
    area_km2: float
    density: float


class PopulationDistWard(StrictModel):
    ward_code: str
    name: str
    short_name: str
    unit_type: str
    population: int
    area_km2: float
    density: float


class CompanyWardSummary(StrictModel):
    ward_code: str
    name: str
    company_count: int
    companies_per_km2: float
    companies_per_1k_pop: float


class ProvinceStatisticsResponse(StrictModel):
    scope: str
    province_code: str
    province_name: str
    decree: str
    kpis: ProvinceKPIs
    top_10_population_wards: list[TopPopulationWard]
    top_10_density_wards: list[TopDensityWard]
    population_by_ward: list[PopulationDistWard]
    poi_by_category: list[CategoryCount]
    companies_by_industry: list[IndustryCount]
    companies_by_ward: list[CompanyWardSummary]
    roads_by_class: list[RoadClassSummary]


class WardKPIs(StrictModel):
    total_population: int
    total_area_km2: float
    population_density: float
    total_pois: int
    total_companies: int
    road_length_km: float
    road_density_km_per_km2: float
    companies_per_km2: float
    companies_per_1k_pop: float
    pois_per_1k_pop: float


class WardRankings(StrictModel):
    population_rank: int
    density_rank: int
    company_rank: int
    poi_rank: int
    out_of: int


class WardStatisticsResponse(StrictModel):
    scope: str
    ward_code: str
    ward_name: str
    unit_type: str
    merged_from: str
    admin_center: str
    data_type: str
    source: str
    kpis: WardKPIs
    rankings: WardRankings
    poi_by_category: list[CategoryCount]
    companies_by_industry: list[IndustryCount]


class SearchResultItemModel(StrictModel):
    source: Optional[str] = None
    source_ref: Optional[str] = None
    type: str
    id: str
    name: str
    subtitle: str
    ward_code: str
    ward_name: str
    lon: float
    lat: float
    category: Optional[str] = None
    industry: Optional[str] = None
    address: Optional[str] = None


class SearchResponse(StrictModel):
    query: str
    total: int
    results: list[SearchResultItemModel]


class BusinessConcentrationSummary(StrictModel):
    top_commercial_hub: Optional[str] = None
    avg_companies_per_km2: float
    avg_companies_per_1k_pop: float
    avg_pois_per_1k_pop: float


class BusinessConcentrationWard(StrictModel):
    ward_code: str
    name: str
    unit_type: str
    population: int
    area_km2: float
    density: float
    poi_count: int
    company_count: int
    road_length_km: float
    companies_per_km2: float
    companies_per_1k_pop: float
    pois_per_1k_pop: float


class BusinessConcentrationResponse(StrictModel):
    summary: BusinessConcentrationSummary
    wards: list[BusinessConcentrationWard]


class PresetWeights(StrictModel):
    pop_density: float
    poi_density: float
    low_competition: float
    road_access: float
    business_activity: float


class BusinessPresetItem(StrictModel):
    key: str
    label: str
    default_weights: PresetWeights


class BusinessPresetsResponse(StrictModel):
    presets: list[BusinessPresetItem]


class CompetitorPresetOption(StrictModel):
    key: str
    label: str


class CompetitorWardItem(StrictModel):
    ward_code: str
    ward_name: str
    unit_type: str
    competitor_count: int
    area_km2: float
    population: int
    competitors_per_km2: float
    competitors_per_1k_pop: float
    competition_level: str
    residents_per_competitor: Optional[int] = None
    poi_count: int = 0
    poi_data_sufficient: bool = False


class CompetitionCounts(StrictModel):
    direct: int
    indirect: int
    unknown: int


class CompetitorsResponse(StrictModel):
    business_type: str
    business_label: str
    available_presets: list[CompetitorPresetOption]
    total_competitors: int
    filtered_competitors: int
    competition_counts: CompetitionCounts
    wards_with_competitors: int
    by_ward: list[CompetitorWardItem]
    geojson: GeoJSONResponse


class NearestLandmark(StrictModel):
    id: str
    name: str
    type: str
    active_time: str
    distance_m: int
    distance_km: float


class FbSegmentCount(StrictModel):
    key: str
    label: str
    count: int


class RadiusTourismContext(StrictModel):
    nearby_accommodations: int
    nearby_attractions: int
    nearby_fb_count: int
    fb_segments: list[FbSegmentCount]
    nearest_landmarks: list[NearestLandmark]


class IntersectingWard(StrictModel):
    ward_code: str
    ward_name: str
    overlap_area_km2: float
    overlap_pct: float
    ward_official_population: int
    estimated_population_in_radius: int


class RadiusCompetitorItem(StrictModel):
    source: Optional[str] = None
    source_ref: Optional[str] = None
    id: str
    name: str
    type: str
    address: str
    ward_name: str
    distance_m: float
    lon: float
    lat: float


class RadiusPoiPreview(StrictModel):
    source: Optional[str] = None
    source_ref: Optional[str] = None
    id: str
    name: str
    category: str
    category_vi: str
    address: str
    ward_name: str
    distance_m: float
    lon: float
    lat: float


class RadiusCompanyPreview(StrictModel):
    source: Optional[str] = None
    source_ref: Optional[str] = None
    id: str
    name: str
    industry: str
    address: str
    ward_name: str
    distance_m: float
    lon: float
    lat: float


class RoadContext(StrictModel):
    nearest_road_name: str
    road_class: str
    road_class_vi: str
    oneway: bool
    distance_m: float


class SynergyAnchor(StrictModel):
    key: str
    label: str
    count: int


class RadiusAnalysisResponse(StrictModel):
    center: PointCoord
    center_ward_code: str
    center_ward_name: str
    radius_m: float
    radius_km: float
    travel_mode: Literal["radius", "walk", "motorbike"] = "radius"
    travel_minutes: Optional[int] = None
    distance_type: str = Field(
        default="straight_line_geodesic",
        description="Bán kính địa lý đường chim bay (EPSG:32648), hoặc vùng tiếp cận đẳng thời trên mạng lưới đường OSM.",
    )
    distance_note: str
    isochrone_fallback: bool = False
    area_km2: float
    buffer_coverage_pct: float
    is_partially_outside_province: bool
    coverage_note: Optional[str] = None
    intersecting_wards: list[IntersectingWard]
    estimated_population: int
    population_estimation_method: str
    poi_count: int
    company_count: int
    poi_by_category: list[CategoryCount]
    companies_by_industry: list[IndustryCount]
    competitor_filter: Optional[str] = None
    competitor_count: int
    competition_counts: CompetitionCounts
    residents_per_competitor: Optional[int] = None
    competitors: list[RadiusCompetitorItem]
    road_context: Optional[RoadContext] = None
    synergy_anchors: list[SynergyAnchor] = []
    location_dna: list[str] = []
    tourism_context: RadiusTourismContext
    buffer_geojson: GeoJSONResponse
    pois_in_radius: list[RadiusPoiPreview]
    companies_in_radius: list[RadiusCompanyPreview]


class CompareOverlapSiteInput(StrictModel):
    label: str = Field(..., min_length=1, max_length=120)
    lat: float = Field(..., ge=15.5, le=17.2)
    lon: float = Field(..., ge=106.5, le=108.6)

    @field_validator("label")
    @classmethod
    def validate_label_not_blank(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Site label must not be blank")
        return stripped


class CompareOverlapRequest(StrictModel):
    sites: list[CompareOverlapSiteInput] = Field(..., min_length=2, max_length=3)
    radius_m: float = Field(1000, ge=100, le=15000)
    travel_mode: Literal["radius", "walk", "motorbike"] = "radius"
    travel_minutes: Optional[int] = Field(None, ge=3, le=30)

    @field_validator("sites")
    @classmethod
    def validate_unique_site_labels(
        cls, sites: list[CompareOverlapSiteInput]
    ) -> list[CompareOverlapSiteInput]:
        labels = [site.label for site in sites]
        if len(labels) != len(set(labels)):
            raise ValueError("Site labels must be unique")
        return sites


class OverlapPair(StrictModel):
    from_label: str
    to_label: str
    overlap_area_km2: float
    overlap_pct: float


class CompareOverlapResponse(StrictModel):
    site_count: int
    travel_mode: Literal["radius", "walk", "motorbike"]
    travel_minutes: Optional[int] = None
    net_area_km2: float
    sum_area_km2: float
    overlap_area_km2: float
    overlap_pct: float
    net_estimated_population: int
    sum_estimated_population: int
    overlap_estimated_population: int
    pairs: list[OverlapPair]
    assessment: str
    has_fallback: bool = False
    overlap_method_note: str = (
        "Tỷ lệ trùng chung tính bằng diện tích phủ bởi từ 2 điểm trở lên chia tổng diện tích phủ ròng (dân số trùng tính trên cùng vùng phủ ≥2 điểm); từng cặp tính trên diện tích vùng nhỏ hơn."
    )


class PotentialComponents(StrictModel):
    pop_density: float
    poi_density: float
    low_competition: float
    road_access: float
    business_activity: float


class MarketPotentialRankingItem(StrictModel):
    rank: int
    ward_code: str
    ward_name: str
    unit_type: str
    market_potential_score: float
    potential_tier: str
    population: int
    area_km2: float
    density: float
    poi_count: int
    accommodation_count: int
    attraction_count: int
    company_count: int
    unique_company_count: int
    sector_competitors: int
    residents_per_competitor: Optional[int] = None
    strength: str
    main_risk: str
    data_status: str
    poi_data_sufficient: bool
    road_density_km_per_km2: float
    components: PotentialComponents


class SensitivityWardRef(StrictModel):
    ward_code: str
    ward_name: str


class SensitivityRankChange(StrictModel):
    ward_code: str
    ward_name: str
    baseline_rank: int
    scenario_rank: int
    rank_delta: int


class SensitivityScenario(StrictModel):
    weight: str
    change_pct: int
    baseline_weight: float
    scenario_weight: float
    top_10_overlap_count: int
    entered_top_10: list[SensitivityWardRef]
    left_top_10: list[SensitivityWardRef]
    rank_changes: list[SensitivityRankChange]


class SensitivityAnalysis(StrictModel):
    top_n: int
    method: str
    baseline_top_10: list[str]
    baseline_top_10_wards: list[SensitivityWardRef]
    scenarios: list[SensitivityScenario]


class MarketPotentialMethodology(StrictModel):
    formula: str
    normalization: str
    low_poi_count_threshold: int
    low_poi_policy: str
    cross_layer_osm_overlap_count: int
    cross_layer_spatial_overlap_count: int
    cross_layer_overlap_count: int
    business_activity_counting: str
    assumptions: list[str]
    limitations_disclaimer: str


class MarketPotentialResponse(StrictModel):
    business_type: str
    business_label: str
    weights: PresetWeights
    methodology: MarketPotentialMethodology
    rankings: list[MarketPotentialRankingItem]
    sensitivity_analysis: Optional[SensitivityAnalysis] = None


class OpportunityRadarRow(StrictModel):
    business: str
    ward_code: str
    ward_name: str
    market_potential_score: float
    potential_tier: str
    poi_data_sufficient: bool
    data_status: str
    sector_competitors: int
    population: int
    poi_count: int
    accommodation_count: int
    attraction_count: int
    density: float
    road_density: float
    components: PotentialComponents


class OpportunityRadarResponse(StrictModel):
    rows: list[OpportunityRadarRow]


class TourismKPIs(StrictModel):
    food_beverage_count: int
    accommodation_count: int
    attraction_count: int
    total_tourism_pois: int


class TourismWardItem(StrictModel):
    ward_code: str
    ward_name: str
    food_count: int
    accommodation_count: int
    attraction_count: int
    tourism_poi_count: int
    poi_index: float


class TourismOverviewResponse(StrictModel):
    wards: list[TourismWardItem]
    landmarks_geojson: GeoJSONResponse
    fb_segments: list[FbSegmentCount]
    kpis: TourismKPIs


class DataQualityProvince(StrictModel):
    code: str
    name: str
    decree: str
    area_km2: float
    population: int
    density: float
    ward_count: int


class DataQualityCrossLayer(StrictModel):
    cross_layer_osm_overlap_count: int
    cross_layer_spatial_overlap_count: int
    cross_layer_overlap_count: int
    poi_company_overlap_count: int
    unique_entity_count: int
    identity_key: list[str]
    market_score_counting_policy: str


class DataQualityPoiCoverage(StrictModel):
    minimum_poi_count_for_competition_score: int
    wards_with_sufficient_poi_data: int
    wards_with_insufficient_poi_data: int
    insufficient_data_ward_codes: list[str]


class DataQualityResponse(StrictModel):
    generated_at: str
    province: DataQualityProvince
    integrity_checks: dict[str, bool]
    all_checks_passed: bool
    layers: dict[str, Any]
    cross_layer_osm_entities: DataQualityCrossLayer
    poi_data_coverage: DataQualityPoiCoverage


class PlacePhotoItem(StrictModel):
    title: str
    thumb_url: str
    page_url: str
    source_name: str
    author: str
    license: str
    match_method: str
    verification_note: str


class PlacePhotosResponse(StrictModel):
    place_id: str
    has_verified_photo: bool
    photos: list[PlacePhotoItem]
