export interface GeoJSONFeature<P = Record<string, any>> {
  type: 'Feature';
  id?: string | number;
  properties: P;
  geometry: any;
}

export interface GeoJSONFeatureCollection<P = Record<string, any>> {
  type: 'FeatureCollection';
  features: GeoJSONFeature<P>[];
  meta?: {
    total: number;
    page?: number;
    page_size?: number;
    total_pages?: number;
    returned?: number;
  };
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
  data_type: 'official' | 'aggregated' | 'estimated';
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

export type BudgetTier = 'all' | 'under_300' | '300_800' | 'over_800';

export type BudgetFitStatus = 'comfortable' | 'tight' | 'over_budget' | 'unsupported';

export interface BudgetFitInfo {
  rent_tier: string;
  rent_tier_label: string;
  rent_range_million: [number, number];
  suggested_rent_million: number;
  required_capital_million: number | null;
  rainy_cashflow_million: number | null;
  annual_cashflow_million: number | null;
  fit_by_tier: {
    under_300: BudgetFitStatus;
    '300_800': BudgetFitStatus;
    over_800: BudgetFitStatus;
  };
}

export interface FinanceOverrides {
  monthly_rent_million?: number;
  initial_capex_million?: number;
  avg_ticket_vnd?: number;
  peak_orders_per_day?: number;
  adr_vnd?: number;
  room_count?: number;
  peak_occupancy_pct?: number;
}

export interface UnitEconomicsAssumptions {
  rent_tier: string;
  rent_tier_label: string;
  rent_range_million: [number, number];
  monthly_rent_million: number;
  initial_capex_million: number;
  fixed_staff_overhead_million: number;
  contribution_margin_pct: number;
  deposit_months: number;
  avg_ticket_vnd: number | null;
  peak_orders_per_day: number | null;
  adr_vnd: number | null;
  room_count: number | null;
  peak_occupancy_pct: number | null;
  baseline_tourist_share_pct: number;
  rent_source: string;
}

export interface UnitEconomicsResult {
  status: 'calculated' | 'unsupported';
  mode?: 'orders' | 'rooms' | null;
  note?: string;
  assumptions?: UnitEconomicsAssumptions;
  break_even?: {
    revenue_million: number;
    orders_per_day: number | null;
    occupancy_pct: number | null;
  };
  peak?: {
    revenue_million: number;
    cashflow_million: number;
  };
  rainy?: {
    retention_pct: number;
    revenue_million: number;
    cashflow_million: number;
    four_month_deficit_million: number;
  };
  capital?: {
    deposit_million: number;
    reserve_million: number;
    required_million: number;
  };
  annual_cashflow_million?: number;
  payback_months?: number | null;
  warnings?: string[];
  disclaimer?: string;
}

export interface MarketPotentialRanking {
  ward_code: string;
  ward_name: string;
  market_potential_score: number;
  potential_tier: string;
  data_status: string;
  poi_data_sufficient: boolean;
  budget_fit?: BudgetFitInfo;
  [key: string]: any;
}

export interface PoiProperties {
  id: string;
  osm_id: number;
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

export interface FilterOptions {
  wards: Array<{ ward_code: string; name: string; unit_type: string; population: number; density: number }>;
  poi_categories: Array<{ category: string; category_vi: string; count: number }>;
  company_industries: Array<{ industry: string; count: number }>;
  road_classes: Array<{ road_class: string; road_class_vi: string; count: number; length_km: number }>;
}


export interface SelectedMapPlace {
  id: string;
  kind: 'poi' | 'company' | 'competitor' | 'tourism';
  name: string;
  category?: string;
  categoryLabel?: string;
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
  lat: number;
  lon: number;
  note?: string;
}

export interface SearchResultItem {
  type: 'ward' | 'poi' | 'company';
  id: string;
  name: string;
  subtitle: string;
  ward_code: string;
  ward_name: string;
  lon: number;
  lat: number;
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
  default_weights: {
    pop_density: number;
    poi_density: number;
    low_competition: number;
    road_access: number;
    business_activity: number;
  };
}

export interface TourismWardItem {
  ward_code: string;
  ward_name: string;
  unit_type: string;
  cluster_id: string;
  cluster_name: string;
  population: number;
  density: number;
  area_km2: number;
  food_count: number;
  accommodation_count: number;
  attraction_count: number;
  tourism_poi_count: number;
  estimated_visitors_year: number;
  estimated_visitors_month: number;
  estimated_tourist_spending_bn: number;
  estimated_local_spending_bn: number;
  total_spending_bn: number;
  tourist_spending_share_pct: number;
  rainy_season_stability: string;
  service_gap_label: string;
  service_gap_advice: string;
  tourism_spending_score: number;
  tourism_rank: number;
  centroid_lon: number;
  centroid_lat: number;
}

export interface TourismMacro2026 {
  year: number;
  grdp_growth_pct: number;
  grdp_per_capita_usd: number;
  estimated_visitors: number;
  international_visitors: number;
  estimated_revenue_bn_vnd: number;
  peak_occupancy_pct_range: [number, number];
  note: string;
}

export interface TourismGrowthPole {
  id: string;
  name: string;
  color: string;
  highlight: string;
  ward_count: number;
  population: number;
  food_count: number;
  accommodation_count: number;
  attraction_count: number;
  estimated_visitors_year: number;
  estimated_tourist_spending_bn: number;
  estimated_local_spending_bn: number;
  total_spending_bn: number;
  focus_ward_code: string | null;
  focus_lon: number;
  focus_lat: number;
}

export interface TourismOverviewResponse {
  macro_2025: {
    year: number;
    total_visitors: number;
    international_visitors: number;
    domestic_visitors: number;
    international_share_pct: number;
    total_revenue_bn_vnd: number;
    avg_spend_million_vnd: number;
    avg_stay_days: number;
    source: string;
  };
  macro_2026?: TourismMacro2026;
  growth_poles?: TourismGrowthPole[];
  scenario: {
    season: 'all' | 'peak' | 'rainy';
    season_label: string;
    season_note: string;
    time_of_day: 'all' | 'day' | 'night';
    time_of_day_label: string;
    avg_spend_million_vnd: number;
    effective_avg_spend_million_vnd: number;
    intl_share_pct: number;
    estimated_annual_visitors: number;
    estimated_annual_tourist_spending_bn: number;
  };
  kpis: {
    total_tourism_pois: number;
    food_beverage_count: number;
    accommodation_count: number;
    attraction_count: number;
    total_population: number;
  };
  assumptions_note: string;
  spending_breakdown: Array<{ category: string; share_pct: number; estimated_bn: number }>;
  fb_segments: Array<{ key: string; label: string; count: number }>;
  clusters: Array<{
    id: string;
    name: string;
    short_name: string;
    color: string;
    peak_time: string;
    highlight: string;
    ward_count: number;
    population: number;
    food_count: number;
    accommodation_count: number;
    attraction_count: number;
    estimated_visitors_year: number;
    estimated_tourist_spending_bn: number;
    estimated_local_spending_bn: number;
    total_spending_bn: number;
    focus_ward_code: string | null;
    focus_lon: number;
    focus_lat: number;
  }>;
  service_gaps: Array<{
    ward_code: string;
    ward_name: string;
    cluster_name: string;
    gap_label: string;
    advice: string;
    food_count: number;
    accommodation_count: number;
    attraction_count: number;
    estimated_visitors_year: number;
    estimated_tourist_spending_bn: number;
  }>;
  wards: TourismWardItem[];
  landmarks_geojson: GeoJSONFeatureCollection;
}
