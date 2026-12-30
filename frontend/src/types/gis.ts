export type GeoJSONPosition = [number, number] | [number, number, number];

export type GeoJSONGeometry =
  | { type: 'Point'; coordinates: GeoJSONPosition }
  | { type: 'MultiPoint'; coordinates: GeoJSONPosition[] }
  | { type: 'LineString'; coordinates: GeoJSONPosition[] }
  | { type: 'MultiLineString'; coordinates: GeoJSONPosition[][] }
  | { type: 'Polygon'; coordinates: GeoJSONPosition[][] }
  | { type: 'MultiPolygon'; coordinates: GeoJSONPosition[][][] }
  | { type: 'GeometryCollection'; geometries: GeoJSONGeometry[] };

export interface GeoJSONMeta {
  total: number;
  page?: number | null;
  page_size?: number | null;
  total_pages?: number | null;
  returned?: number | null;
}

export interface GeoJSONFeature<
  P = Record<string, unknown>,
  G extends GeoJSONGeometry | null = GeoJSONGeometry | null,
> {
  type: 'Feature';
  id?: string | number;
  properties: P;
  geometry: G;
}

export interface GeoJSONFeatureCollection<
  P = Record<string, unknown>,
  G extends GeoJSONGeometry | null = GeoJSONGeometry | null,
> {
  type: 'FeatureCollection';
  features: GeoJSONFeature<P, G>[];
  meta?: GeoJSONMeta | null;
}

export interface HealthResponse {
  status: string;
  storage_engine: string;
  province: string;
  ward_count: number;
  poi_count: number;
  company_count: number;
  road_count: number;
}

export interface PointCoord {
  lon: number;
  lat: number;
}

export interface WardProperties {
  ward_code: string;
  name: string;
  short_name: string;
  unit_type: 'Phường' | 'Xã' | string;
  area_km2: number;
  population: number;
  density: number;
  stat_year: number;
  data_type: 'official' | 'aggregated' | 'estimated' | string;
  source: string;
  merged_from: string;
  admin_center: string;
  postal_code: string;
  centroid_lon: number;
  centroid_lat: number;
  poi_count: number;
  company_count: number;
  road_length_km: number;
  road_density_km_per_km2: number;
  companies_per_km2: number;
  companies_per_1k_pop: number;
  pois_per_1k_pop: number;
}

export type WardDetailFeature = GeoJSONFeature<WardProperties>;

export interface PoiProperties {
  source_ref?: string | null;
  id: string;
  osm_id: number | null;
  osm_type?: string | null;
  name: string;
  category: string;
  category_vi: string;
  subcategory: string;
  address: string;
  phone: string;
  website: string;
  opening_hours: string;
  lon: number;
  lat: number;
  ward_code: string;
  ward_name: string;
  source: string;
}

export interface CompanyProperties {
  id: string;
  osm_id: number;
  tax_code: string | null;
  name: string;
  industry: string;
  address: string;
  phone: string;
  website: string;
  status: string;
  lon: number;
  lat: number;
  ward_code: string;
  ward_name: string;
  geocode_method: string;
  geocode_accuracy: string;
  source: string;
}

export interface FinanceOverrides {
  monthly_rent_million?: number;
}

export interface Premises {
  address?: string;
  area?: string;
  frontage?: string;
  parking?: '' | 'Có' | 'Không';
  flood?: '' | 'Chưa ghi nhận' | 'Đã từng';
}

export interface CategoryCount {
  category: string;
  category_vi: string;
  count: number;
}

export interface IndustryCount {
  industry: string;
  count: number;
}

export interface RoadClassOption {
  road_class: string;
  road_class_vi: string;
  count: number;
  length_km: number;
}

export interface FilterOptions {
  wards: Array<{
    ward_code: string;
    name: string;
    unit_type: string;
    population: number;
    density: number;
  }>;
  poi_categories: CategoryCount[];
  company_industries: IndustryCount[];
  road_classes: RoadClassOption[];
}

export interface ChoroplethBreaks {
  population: number[];
  density: number[];
}

export interface PopulationWardItem {
  ward_code: string;
  name: string;
  unit_type: string;
  population: number;
  area_km2: number;
  density: number;
  stat_year: number;
  data_type: string;
  source: string;
  poi_count: number;
  company_count: number;
  centroid_lon: number;
  centroid_lat: number;
  rank: number;
}

export interface PopulationResponse {
  summary: {
    total_population: number;
    total_area_km2: number;
    avg_density: number;
    ward_count: number;
    data_type_note: string;
    choropleth_breaks: ChoroplethBreaks;
  };
  items: PopulationWardItem[];
}

