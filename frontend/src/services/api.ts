import type {
  BusinessConcentrationResponse,
  BusinessPresetsResponse,
  CompanyProperties,
  CompareOverlapRequest,
  CompareOverlapResponse,
  CompetitorsResponse,
  CompetitionLevel,
  DataQualityResponse,
  FilterOptions,
  FinanceOverrides,
  GeoJSONFeatureCollection,
  HealthResponse,
  MarketPotentialResponse,
  OpportunityRadarResponse,
  PlacePhotosResponse,
  PoiProperties,
  PopulationResponse,
  ProvinceStatisticsResponse,
  RadiusAnalysisResponse,
  RadiusPlaceGroup,
  SearchResponse,
  TourismOverviewResponse,
  TravelMode,
  WardDetailFeature,
  WardProperties,
  WardStatisticsResponse,
} from '../types/gis';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

async function request<T>(
  path: string,
  params?: Record<string, string | number | undefined | null>,
  options?: { method?: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal },
): Promise<T> {
  const url = new URL(`${API_BASE}${path}`, window.location.origin);
  if (params) {
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        url.searchParams.set(k, String(v));
      }
    });
  }
  const init: RequestInit | undefined = options
    ? {
      ...(options.method ? { method: options.method } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.body !== undefined
        ? {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(options.body),
        }
        : {}),
    }
    : undefined;
  const resp = init ? await fetch(url.toString(), init) : await fetch(url.toString());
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
  getPois: (params?: { ward_code?: string; category?: string; search?: string; bbox?: string; page?: number; page_size?: number }) =>
    request<GeoJSONFeatureCollection<PoiProperties>>('/api/pois', { page_size: 15000, ...params }),
  getCompanies: (params?: { ward_code?: string; industry?: string; search?: string; bbox?: string; page_size?: number }) =>
    request<GeoJSONFeatureCollection<CompanyProperties>>('/api/companies', { page_size: 10000, ...params }),
  getPlacePhotos: (placeId: string, signal?: AbortSignal) =>
    request<PlacePhotosResponse>(
      `/api/places/${encodeURIComponent(placeId)}/photos`,
      undefined,
      signal ? { signal } : undefined,
    ),
  getPopulation: (params?: { sort_by?: string; order?: string; unit_type?: string }) =>
    request<PopulationResponse>('/api/population', params),
  getStatistics: () => request<ProvinceStatisticsResponse>('/api/statistics'),
  getWardStatistics: (wardCode: string) => request<WardStatisticsResponse>(`/api/statistics/wards/${wardCode}`),
  getFilterOptions: () => request<FilterOptions>('/api/metadata/filters'),
  getDataQuality: () => request<DataQualityResponse>('/api/data-quality'),
  getBusinessPresets: () => request<BusinessPresetsResponse>('/api/analysis/presets'),
  getTourismOverview: () => request<TourismOverviewResponse>('/api/tourism/overview'),
  getBusinessConcentration: () => request<BusinessConcentrationResponse>('/api/analysis/business-concentration'),
  getCompetitors: (businessType: string, wardCode?: string, competitionLevel: CompetitionLevel = 'direct') =>
    request<CompetitorsResponse>('/api/analysis/competitors', { business_type: businessType, ward_code: wardCode, competition_level: competitionLevel }),
  getRadiusAnalysis: (
    lat: number,
    lon: number,
    radiusM: number,
    businessType?: string,
    signal?: AbortSignal,
    _financeOverrides?: FinanceOverrides,
    travelMode?: TravelMode,
    travelMinutes?: number,
  ) =>
    request<RadiusAnalysisResponse>(
      '/api/analysis/radius',
      {
        lat,
        lon,
        radius_m: radiusM,
        business_type: businessType,
        ...(travelMode && travelMode !== 'radius'
          ? {
            travel_mode: travelMode,
            travel_minutes: travelMinutes,
          }
          : {}),
      },
      signal ? { signal } : undefined,
    ),
  getRadiusPlaces: (
    lat: number,
    lon: number,
    radiusM: number,
    group: RadiusPlaceGroup,
    businessType?: string,
    signal?: AbortSignal,
    travelMode?: TravelMode,
    travelMinutes?: number,
    competitionLevel: CompetitionLevel = 'direct',
  ) =>
    request<GeoJSONFeatureCollection<object>>(
      '/api/analysis/radius-places',
      {
        lat,
        lon,
        radius_m: radiusM,
        business_type: businessType,
        group,
        ...(group === 'competitors' ? { competition_level: competitionLevel } : {}),
        ...(travelMode && travelMode !== 'radius'
          ? { travel_mode: travelMode, travel_minutes: travelMinutes }
          : {}),
      },
      signal ? { signal } : undefined,
    ),
  compareOverlap: (payload: CompareOverlapRequest, signal?: AbortSignal) =>
    request<CompareOverlapResponse>('/api/analysis/compare-overlap', undefined, {
      method: 'POST',
      body: payload,
      signal,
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
