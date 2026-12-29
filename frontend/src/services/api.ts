import type {
  BusinessPreset,
  CompanyProperties,
  FilterOptions,
  FinanceOverrides,
  GeoJSONFeatureCollection,
  PoiProperties,
  SearchResultItem,
  TourismOverviewResponse,
  WardProperties,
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
      const body = await resp.json();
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
  return resp.json();
}

export const api = {
  getHealth: () => request<any>('/api/health'),
  getProvince: () => request<GeoJSONFeatureCollection>('/api/province'),
  getWards: (params?: { unit_type?: string; search?: string }) =>
    request<GeoJSONFeatureCollection<WardProperties>>('/api/wards', params),
  getWardDetail: (wardCode: string) => request<any>(`/api/wards/${wardCode}`),
  getRoads: (params?: { road_class?: string; bbox?: string; zoom?: number; page?: number; page_size?: number }) =>
    request<GeoJSONFeatureCollection>('/api/roads', { page_size: 8000, ...params }),
  getPois: (params?: { ward_code?: string; category?: string; search?: string; bbox?: string; page_size?: number }) =>
    request<GeoJSONFeatureCollection<PoiProperties>>('/api/pois', { page_size: 10000, ...params }),
  getCompanies: (params?: { ward_code?: string; industry?: string; search?: string; bbox?: string; page_size?: number }) =>
    request<GeoJSONFeatureCollection<CompanyProperties>>('/api/companies', { page_size: 10000, ...params }),
  getPopulation: (params?: { sort_by?: string; order?: string; unit_type?: string }) =>
    request<any>('/api/population', params),
  getStatistics: () => request<any>('/api/statistics'),
  getWardStatistics: (wardCode: string) => request<any>(`/api/statistics/wards/${wardCode}`),
  getFilterOptions: () => request<FilterOptions>('/api/metadata/filters'),
  getDataQuality: () => request<any>('/api/data-quality'),
  getBusinessPresets: () => request<{ presets: BusinessPreset[] }>('/api/analysis/presets'),
  getTourismOverview: (params?: {
    season?: 'all' | 'peak' | 'rainy';
    time_of_day?: 'all' | 'day' | 'night';
    avg_spend_million?: number;
    intl_share_pct?: number;
  }) => request<TourismOverviewResponse>('/api/tourism/overview', params),
  getBusinessConcentration: () => request<any>('/api/analysis/business-concentration'),
  getCompetitors: (businessType: string, wardCode?: string) =>
    request<any>('/api/analysis/competitors', { business_type: businessType, ward_code: wardCode }),
  getRadiusAnalysis: (
    lat: number,
    lon: number,
    radiusM: number,
    businessType?: string,
    scenario?: {
      season?: 'all' | 'peak' | 'rainy';
      time_of_day?: 'all' | 'day' | 'night';
      avg_spend_million?: number;
      intl_share_pct?: number;
    },
    financeOverrides?: FinanceOverrides,
  ) =>
    request<any>('/api/analysis/radius', {
      lat,
      lon,
      radius_m: radiusM,
      business_type: businessType,
      season: scenario?.season,
      time_of_day: scenario?.time_of_day,
      avg_spend_million: scenario?.avg_spend_million,
      intl_share_pct: scenario?.intl_share_pct,
      monthly_rent_million: financeOverrides?.monthly_rent_million,
      initial_capex_million: financeOverrides?.initial_capex_million,
      avg_ticket_vnd: financeOverrides?.avg_ticket_vnd,
      peak_orders_per_day: financeOverrides?.peak_orders_per_day,
      adr_vnd: financeOverrides?.adr_vnd,
      room_count: financeOverrides?.room_count,
      peak_occupancy_pct: financeOverrides?.peak_occupancy_pct,
    }),
  getMarketPotential: (params: {
    business_type: string;
    w_pop_density: number;
    w_poi_density: number;
    w_low_competition: number;
    w_road_access: number;
    w_business_activity: number;
  }) => request<any>('/api/analysis/market-potential', params),
  search: (q: string) => request<{ query: string; total: number; results: SearchResultItem[] }>('/api/search', { q }),
};