export interface ProvinceKPIs {
  total_population: number;
  total_area_km2: number;
  population_density: number;
  ward_count: number;
  phuong_count: number;
  xa_count: number;
  total_pois: number;
  total_companies: number;
  total_roads: number;
  total_road_length_km: number;
  companies_per_km2: number;
  companies_per_1k_pop: number;
  pois_per_1k_pop: number;
}

export interface TopPopulationWard {
  ward_code: string;
  name: string;
  unit_type: string;
  population: number;
  area_km2: number;
  density: number;
  poi_count: number;
  company_count: number;
}

export interface TopDensityWard {
  ward_code: string;
  name: string;
  unit_type: string;
  population: number;
  area_km2: number;
  density: number;
}

export interface PopulationDistWard {
  ward_code: string;
  name: string;
  short_name: string;
  unit_type: string;
  population: number;
  area_km2: number;
  density: number;
}

export interface CompanyWardSummary {
  ward_code: string;
  name: string;
  company_count: number;
  companies_per_km2: number;
  companies_per_1k_pop: number;
}

export interface ProvinceStatisticsResponse {
  scope: string;
  province_code: string;
  province_name: string;
  decree: string;
  kpis: ProvinceKPIs;
  top_10_population_wards: TopPopulationWard[];
  top_10_density_wards: TopDensityWard[];
  population_by_ward: PopulationDistWard[];
  poi_by_category: CategoryCount[];
  companies_by_industry: IndustryCount[];
  companies_by_ward: CompanyWardSummary[];
  roads_by_class: RoadClassOption[];
}

export interface WardKPIs {
  total_population: number;
  total_area_km2: number;
  population_density: number;
  total_pois: number;
  total_companies: number;
  road_length_km: number;
  road_density_km_per_km2: number;
  companies_per_km2: number;
  companies_per_1k_pop: number;
  pois_per_1k_pop: number;
}

export interface WardRankings {
  population_rank: number;
  density_rank: number;
  company_rank: number;
  poi_rank: number;
  out_of: number;
}

export interface WardStatisticsResponse {
  scope: string;
  ward_code: string;
  ward_name: string;
  unit_type: string;
  merged_from: string;
  admin_center: string;
  data_type: string;
  source: string;
  kpis: WardKPIs;
  rankings: WardRankings;
  poi_by_category: CategoryCount[];
  companies_by_industry: IndustryCount[];
}

export interface BusinessConcentrationWard {
  ward_code: string;
  name: string;
  unit_type: string;
  population: number;
  area_km2: number;
  density: number;
  poi_count: number;
  company_count: number;
  road_length_km: number;
  companies_per_km2: number;
  companies_per_1k_pop: number;
  pois_per_1k_pop: number;
  centroid_lon?: number;
  centroid_lat?: number;
}

export interface BusinessConcentrationResponse {
  summary: {
    top_commercial_hub: string | null;
    avg_companies_per_km2: number;
    avg_companies_per_1k_pop: number;
    avg_pois_per_1k_pop: number;
  };
  wards: BusinessConcentrationWard[];
}

export interface DataQualityResponse {
  generated_at: string;
  province: {
    code: string;
    name: string;
    decree: string;
    area_km2: number;
    population: number;
    density: number;
    ward_count: number;
  };
  integrity_checks: Record<string, boolean>;
  all_checks_passed: boolean;
  layers: Record<string, unknown>;
  cross_layer_osm_entities: {
    poi_company_overlap_count: number;
    unique_entity_count: number;
    identity_key: string[];
    market_score_counting_policy: string;
  };
  poi_data_coverage: {
    minimum_poi_count_for_competition_score: number;
    wards_with_sufficient_poi_data: number;
    wards_with_insufficient_poi_data: number;
    insufficient_data_ward_codes: string[];
  };
}

export interface PotentialComponents {
  pop_density: number;
  poi_density: number;
  low_competition: number;
  road_access: number;
  business_activity: number;
}

export interface MarketPotentialRanking {
  rank?: number;
  ward_code: string;
  ward_name: string;
  unit_type?: string;
  market_potential_score: number;
  potential_tier: string;
  population?: number;
  area_km2?: number;
  density?: number;
  poi_count?: number;
  accommodation_count?: number;
  attraction_count?: number;
  company_count?: number;
  unique_company_count?: number;
  sector_competitors?: number;
  residents_per_competitor?: number | null;
  strength?: string;
  main_risk?: string;
  data_status: string;
  poi_data_sufficient: boolean;
  road_density_km_per_km2?: number;
  components?: PotentialComponents;
}

export interface RecommendationPin {
  ward_code: string;
  ward_name: string;
  business?: string;
  label?: string;
}

export interface SensitivityWardRef {
  ward_code: string;
  ward_name: string;
}

export interface SensitivityRankChange {
  ward_code: string;
  ward_name: string;
  baseline_rank: number;
  scenario_rank: number;
  rank_delta: number;
}

