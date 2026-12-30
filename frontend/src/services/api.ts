import type {
  BusinessConcentrationResponse,
  BusinessPresetsResponse,
  CompanyProperties,
  CompetitorsResponse,
  DataQualityResponse,
  FilterOptions,
  GeoJSONFeatureCollection,
  HealthResponse,
  MarketPotentialResponse,
  OpportunityRadarResponse,
  PoiProperties,
  PopulationResponse,
  ProvinceStatisticsResponse,
  RadiusAnalysisResponse,
  SearchResponse,
  TourismOverviewResponse,
  WardDetailFeature,
  WardProperties,
  WardStatisticsResponse,
} from '../types/gis';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

async function request<T>(path: string, params?: Record<string, string | number | undefined | null>): Promise<T> {
  const url = new URL(`${API_BASE}${path}`, window.location.origin);
  if (params) {
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        url.searchParams.set(k, String(v));
      }
    });
  }
  const resp = await fetch(url.toString());
  if (!resp.ok) {
    let msg = `HTTP ${resp.status}`;
    try {
      const body = await resp.json() as { detail?: unknown; error?: unknown };
      const detail: unknown = body.detail;
      if (typeof detail === 'string') {
        msg = detail;
      } else if (Array.isArray(detail)) {
        msg = detail.map((item: unknown) => {
          if (typeof item !== 'object' || item === null) return String(item);
          const location = 'loc' in item && Array.isArray(item.loc)
            ? item.loc.filter((part: unknown): part is string => typeof part === 'string').slice(-1)[0]
            : undefined;
          const message = 'msg' in item && typeof item.msg === 'string'
            ? item.msg
            : JSON.stringify(item);
          return location ? `${location}: ${message}` : message;
        }).join('; ');
      } else if (detail && typeof detail === 'object') {
        msg = JSON.stringify(detail);
      } else if (typeof body.error === 'string') {
        msg = body.error;
      }
    } catch {
      // ignore json parse error
    }
    throw new Error(msg);
  }
  return resp.json() as Promise<T>;
}

export const api = {
  getRadar: () => request<OpportunityRadarResponse>('/api/analysis/opportunity-radar'),
  getHealth: () => request<HealthResponse>('/api/health'),
  getProvince: () => request<GeoJSONFeatureCollection>('/api/province'),
  getWards: (params?: { unit_type?: string; search?: string }) =>
    request<GeoJSONFeatureCollection<WardProperties>>('/api/wards', params),
  getWardDetail: (wardCode: string) => request<WardDetailFeature>(`/api/wards/${wardCode}`),
  getRoads: (params?: { road_class?: string; bbox?: string; zoom?: number; page?: number; page_size?: number }) =>
    request<GeoJSONFeatureCollection>('/api/roads', { page_size: 8000, ...params }),
  getPois: (params?: { ward_code?: string; category?: string; search?: string; bbox?: string; page_size?: number }) =>
    request<GeoJSONFeatureCollection<PoiProperties>>('/api/pois', { page_size: 10000, ...params }),
  getCompanies: (params?: { ward_code?: string; industry?: string; search?: string; bbox?: string; page_size?: number }) =>
    request<GeoJSONFeatureCollection<CompanyProperties>>('/api/companies', { page_size: 10000, ...params }),
  getPopulation: (params?: { sort_by?: string; order?: string; unit_type?: string }) =>
    request<PopulationResponse>('/api/population', params),
  getStatistics: () => request<ProvinceStatisticsResponse>('/api/statistics'),
  getWardStatistics: (wardCode: string) => request<WardStatisticsResponse>(`/api/statistics/wards/${wardCode}`),
  getFilterOptions: () => request<FilterOptions>('/api/metadata/filters'),
  getDataQuality: () => request<DataQualityResponse>('/api/data-quality'),
  getBusinessPresets: () => request<BusinessPresetsResponse>('/api/analysis/presets'),
  getTourismOverview: () => request<TourismOverviewResponse>('/api/tourism/overview'),
  getBusinessConcentration: () => request<BusinessConcentrationResponse>('/api/analysis/business-concentration'),
  getCompetitors: (businessType: string, wardCode?: string) =>
    request<CompetitorsResponse>('/api/analysis/competitors', { business_type: businessType, ward_code: wardCode }),
  getRadiusAnalysis: (
    lat: number,
    lon: number,
    radiusM: number,
    businessType?: string,
  ) =>
    request<RadiusAnalysisResponse>('/api/analysis/radius', {
      lat,
      lon,
      radius_m: radiusM,
      business_type: businessType,
    }),
  getMarketPotential: (params: {
    business_type: string;
    w_pop_density: number;
    w_poi_density: number;
    w_low_competition: number;
    w_road_access: number;
    w_business_activity: number;
  }) => request<MarketPotentialResponse>('/api/analysis/market-potential', params),
  search: (q: string) => request<SearchResponse>('/api/search', { q }),
};
