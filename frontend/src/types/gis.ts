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

export interface MarketPotentialRanking {
  ward_code: string;
  ward_name: string;
  market_potential_score: number;
  potential_tier: string;
  data_status: string;
  poi_data_sufficient: boolean;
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

export type AnalysisMode = 'explore' | 'competitors' | 'radius' | 'potential';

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