export interface SensitivityScenario {
  weight: string;
  change_pct: number;
  baseline_weight: number;
  scenario_weight: number;
  top_10_overlap_count: number;
  entered_top_10: SensitivityWardRef[];
  left_top_10: SensitivityWardRef[];
  rank_changes: SensitivityRankChange[];
}

export interface SensitivityAnalysis {
  top_n: number;
  method: string;
  baseline_top_10: string[];
  baseline_top_10_wards: SensitivityWardRef[];
  scenarios: SensitivityScenario[];
}

export interface MarketPotentialMethodology {
  formula: string;
  normalization: string;
  low_poi_count_threshold: number;
  low_poi_policy: string;
  cross_layer_osm_overlap_count: number;
  cross_layer_spatial_overlap_count: number;
  cross_layer_overlap_count: number;
  business_activity_counting: string;
  assumptions: string[];
  limitations_disclaimer: string;
}

export interface MarketPotentialResponse {
  business_type: string;
  business_label: string;
  weights: PotentialComponents;
  methodology: MarketPotentialMethodology;
  rankings: MarketPotentialRanking[];
  sensitivity_analysis?: SensitivityAnalysis | null;
}

export interface OpportunityRadarRow {
  business: string;
  ward_code: string;
  ward_name: string;
  market_potential_score: number;
  potential_tier: string;
  poi_data_sufficient: boolean;
  data_status: string;
  sector_competitors: number;
  population: number;
  poi_count: number;
  accommodation_count: number;
  attraction_count: number;
  density: number;
  road_density: number;
  components: PotentialComponents;
}

export interface OpportunityRadarResponse {
  rows: OpportunityRadarRow[];
}

export interface CompetitorPresetOption {
  key: string;
  label: string;
}

export interface CompetitorWardItem {
  ward_code: string;
  ward_name: string;
  unit_type: string;
  competitor_count: number;
  area_km2: number;
  population: number;
  competitors_per_km2: number;
  competitors_per_1k_pop: number;
  residents_per_competitor?: number | null;
  competition_level: string;
  poi_count?: number;
  poi_data_sufficient?: boolean;
}

export interface CompetitorsResponse {
  business_type: string;
  business_label: string;
  available_presets: CompetitorPresetOption[];
  total_competitors: number;
  filtered_competitors: number;
  wards_with_competitors: number;
  competition_counts?: CompetitionCounts;
  by_ward: CompetitorWardItem[];
  geojson: GeoJSONFeatureCollection;
}

export type CompetitionLevel = 'direct' | 'indirect' | 'unknown';
export interface CompetitionCounts {
  direct: number;
  indirect: number;
  unknown: number;
}

export interface NearestLandmark {
  id: string;
  name: string;
  type: string;
  active_time: string;
  distance_m: number;
  distance_km: number;
}

export interface FbSegmentCount {
  key: string;
  label: string;
  count: number;
}

export interface RadiusTourismContext {
  nearby_accommodations: number;
  nearby_attractions: number;
  nearby_fb_count: number;
  fb_segments: FbSegmentCount[];
  nearest_landmarks: NearestLandmark[];
}

export interface IntersectingWard {
  ward_code: string;
  ward_name: string;
  overlap_area_km2: number;
  overlap_pct: number;
  ward_official_population: number;
  estimated_population_in_radius: number;
}

export interface RadiusCompetitorItem {
  source?: string | null;
  source_ref?: string | null;
  id: string;
  name: string;
  type: string;
  address: string;
  ward_name: string;
  distance_m: number;
  lon: number;
  lat: number;
}

export interface RadiusPoiPreview {
  source?: string | null;
  source_ref?: string | null;
  id: string;
  name: string;
  category: string;
  category_vi: string;
  address: string;
  ward_name: string;
  distance_m: number;
  lon: number;
  lat: number;
}

export interface RadiusCompanyPreview {
  source?: string | null;
  source_ref?: string | null;
  id: string;
  name: string;
  industry: string;
  address: string;
  ward_name: string;
  distance_m: number;
  lon: number;
  lat: number;
}

export type TravelMode = 'radius' | 'walk' | 'motorbike';

export type RadiusPlaceGroup = 'competitors' | 'accommodation' | 'food_beverage';

export interface RoadContext {
  nearest_road_name: string;
  road_class: string;
  road_class_vi: string;
  oneway: boolean;
  distance_m: number;
}

export interface SynergyAnchor {
  key: string;
  label: string;
  count: number;
}

export interface CompareOverlapSiteInput {
  label: string;
  lat: number;
  lon: number;
}

export interface CompareOverlapRequest {
  sites: CompareOverlapSiteInput[];
  radius_m: number;
  travel_mode: TravelMode;
  travel_minutes?: number | null;
}

export interface OverlapPair {
  from_label: string;
  to_label: string;
  overlap_area_km2: number;
  overlap_pct: number;
}

export interface CompareOverlapResponse {
  site_count: number;
  travel_mode: TravelMode;
  travel_minutes?: number | null;
  net_area_km2: number;
  sum_area_km2: number;
  overlap_area_km2: number;
  overlap_pct: number;
  net_estimated_population: number;
  sum_estimated_population: number;
  overlap_estimated_population: number;
  pairs: OverlapPair[];
  assessment: string;
  has_fallback?: boolean;
  overlap_method_note?: string;
}

export interface RadiusAnalysisResponse {
  center: PointCoord;
  center_ward_code: string;
  center_ward_name: string;
  radius_m: number;
  radius_km: number;
  travel_mode?: TravelMode;
  travel_minutes?: number | null;
  distance_type: string;
  distance_note: string;
  isochrone_fallback?: boolean;
  area_km2: number;
  buffer_coverage_pct: number;
  is_partially_outside_province: boolean;
  coverage_note: string | null;
  intersecting_wards: IntersectingWard[];
  estimated_population: number;
  population_estimation_method: string;
  poi_count: number;
  company_count: number;
  poi_by_category: CategoryCount[];
  companies_by_industry: IndustryCount[];
  competitor_filter: string | null;
  competitor_count: number;
  competition_counts?: CompetitionCounts;
  residents_per_competitor?: number | null;
  competitors: RadiusCompetitorItem[];
  tourism_context: RadiusTourismContext;
  road_context?: RoadContext | null;
  synergy_anchors?: SynergyAnchor[];
  location_dna?: string[];
  buffer_geojson: GeoJSONFeatureCollection;
  pois_in_radius: RadiusPoiPreview[];
  companies_in_radius: RadiusCompanyPreview[];
}

export interface LayerVisibility {
  province: boolean;
  wards: boolean;
  roads: boolean;
  pois: boolean;
  population: boolean;
  companies: boolean;
}

export type PopulationMetric = 'density' | 'population';

export type AnalysisMode = 'explore' | 'tourism' | 'competitors' | 'radius' | 'potential';

export interface RoadClassConfig {
  key: string;
  label: string;
  color: string;
  width: number;
}

export interface SelectedMapPlace {
  id: string;
  kind: 'poi' | 'company' | 'competitor' | 'tourism';
  name: string;
  category?: string;
  categoryLabel?: string;
  competitionLevel?: CompetitionLevel;
  subcategory?: string;
  industry?: string;
  address?: string;
  phone?: string;
  website?: string;
  openingHours?: string;
  wardName?: string;
  status?: string;
  taxCode?: string;
  source?: string;
  sourceRef?: string;
  lat: number;
  lon: number;
  note?: string;
}

export interface SearchResultItem {
  source?: string | null;
  source_ref?: string | null;
  type: 'ward' | 'poi' | 'company' | string;
  id: string;
  name: string;
  subtitle: string;
  ward_code: string;
  ward_name: string;
  lon: number;
  lat: number;
  category?: string | null;
  industry?: string | null;
  address?: string | null;
}

export interface SearchResponse {
  query: string;
  total: number;
  results: SearchResultItem[];
}

export interface PotentialWeights {
  w_pop_density: number;
  w_poi_density: number;
  w_low_competition: number;
  w_road_access: number;
  w_business_activity: number;
}

export interface BusinessPreset {
  key: string;
  label: string;
  default_weights: PotentialComponents;
}

export interface BusinessPresetsResponse {
  presets: BusinessPreset[];
}

export interface TourismWardItem {
  ward_code: string;
  ward_name: string;
  food_count: number;
  accommodation_count: number;
  attraction_count: number;
  tourism_poi_count: number;
  poi_index: number;
}

export interface TourismLandmarkProperties {
  id: string;
  name: string;
  type: string;
  active_time: string;
  ward_code: string;
  ward_name: string;
  note: string;
}

export interface TourismOverviewResponse {
  kpis: {
    total_tourism_pois: number;
    food_beverage_count: number;
    accommodation_count: number;
    attraction_count: number;
  };
  fb_segments: FbSegmentCount[];
  wards: TourismWardItem[];
  landmarks_geojson: GeoJSONFeatureCollection<TourismLandmarkProperties, GeoJSONGeometry | null>;
}

export interface PlacePhotoItem {
  title: string;
  thumb_url: string;
  page_url: string;
  source_name: string;
  author: string;
  license: string;
  match_method: string;
  verification_note: string;
}

export interface PlacePhotosResponse {
  place_id: string;
  has_verified_photo: boolean;
  photos: PlacePhotoItem[];
}
