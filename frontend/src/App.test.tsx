import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { PlaceDetailsCard } from './components/PlaceDetailsCard';
import { TourismPanel } from './components/TourismPanel';
import type { GeoJSONFeatureCollection, PoiProperties } from './types/gis';

const apiMocks = vi.hoisted(() => ({
  getProvince: vi.fn(),
  getWards: vi.fn(),
  getFilterOptions: vi.fn(),
  getStatistics: vi.fn(),
  getWardStatistics: vi.fn(),
  getPopulation: vi.fn(),
  getPois: vi.fn(),
  getCompanies: vi.fn(),
  getPlacePhotos: vi.fn(),
  getBusinessPresets: vi.fn(),
  getTourismOverview: vi.fn(),
  getBusinessConcentration: vi.fn(),
  getDataQuality: vi.fn(),
  getCompetitors: vi.fn(),
  getRadiusAnalysis: vi.fn(),
  getRadiusPlaces: vi.fn(),
  compareOverlap: vi.fn(),
  getRadar: vi.fn(),
  getMarketPotential: vi.fn(),
  search: vi.fn(),
}));

const mapPropsSpy = vi.hoisted(() => ({
  lastPoisData: null as GeoJSONFeatureCollection<PoiProperties> | null,
  lastRadiusBufferData: null as GeoJSONFeatureCollection | null,
  lastRadiusCenter: null as { lat: number; lon: number } | null,
  lastRadiusPlaceGroup: null as string | null,
  lastRadiusPlacesData: null as GeoJSONFeatureCollection<object> | null,
  lastRadiusPickActive: undefined as boolean | undefined,
  lastTravelMode: undefined as 'radius' | 'walk' | 'motorbike' | undefined,
  lastWardStats: null as any,
  lastRadiusLoading: false,
  lastComparisonData: {} as Record<string, { result?: any; loading?: boolean; error?: string; paramsKey?: string }>,
}));

vi.mock('./services/api', () => ({ api: apiMocks }));
vi.mock('./components/LeftSidebar', () => ({
  LeftSidebar: ({
    onSelectWardCode,
    onResetFilters,
  }: {
    onSelectWardCode: (code: string) => void;
    onResetFilters: () => void;
  }) => (
    <>
      <button onClick={() => onSelectWardCode('19789')}>Select Ward A</button>
      <button onClick={() => onSelectWardCode('19753')}>Select Ward B</button>
      <button onClick={onResetFilters}>Reset all filters</button>
    </>
  ),
}));
vi.mock('./components/WeMapCanvas', () => ({
  WeMapCanvas: ({
    poisData,
    onPickRadiusCenter,
    radiusBufferData,
    radiusCenter,
    radiusPlaceGroup,
    radiusPlacesData,
    radiusPickActive,
    travelMode,
  }: {
    poisData?: GeoJSONFeatureCollection<PoiProperties> | null;
    onPickRadiusCenter: (lat: number, lon: number) => void;
    radiusBufferData: GeoJSONFeatureCollection | null;
    radiusCenter: { lat: number; lon: number } | null;
    radiusPlaceGroup?: string | null;
    radiusPlacesData?: GeoJSONFeatureCollection<object> | null;
    radiusPickActive?: boolean;
    travelMode?: 'radius' | 'walk' | 'motorbike';
  }) => {
    mapPropsSpy.lastPoisData = poisData ?? null;
    mapPropsSpy.lastRadiusBufferData = radiusBufferData;
    mapPropsSpy.lastRadiusCenter = radiusCenter;
    mapPropsSpy.lastRadiusPlaceGroup = radiusPlaceGroup ?? null;
    mapPropsSpy.lastRadiusPlacesData = radiusPlacesData ?? null;
    mapPropsSpy.lastRadiusPickActive = radiusPickActive;
    mapPropsSpy.lastTravelMode = travelMode;
    return (
      <>
        <button data-testid="map" onClick={() => onPickRadiusCenter(16.47, 107.59)}>Map</button>
        <button data-testid="map-alt" onClick={() => onPickRadiusCenter(16.48, 107.6)}>Map Alt</button>
      </>
    );
  },
}));
vi.mock('./components/RightAnalytics', () => ({
  RightAnalytics: ({
    radarPanel, onToggleRadar,
    wardStats,
    radiusLoading,
    comparisonSites,
    comparisonData,
    comparisonNotice,
    financeOverrides,
    potentialResult,
    onChangeAnalysisMode,
    onChangeBusinessType,
    onChangeRadiusM,
    onChangeTravelMode,
    onChangeTravelMinutes,
    onOpenSurveyStreetView,
    overlapData,
    onChangeFinanceOverrides,
    onChangePotentialWeight,
    onResetPotentialWeights,
    onStartSiteComparison,
    onAddCurrentRadiusToComparison,
    onRetryComparisonSite,
    onToggleRadiusPlaceGroup,
  }: {
    radarPanel: React.ReactNode; onToggleRadar: () => void;
    wardStats: any;
    radiusLoading: boolean;
    comparisonSites: Array<{ id: string; label: string; overrides?: { monthly_rent_million?: number } }>;
    comparisonData: Record<string, { result?: any; loading?: boolean; error?: string }>;
    comparisonNotice?: string | null;
    overlapData?: any;
    financeOverrides?: Record<string, number>;
    potentialResult?: any;
    onChangeAnalysisMode: (mode: 'potential' | 'radius' | 'competitors') => void;
    onChangeBusinessType: (businessType: string) => void;
    onChangeRadiusM: (radiusM: number) => void;
    onChangeTravelMode?: (mode: 'radius' | 'walk' | 'motorbike') => void;
    onChangeTravelMinutes?: (minutes: 5 | 10 | 15) => void;
    onOpenSurveyStreetView?: () => void;
    onChangeFinanceOverrides?: (overrides: Record<string, number>) => void;
    onChangePotentialWeight: (key: string, value: number) => void;
    onResetPotentialWeights?: () => void;
    onStartSiteComparison: () => void;
    onAddCurrentRadiusToComparison?: () => void;
    onRetryComparisonSite?: (id: string) => void;
    onToggleRadiusPlaceGroup?: (group: 'competitors' | 'accommodation' | 'food_beverage') => void;
  }) => {
    mapPropsSpy.lastWardStats = wardStats;
    mapPropsSpy.lastRadiusLoading = radiusLoading;
    mapPropsSpy.lastComparisonData = comparisonData;
    return (
      <>
        {radarPanel}
        <button onClick={onToggleRadar}>Single sector</button>
        <div data-testid="ward-stats">{wardStats?.ward_name || 'none'}</div>
        <div data-testid="radius-loading">{String(radiusLoading)}</div>
        <div data-testid="finance-overrides">{JSON.stringify(financeOverrides || {})}</div>
        <div data-testid="comparison-count">{String(comparisonSites.length)}</div>
        <div data-testid="comparison-overrides">{JSON.stringify(comparisonSites.map((s) => s.overrides ?? null))}</div>
        <div data-testid="overlap-assessment">{overlapData?.assessment || 'none'}</div>
        {comparisonNotice && <div data-testid="comparison-notice">{comparisonNotice}</div>}
        <div data-testid="potential-result-count">{String(potentialResult?.rankings?.length ?? 'null')}</div>
        <button onClick={() => onChangeAnalysisMode('potential')}>Open potential analysis</button>
        <button onClick={() => onChangeAnalysisMode('competitors')}>Open competitors analysis</button>
        <button onClick={() => onChangeAnalysisMode('radius')}>Open radius analysis</button>
        <button onClick={() => onChangeBusinessType('hotel')}>Switch to hotel</button>
        <button onClick={() => onChangeRadiusM(500)}>Radius 500</button>
        <button onClick={() => onChangeRadiusM(1000)}>Radius 1000</button>
        <button onClick={() => onChangeTravelMode?.('walk')}>Mode walk</button>
        <button onClick={() => onChangeTravelMinutes?.(15)}>Minutes 15</button>
        <button onClick={() => onOpenSurveyStreetView?.()}>Open survey Street View</button>
        <button onClick={() => onToggleRadiusPlaceGroup?.('competitors')}>Toggle competitors in radius</button>
        <button onClick={() => onToggleRadiusPlaceGroup?.('accommodation')}>Toggle accommodation in radius</button>
        <button onClick={() => onToggleRadiusPlaceGroup?.('food_beverage')}>Toggle food in radius</button>
        <button onClick={() => onChangeFinanceOverrides?.({ monthly_rent_million: 30 })}>
          Set finance override
        </button>
        <button onClick={() => onChangePotentialWeight('w_pop_density', 50)}>Custom weight</button>
        <button onClick={() => onResetPotentialWeights?.()}>Reset weights</button>
        <button onClick={onStartSiteComparison}>Start comparison</button>
        <button onClick={() => onAddCurrentRadiusToComparison?.()}>Add current to comparison</button>
        {comparisonSites.map((site) => (
          <button key={site.id} onClick={() => onRetryComparisonSite?.(site.id)}>
            Retry {site.label}
          </button>
        ))}
      </>
    );
  },
}));

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('App analysis loading', () => {
  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mapPropsSpy.lastPoisData = null;
    mapPropsSpy.lastRadiusBufferData = null;
    mapPropsSpy.lastRadiusCenter = null;
    mapPropsSpy.lastRadiusPlaceGroup = null;
    mapPropsSpy.lastRadiusPlacesData = null;
    mapPropsSpy.lastRadiusPickActive = undefined;
    mapPropsSpy.lastTravelMode = undefined;
    mapPropsSpy.lastWardStats = null;
    mapPropsSpy.lastRadiusLoading = false;
    mapPropsSpy.lastComparisonData = {};
    const emptyCollection = { type: 'FeatureCollection', features: [] };
    apiMocks.getProvince.mockResolvedValue(emptyCollection);
    apiMocks.getWards.mockResolvedValue(emptyCollection);
    apiMocks.getFilterOptions.mockResolvedValue({});
    apiMocks.getStatistics.mockResolvedValue({});
    apiMocks.getWardStatistics.mockResolvedValue({ ward_name: 'Phường Thuận Hóa' });
    apiMocks.getPopulation.mockResolvedValue({ items: [] });
    apiMocks.getPois.mockResolvedValue(emptyCollection);
    apiMocks.getCompanies.mockResolvedValue(emptyCollection);
    apiMocks.getPlacePhotos.mockResolvedValue({ place_id: '', has_verified_photo: false, photos: [] });
    apiMocks.getBusinessPresets.mockResolvedValue({
      presets: [
        {
          key: 'cafe',
          label: 'Quán cà phê & Trà sữa',
          default_weights: {
            pop_density: 0.3,
            poi_density: 0.25,
            low_competition: 0.2,
            road_access: 0.15,
            business_activity: 0.1,
          },
        },
        {
          key: 'hotel',
          label: 'Khách sạn & Lưu trú du lịch',
          default_weights: {
            pop_density: 0.15,
            poi_density: 0.35,
            low_competition: 0.15,
            road_access: 0.2,
            business_activity: 0.15,
          },
        },
      ],
    });
    apiMocks.getBusinessConcentration.mockResolvedValue({});
    apiMocks.getTourismOverview.mockResolvedValue({
      macro_2025: { year: 2025, total_visitors: 6300000 },
      scenario: { season: 'all', time_of_day: 'all' },
      kpis: { total_tourism_pois: 1200, food_beverage_count: 789, accommodation_count: 219, attraction_count: 194, total_population: 1432986 },
      assumptions_note: '',
      spending_breakdown: [],
      fb_segments: [],
      clusters: [],
      service_gaps: [],
      wards: [],
      landmarks_geojson: emptyCollection,
    });
    apiMocks.getDataQuality.mockResolvedValue({});
    apiMocks.getCompetitors.mockResolvedValue({});
    apiMocks.getRadiusAnalysis.mockResolvedValue({});
    apiMocks.getRadiusPlaces.mockResolvedValue({ type: 'FeatureCollection', features: [] });
    apiMocks.compareOverlap.mockResolvedValue({
      site_count: 2,
      travel_mode: 'radius',
      travel_minutes: null,
      net_area_km2: 5.5,
      sum_area_km2: 6.28,
      overlap_area_km2: 0.78,
      overlap_pct: 12.4,
      net_estimated_population: 82000,
      sum_estimated_population: 95000,
      overlap_estimated_population: 13000,
      pairs: [{ from_label: 'A', to_label: 'B', overlap_area_km2: 0.78, overlap_pct: 12.4 }],
      assessment: 'Độ trùng thấp',
    });
    apiMocks.getRadar.mockResolvedValue({ rows: [] });
    apiMocks.getMarketPotential.mockResolvedValue({ rankings: [] });
    apiMocks.search.mockResolvedValue({ query: '', total: 0, results: [] });
  });

  it('lands on investor market potential mode by default and lazily loads other modes', async () => {
    render(<App />);
    await waitFor(() => expect(apiMocks.getStatistics).toHaveBeenCalledOnce());
    expect(apiMocks.getRadar).toHaveBeenCalledOnce();
    expect(apiMocks.getMarketPotential).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Single sector' }));
    await waitFor(() => expect(apiMocks.getMarketPotential).toHaveBeenCalledOnce());

    expect(apiMocks.getBusinessPresets).toHaveBeenCalledOnce();
    expect(apiMocks.getCompetitors).not.toHaveBeenCalled();
    expect(apiMocks.getBusinessConcentration).not.toHaveBeenCalled();
    expect(apiMocks.getTourismOverview).not.toHaveBeenCalled();
    expect(apiMocks.getMarketPotential).toHaveBeenCalledWith({
      business_type: 'cafe',
      w_pop_density: 30,
      w_poi_density: 25,
      w_low_competition: 20,
      w_road_access: 15,
      w_business_activity: 10,
    });
  });

  it('toggles single-site radius place groups, sends travel parameters, and ignores stale group data', async () => {
    const oldGroup = createDeferred<GeoJSONFeatureCollection<object>>();
    const currentGroup = createDeferred<GeoJSONFeatureCollection<object>>();
    apiMocks.getRadiusPlaces
      .mockReturnValueOnce(oldGroup.promise)
      .mockReturnValueOnce(currentGroup.promise);

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open radius analysis' }));
    fireEvent.click(screen.getByTestId('map'));
    await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: 'Toggle competitors in radius' }));
    await waitFor(() => expect(apiMocks.getRadiusPlaces).toHaveBeenCalledTimes(1));
    expect(apiMocks.getRadiusPlaces.mock.calls[0].slice(0, 4)).toEqual([16.47, 107.59, 1000, 'competitors']);

    fireEvent.click(screen.getByRole('button', { name: 'Toggle accommodation in radius' }));
    await waitFor(() => expect(apiMocks.getRadiusPlaces).toHaveBeenCalledTimes(2));
    expect(apiMocks.getRadiusPlaces.mock.calls[1].slice(0, 4)).toEqual([16.47, 107.59, 1000, 'accommodation']);
    await act(async () => {
      oldGroup.resolve({
        type: 'FeatureCollection',
        features: [{ type: 'Feature', properties: { id: 'stale' }, geometry: null }],
      });
      currentGroup.resolve({ type: 'FeatureCollection', features: [] });
    });
    await waitFor(() => expect(mapPropsSpy.lastRadiusPlacesData?.features).toHaveLength(0));

    fireEvent.click(screen.getByRole('button', { name: 'Mode walk' }));
    await waitFor(() => expect(mapPropsSpy.lastRadiusPlaceGroup).toBeNull());
    expect(mapPropsSpy.lastRadiusPlacesData).toBeNull();
    expect(apiMocks.getRadiusPlaces).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: 'Toggle competitors in radius' }));
    await waitFor(() => expect(apiMocks.getRadiusPlaces).toHaveBeenCalledTimes(3));
    expect(apiMocks.getRadiusPlaces.mock.calls[2][6]).toBe('walk');
    expect(apiMocks.getRadiusPlaces.mock.calls[2][7]).toBe(10);
    fireEvent.click(screen.getByRole('button', { name: 'Toggle competitors in radius' }));
    await waitFor(() => expect(mapPropsSpy.lastRadiusPlaceGroup).toBeNull());
    expect(mapPropsSpy.lastRadiusPlacesData).toBeNull();
  });

  it('applies delayed backend presets even if business type changed while the preset request was pending', async () => {
    const delayedPresets = createDeferred<{ presets: any[] }>();
    apiMocks.getBusinessPresets.mockReturnValueOnce(delayedPresets.promise);

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Single sector' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open potential analysis' }));
    fireEvent.click(screen.getByRole('button', { name: 'Switch to hotel' }));

    await act(async () => {
      delayedPresets.resolve({
        presets: [
          {
            key: 'hotel',
            label: 'Khách sạn',
            default_weights: {
              pop_density: 0.1,
              poi_density: 0.4,
              low_competition: 0.15,
              road_access: 0.2,
              business_activity: 0.15,
            },
          },
        ],
      });
    });

    await waitFor(() =>
      expect(apiMocks.getMarketPotential).toHaveBeenLastCalledWith({
        business_type: 'hotel',
        w_pop_density: 10,
        w_poi_density: 40,
        w_low_competition: 15,
        w_road_access: 20,
        w_business_activity: 15,
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Custom weight' }));
    await waitFor(() =>
      expect(apiMocks.getMarketPotential).toHaveBeenLastCalledWith({
        business_type: 'hotel',
        w_pop_density: 50,
        w_poi_density: 40,
        w_low_competition: 15,
        w_road_access: 20,
        w_business_activity: 15,
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reset weights' }));
    await waitFor(() =>
      expect(apiMocks.getMarketPotential).toHaveBeenLastCalledWith({
        business_type: 'hotel',
        w_pop_density: 10,
        w_poi_density: 40,
        w_low_competition: 15,
        w_road_access: 20,
        w_business_activity: 15,
      }),
    );
  });

  it('ignores obsolete comparison rejections across repeated radius switches (1000 -> 500 -> 1000) and supports per-site retry', async () => {
    const first1000 = createDeferred<any>();
    const middle500 = createDeferred<any>();
    const second1000 = createDeferred<any>();
    const retry1000 = createDeferred<any>();

    apiMocks.getRadiusAnalysis
      .mockReturnValueOnce(first1000.promise)
      .mockReturnValueOnce(middle500.promise)
      .mockReturnValueOnce(second1000.promise)
      .mockReturnValueOnce(retry1000.promise);

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start comparison' }));

    fireEvent.click(screen.getByTestId('map'));
    await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Radius 500' }));
    await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByRole('button', { name: 'Radius 1000' }));
    await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(3));

    await act(async () => {
      second1000.resolve({ estimated_population: 65000, competitor_count: 20, poi_count: 150 });
    });
    await waitFor(() =>
      expect(mapPropsSpy.lastComparisonData['site-0']?.result?.estimated_population).toBe(65000),
    );

    // Late rejection from the obsolete first 1000m request must NOT overwrite the newer 1000m result
    await act(async () => {
      first1000.reject(new Error('Obsolete network failure'));
    });
    expect(mapPropsSpy.lastComparisonData['site-0']?.result?.estimated_population).toBe(65000);
    expect(mapPropsSpy.lastComparisonData['site-0']?.error).toBeUndefined();

    // Explicit per-site retry triggers a fresh fetch
    fireEvent.click(screen.getByRole('button', { name: 'Retry A' }));
    await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(4));
    await act(async () => {
      retry1000.resolve({ estimated_population: 70000, competitor_count: 22, poi_count: 160 });
    });
    await waitFor(() =>
      expect(mapPropsSpy.lastComparisonData['site-0']?.result?.estimated_population).toBe(70000),
    );
  });

  it('keeps the map interactive under the mobile analysis sheet and passes comparison buffers to the map', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    apiMocks.getRadiusAnalysis.mockResolvedValue({
      estimated_population: 50000,
      competitor_count: 10,
      poi_count: 100,
      buffer_geojson: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { radius_m: 1000, area_km2: 3.14 },
            geometry: { type: 'Polygon', coordinates: [[[107.58, 16.46], [107.6, 16.46], [107.6, 16.48], [107.58, 16.46]]] },
          },
        ],
      },
    });
    render(<App />);

    expect(screen.getByTitle('Ẩn bảng phân tích')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Start comparison' }));

    expect(screen.queryByRole('button', { name: 'Đóng bảng bên' })).toBeNull();
    fireEvent.click(screen.getByTestId('map'));
    fireEvent.click(screen.getByTestId('map-alt'));

    await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(2));
    expect(apiMocks.getRadiusAnalysis).toHaveBeenNthCalledWith(1, 16.47, 107.59, 1000, 'cafe', expect.any(AbortSignal));
    expect(apiMocks.getRadiusAnalysis).toHaveBeenNthCalledWith(2, 16.48, 107.6, 1000, 'cafe', expect.any(AbortSignal));

    await waitFor(() => expect(mapPropsSpy.lastRadiusBufferData?.features).toHaveLength(2));
    expect(mapPropsSpy.lastRadiusBufferData?.features.map((f) => f.properties.site_label)).toEqual(['A', 'B']);

    // Closing the analysis panel hides both buffer and picking mode consistently
    fireEvent.click(screen.getByTitle('Ẩn bảng phân tích'));
    expect(mapPropsSpy.lastRadiusBufferData).toBeNull();
    expect(mapPropsSpy.lastRadiusPickActive).toBe(false);
  });

  it('prevents duplicate coordinates in site comparison mode and shows a duplicate notice', async () => {
    apiMocks.getRadiusAnalysis.mockResolvedValue({
      estimated_population: 50000,
      competitor_count: 10,
      poi_count: 100,
    });

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start comparison' }));

    fireEvent.click(screen.getByTestId('map'));
    await waitFor(() => expect(screen.getByTestId('comparison-count').textContent).toBe('1'));
    expect(screen.queryByTestId('comparison-notice')).toBeNull();

    // Clicking the same map coordinate again must NOT append a second site
    fireEvent.click(screen.getByTestId('map'));
    expect(screen.getByTestId('comparison-count').textContent).toBe('1');
    expect(screen.getByTestId('comparison-notice').textContent).toBe('Vị trí này đã có trong so sánh (Điểm A)');
    expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(1);

    // Clicking a distinct coordinate appends Point B and clears the notice
    fireEvent.click(screen.getByTestId('map-alt'));
    await waitFor(() => expect(screen.getByTestId('comparison-count').textContent).toBe('2'));
    expect(screen.queryByTestId('comparison-notice')).toBeNull();
  });

  it('clears stale ward stats on error, preserves ward error across unrelated successes, and resets radiusLoading during pending fetch', async () => {
    apiMocks.getWardStatistics
      .mockResolvedValueOnce({ ward_name: 'Phường Thuận Hóa' })
      .mockRejectedValueOnce(new Error('Ward B unavailable'));

    const pendingRadius = createDeferred<any>();
    apiMocks.getRadiusAnalysis.mockReturnValueOnce(pendingRadius.promise);

    render(<App />);
    fireEvent.click(screen.getByTitle('Mở lớp bản đồ & bộ lọc'));

    fireEvent.click(await screen.findByRole('button', { name: 'Select Ward A' }));
    await waitFor(() => expect(screen.getByTestId('ward-stats').textContent).toBe('Phường Thuận Hóa'));

    fireEvent.click(screen.getByRole('button', { name: 'Select Ward B' }));
    await waitFor(() => expect(screen.getByText(/Ward B unavailable/)).toBeTruthy());
    expect(screen.getByTestId('ward-stats').textContent).toBe('none');

    // Unrelated successful competitor request must NOT clear the ward error banner
    fireEvent.click(screen.getByRole('button', { name: 'Open competitors analysis' }));
    await waitFor(() => expect(apiMocks.getCompetitors).toHaveBeenCalled());
    expect(screen.getByText(/Ward B unavailable/)).toBeTruthy();

    // Start pending radius fetch then switch mode -> radiusLoading must return to false
    fireEvent.click(screen.getByRole('button', { name: 'Open radius analysis' }));
    fireEvent.click(screen.getByTestId('map'));
    await waitFor(() => expect(screen.getByTestId('radius-loading').textContent).toBe('true'));

    fireEvent.click(screen.getByRole('button', { name: 'Open competitors analysis' }));
    expect(screen.getByTestId('radius-loading').textContent).toBe('false');
  });

  it('preserves a surveyed single point as Point A when entering comparison and keeps comparison sites when resetting filters', async () => {
    apiMocks.getRadiusAnalysis.mockResolvedValue({
      estimated_population: 52000,
      competitor_count: 14,
      poi_count: 120,
    });

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open radius analysis' }));
    fireEvent.click(screen.getByTestId('map'));
    await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(1));

    // Entering comparison reuses the surveyed point as Point A without redundant refetch
    fireEvent.click(screen.getByRole('button', { name: 'Start comparison' }));
    expect(screen.getByRole('button', { name: 'Retry A' })).toBeTruthy();
    expect(mapPropsSpy.lastComparisonData['site-0']?.result?.estimated_population).toBe(52000);
    expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(1);

    // Resetting ward/POI filters must NOT wipe active comparison sites
    fireEvent.click(screen.getByTitle('Mở lớp bản đồ & bộ lọc'));
    fireEvent.click(await screen.findByRole('button', { name: 'Reset all filters' }));
    expect(screen.getByRole('button', { name: 'Retry A' })).toBeTruthy();

    // Returning to single-site survey, picking a new coordinate, and adding it to existing comparison appends Point B
    fireEvent.click(screen.getByRole('button', { name: 'Open radius analysis' }));
    fireEvent.click(screen.getByTestId('map-alt'));
    await waitFor(() =>
      expect(apiMocks.getRadiusAnalysis).toHaveBeenLastCalledWith(
        16.48,
        107.6,
        1000,
        'cafe',
        expect.any(AbortSignal),
      ),
    );
    const callsBeforeAdd = apiMocks.getRadiusAnalysis.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Add current to comparison' }));
    expect(screen.getByRole('button', { name: 'Retry A' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry B' })).toBeTruthy();
    expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(callsBeforeAdd);
  });

  it('shows only the sourced city total and local map counts', () => {
    render(<TourismPanel loading={false} selectedWardCode="" onSelectWard={vi.fn()} data={{
      kpis: { total_tourism_pois: 9, food_beverage_count: 3, attraction_count: 2, accommodation_count: 4 },
      wards: [{ ward_code: '19789', ward_name: 'Phường Thuận Hóa', food_count: 3, accommodation_count: 4,
        attraction_count: 2, tourism_poi_count: 9, poi_index: 100 }],
      fb_segments: [], landmarks_geojson: { type: 'FeatureCollection', features: [] },
    }}/>);
    expect(screen.getByRole('link').getAttribute('href')).toContain('hue.gov.vn');
    expect(screen.getAllByText('Thuận Hóa').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/tr\/khách/)).toBeNull();
  });

  it('persists finance overrides across right panel toggle, carries them into comparison, and preserves saved rent on business type change', async () => {
    apiMocks.getMarketPotential
      .mockResolvedValueOnce({ rankings: [{ ward_code: '19789', ward_name: 'Phường Thuận Hóa' }] })
      .mockImplementation(() => new Promise(() => {}));
    apiMocks.getRadiusAnalysis.mockResolvedValue({
      estimated_population: 60000,
      competitor_count: 15,
      poi_count: 140,
    });

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Single sector' }));
    await waitFor(() => expect(screen.getByTestId('potential-result-count').textContent).toBe('1'));

    fireEvent.click(screen.getByRole('button', { name: 'Open radius analysis' }));
    fireEvent.click(screen.getByTestId('map'));
    await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(1));

    // Edit financial overrides and verify persistence across closing/reopening the right panel
    fireEvent.click(screen.getByRole('button', { name: 'Set finance override' }));
    expect(screen.getByTestId('finance-overrides').textContent).toBe(
      JSON.stringify({ monthly_rent_million: 30 }),
    );
    fireEvent.click(screen.getByTitle('Ẩn bảng phân tích'));
    fireEvent.click(screen.getByTitle('Hiện bảng phân tích'));
    expect(screen.getByTestId('finance-overrides').textContent).toBe(
      JSON.stringify({ monthly_rent_million: 30 }),
    );
    await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByTestId('radius-loading').textContent).toBe('false'));

    // Add current surveyed point to comparison -> reuses GIS counts
    fireEvent.click(screen.getByRole('button', { name: 'Add current to comparison' }));
    expect(mapPropsSpy.lastComparisonData['site-0']?.result?.estimated_population).toBe(60000);
    // A fresh radius request must not transmit the user's rent.
    fireEvent.click(screen.getByRole('button', { name: 'Radius 500' }));
    await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(3));
    expect(apiMocks.getRadiusAnalysis).toHaveBeenLastCalledWith(
      16.47,
      107.59,
      500,
      'cafe',
      expect.any(AbortSignal),
    );

    // Switching business type clears stale potentialResult while preserving saved rent overrides
    fireEvent.click(screen.getByRole('button', { name: 'Switch to hotel' }));
    expect(screen.getByTestId('finance-overrides').textContent).toBe(
      JSON.stringify({ monthly_rent_million: 30 }),
    );
    expect(screen.getByTestId('comparison-overrides').textContent).toBe(
      JSON.stringify([{ monthly_rent_million: 30 }]),
    );
    expect(screen.getByTestId('potential-result-count').textContent).toBe('null');
  });

  it('does not show stuck loading state when dismissing search during debounce window', async () => {
    vi.useFakeTimers();
    try {
      apiMocks.search.mockResolvedValue({
        query: 'Thuan',
        total: 1,
        results: [
          {
            type: 'ward',
            id: '19789',
            name: 'Phường Thuận Hóa',
            subtitle: 'Thành phố Huế',
            ward_code: '19789',
            ward_name: 'Phường Thuận Hóa',
            lon: 107.59,
            lat: 16.47,
          },
        ],
      });

      render(<App />);
      const input = screen.getByLabelText('Tìm địa điểm');

      // (1) Complete search returning results
      fireEvent.change(input, { target: { value: 'Thuan' } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(250);
      });
      expect(apiMocks.search).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Phường Thuận Hóa')).toBeTruthy();

      // (2) Enter new query and dismiss via Escape within 240ms
      fireEvent.change(input, { target: { value: 'Phu Xuan' } });
      fireEvent.keyDown(document, { key: 'Escape' });

      // (3) Advance timers past 240ms — cancelled debounced search must not fire
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      expect(apiMocks.search).toHaveBeenCalledTimes(1);

      // (4) Refocus search input -> 'Đang tìm...' and stale result must NOT be shown
      fireEvent.focus(input);
      expect(screen.queryByText('Đang tìm...')).toBeNull();
      expect(screen.queryByText('Phường Thuận Hóa')).toBeNull();

      // Also verify outside-click dismissal within 240ms
      fireEvent.change(input, { target: { value: 'Kim Long' } });
      fireEvent.mouseDown(document.body);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      expect(apiMocks.search).toHaveBeenCalledTimes(1);
      fireEvent.focus(input);
      expect(screen.queryByText('Đang tìm...')).toBeNull();
      expect(screen.queryByText('Phường Thuận Hóa')).toBeNull();

      // Also verify blur dismissal within 240ms
      fireEvent.change(input, { target: { value: 'Huong Thuy' } });
      fireEvent.blur(input);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      expect(apiMocks.search).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('Đang tìm...')).toBeNull();
      expect(screen.queryByText('Phường Thuận Hóa')).toBeNull();
      expect(screen.queryByText(/Không tìm thấy kết quả/)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('triggers a new search after selecting a result whose name exactly matches the query', async () => {
    vi.useFakeTimers();
    try {
      apiMocks.search
        .mockResolvedValueOnce({
          query: 'Alpha',
          total: 1,
          results: [
            {
              type: 'poi',
              id: 'alpha-1',
              name: 'Alpha',
              subtitle: 'Thành phố Huế',
              ward_code: '19789',
              ward_name: 'Phường Thuận Hóa',
              lon: 107.59,
              lat: 16.47,
            },
          ],
        })
        .mockResolvedValueOnce({
          query: 'Delta',
          total: 1,
          results: [
            {
              type: 'poi',
              id: 'delta-1',
              name: 'Delta',
              subtitle: 'Thành phố Huế',
              ward_code: '19789',
              ward_name: 'Phường Thuận Hóa',
              lon: 107.6,
              lat: 16.48,
            },
          ],
        });

      render(<App />);
      const input = screen.getByLabelText('Tìm địa điểm');

      fireEvent.change(input, { target: { value: 'Alpha' } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(250);
      });
      expect(apiMocks.search).toHaveBeenCalledTimes(1);
      expect(apiMocks.search).toHaveBeenNthCalledWith(1, 'Alpha');

      fireEvent.click(screen.getByRole('button', { name: /Alpha/ }));

      fireEvent.change(input, { target: { value: 'Delta' } });
      expect(within(screen.getByRole('banner')).queryByText('Alpha')).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(250);
      });
      expect(apiMocks.search).toHaveBeenCalledTimes(2);
      expect(apiMocks.search).toHaveBeenNthCalledWith(2, 'Delta');
      expect(within(screen.getByRole('banner')).queryByText('Alpha')).toBeNull();
      expect(screen.getByText('Delta')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('forwards walk travel mode and minutes, calls compareOverlap when sites are ready, and opens Street View card from survey point', async () => {
    apiMocks.getRadiusAnalysis.mockResolvedValue({
      center_ward_name: 'Phường Thuận Hóa',
      estimated_population: 42000,
      competitor_count: 8,
      poi_count: 90,
      company_count: 15,
      area_km2: 1.4,
      road_context: {
        nearest_road_name: 'Đường Hùng Vương',
        road_class: 'primary',
        road_class_vi: 'Đường chính',
        oneway: true,
        distance_m: 18,
      },
      location_dna: ['Trung tâm đông dân', 'Gần trục du lịch'],
    });

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open radius analysis' }));
    fireEvent.click(screen.getByTestId('map'));
    await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Mode walk' }));
    fireEvent.click(screen.getByRole('button', { name: 'Minutes 15' }));
    await waitFor(() =>
      expect(apiMocks.getRadiusAnalysis).toHaveBeenLastCalledWith(
        16.47,
        107.59,
        1000,
        'cafe',
        expect.any(AbortSignal),
        undefined,
        'walk',
        15,
      ),
    );
    expect(mapPropsSpy.lastTravelMode).toBe('walk');

    fireEvent.click(screen.getByRole('button', { name: 'Open survey Street View' }));
    expect(await screen.findByText('Đường Hùng Vương')).toBeTruthy();

    // Entering comparison mode closes the open survey Street View card (H5)
    fireEvent.click(screen.getByRole('button', { name: 'Start comparison' }));
    await waitFor(() => expect(screen.queryByText('Đường Hùng Vương')).toBeNull());
    fireEvent.click(screen.getByTestId('map-alt'));
    await waitFor(() => expect(apiMocks.compareOverlap).toHaveBeenCalledTimes(1));
    expect(apiMocks.compareOverlap).toHaveBeenCalledWith(
      {
        sites: [
          { label: 'A', lat: 16.47, lon: 107.59 },
          { label: 'B', lat: 16.48, lon: 107.6 },
        ],
        radius_m: 1000,
        travel_mode: 'walk',
        travel_minutes: 15,
      },
      expect.any(AbortSignal),
    );
    await waitFor(() => expect(screen.getByTestId('overlap-assessment').textContent).toBe('Độ trùng thấp'));
  });

  it('closes survey Street View card on new pin and refreshes its note/category when radiusResult updates on the same pin (H5)', async () => {
    const first = createDeferred<any>();
    const updated = createDeferred<any>();
    apiMocks.getRadiusAnalysis
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(updated.promise);

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open radius analysis' }));
    fireEvent.click(screen.getByTestId('map'));
    await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(1));

    await act(async () => {
      first.resolve({
        center_ward_name: 'Phường Thuận Hóa',
        estimated_population: 40000,
        competitor_count: 5,
        poi_count: 80,
        company_count: 10,
        area_km2: 3.14,
        road_context: {
          nearest_road_name: 'Đường Hùng Vương',
          road_class: 'primary',
          road_class_vi: 'Đường chính',
          oneway: false,
          distance_m: 10,
        },
        location_dna: ['Bán kính cũ'],
      });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Open survey Street View' }));
    expect(await screen.findByText('Bán kính cũ')).toBeTruthy();
    expect(screen.getByText('Đường chính')).toBeTruthy();

    // Changing travel mode on the same pin refreshes note & categoryLabel when new result arrives
    fireEvent.click(screen.getByRole('button', { name: 'Mode walk' }));
    await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(2));

    await act(async () => {
      updated.resolve({
        center_ward_name: 'Phường Thuận Hóa',
        estimated_population: 25000,
        competitor_count: 3,
        poi_count: 50,
        company_count: 8,
        area_km2: 1.2,
        road_context: {
          nearest_road_name: 'Đường Hùng Vương',
          road_class: 'residential',
          road_class_vi: 'Đường dân sinh',
          oneway: false,
          distance_m: 8,
        },
        location_dna: ['Vùng đi bộ mới'],
      });
    });

    await waitFor(() => expect(screen.getByText('Vùng đi bộ mới')).toBeTruthy());
    expect(screen.getByText('Đường dân sinh')).toBeTruthy();
    expect(screen.queryByText('Bán kính cũ')).toBeNull();

    // Picking a new survey pin closes the old survey Street View card
    fireEvent.click(screen.getByTestId('map-alt'));
    await waitFor(() => expect(screen.queryByText('Vùng đi bộ mới')).toBeNull());
  });

  it('strips stale Street View metadata while pending and clears the card on failed refresh for mode, minutes, radius, and business changes (H-R2-2)', async () => {
    const cases: Array<{ name: string; buttonName: string; preWalk?: boolean }> = [
      { name: 'Mode walk', buttonName: 'Mode walk' },
      { name: 'Minutes 15', buttonName: 'Minutes 15', preWalk: true },
      { name: 'Radius 500', buttonName: 'Radius 500' },
      { name: 'Switch to hotel', buttonName: 'Switch to hotel' },
    ];

    const initialPayload = {
      center_ward_name: 'Phường Thuận Hóa',
      estimated_population: 40000,
      competitor_count: 5,
      poi_count: 80,
      company_count: 10,
      area_km2: 3.14,
      road_context: {
        nearest_road_name: 'Đường Hùng Vương',
        road_class: 'primary',
        road_class_vi: 'Đường chính',
        oneway: false,
        distance_m: 10,
      },
      location_dna: ['Bán kính cũ'],
    };

    for (const tc of cases) {
      const first = createDeferred<any>();
      const refresh = createDeferred<any>();
      apiMocks.getRadiusAnalysis.mockReset();

      if (tc.preWalk) {
        const preWalkDeferred = createDeferred<any>();
        apiMocks.getRadiusAnalysis
          .mockReturnValueOnce(first.promise)
          .mockReturnValueOnce(preWalkDeferred.promise)
          .mockReturnValueOnce(refresh.promise);

        const { unmount } = render(<App />);
        fireEvent.click(await screen.findByRole('button', { name: 'Open radius analysis' }));
        fireEvent.click(screen.getByTestId('map'));
        await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(1));
        await act(async () => {
          first.resolve(initialPayload);
        });

        fireEvent.click(screen.getByRole('button', { name: 'Mode walk' }));
        await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(2));
        await act(async () => {
          preWalkDeferred.resolve(initialPayload);
        });

        fireEvent.click(screen.getByRole('button', { name: 'Open survey Street View' }));
        expect(await screen.findByText('Bán kính cũ')).toBeTruthy();
        expect(screen.getByText('Đường chính')).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: tc.buttonName }));
        await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(3));

        await waitFor(() => expect(screen.getByText('Đang cập nhật...')).toBeTruthy());
        expect(screen.queryByText('Bán kính cũ')).toBeNull();
        expect(screen.queryByText('Đường chính')).toBeNull();
        expect(screen.queryByText('Phường Thuận Hóa')).toBeNull();

        await act(async () => {
          refresh.reject(new Error('Network error'));
        });

        await waitFor(() => expect(screen.queryByText('Đang cập nhật...')).toBeNull());
        expect(screen.queryByText('Bán kính cũ')).toBeNull();
        expect(screen.queryByText('Đường chính')).toBeNull();
        expect(screen.queryByText('Điểm khảo sát')).toBeNull();
        unmount();
      } else {
        apiMocks.getRadiusAnalysis
          .mockReturnValueOnce(first.promise)
          .mockReturnValueOnce(refresh.promise);

        const { unmount } = render(<App />);
        fireEvent.click(await screen.findByRole('button', { name: 'Open radius analysis' }));
        fireEvent.click(screen.getByTestId('map'));
        await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(1));
        await act(async () => {
          first.resolve(initialPayload);
        });

        fireEvent.click(screen.getByRole('button', { name: 'Open survey Street View' }));
        expect(await screen.findByText('Bán kính cũ')).toBeTruthy();
        expect(screen.getByText('Đường chính')).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: tc.buttonName }));
        await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(2));

        await waitFor(() => expect(screen.getByText('Đang cập nhật...')).toBeTruthy());
        expect(screen.queryByText('Bán kính cũ')).toBeNull();
        expect(screen.queryByText('Đường chính')).toBeNull();
        expect(screen.queryByText('Phường Thuận Hóa')).toBeNull();

        await act(async () => {
          refresh.reject(new Error('Network error'));
        });

        await waitFor(() => expect(screen.queryByText('Đang cập nhật...')).toBeNull());
        expect(screen.queryByText('Bán kính cũ')).toBeNull();
        expect(screen.queryByText('Đường chính')).toBeNull();
        expect(screen.queryByText('Điểm khảo sát')).toBeNull();
        unmount();
      }
    }
  });

  it('does not trigger a premature compareOverlap request when switching travelMode in comparison mode (L2)', async () => {
    const walkSiteA = createDeferred<any>();
    const walkSiteB = createDeferred<any>();
    apiMocks.getRadiusAnalysis
      .mockResolvedValueOnce({ estimated_population: 50000, competitor_count: 10, poi_count: 100 })
      .mockResolvedValueOnce({ estimated_population: 48000, competitor_count: 9, poi_count: 90 })
      .mockReturnValueOnce(walkSiteA.promise)
      .mockReturnValueOnce(walkSiteB.promise);

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start comparison' }));
    fireEvent.click(screen.getByTestId('map'));
    fireEvent.click(screen.getByTestId('map-alt'));

    await waitFor(() => expect(apiMocks.compareOverlap).toHaveBeenCalledTimes(1));
    expect(apiMocks.compareOverlap).toHaveBeenLastCalledWith(
      expect.objectContaining({ travel_mode: 'radius' }),
      expect.any(AbortSignal),
    );

    // Switching travelMode to walk while both walk site requests are still pending must NOT call compareOverlap prematurely
    fireEvent.click(screen.getByRole('button', { name: 'Mode walk' }));
    await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(4));
    expect(apiMocks.compareOverlap).toHaveBeenCalledTimes(1);

    await act(async () => {
      walkSiteA.resolve({ estimated_population: 30000, competitor_count: 4, poi_count: 60 });
    });
    expect(apiMocks.compareOverlap).toHaveBeenCalledTimes(1);

    await act(async () => {
      walkSiteB.resolve({ estimated_population: 28000, competitor_count: 3, poi_count: 55 });
    });
    await waitFor(() => expect(apiMocks.compareOverlap).toHaveBeenCalledTimes(2));
    expect(apiMocks.compareOverlap).toHaveBeenLastCalledWith(
      expect.objectContaining({ travel_mode: 'walk', travel_minutes: 10 }),
      expect.any(AbortSignal),
    );
  });

  it('opens PlaceDetailsCard immediately with venue and locality in Google Maps search when selecting a POI search result', async () => {
    apiMocks.search.mockResolvedValueOnce({
      query: 'Bánh Ép',
      total: 1,
      results: [
        {
          type: 'poi',
          id: 'poi-trang-1',
          source: 'Overture Maps Places · Meta',
          name: 'Bánh Ép Trang - Đặc Sản Huế',
          subtitle: 'Tên gọi khác: Trang • Nhà hàng, quán ăn, cà phê • Phường Thuận Hóa',
          ward_code: '19789',
          ward_name: 'Phường Thuận Hóa',
          lat: 16.460109,
          lon: 107.602406,
        },
      ],
    });

    render(<App />);
    const input = screen.getByLabelText('Tìm địa điểm');
    fireEvent.change(input, { target: { value: 'Bánh Ép' } });

    const option = await screen.findByRole('button', { name: /Bánh Ép Trang - Đặc Sản Huế/ });
    fireEvent.click(option);

    expect(await screen.findByRole('region', { name: 'Thông tin Bánh Ép Trang - Đặc Sản Huế' })).toBeTruthy();
    const categoryBadge = screen.getByText('Nhà hàng, quán ăn, cà phê');
    expect(categoryBadge.textContent).toBe('Nhà hàng, quán ăn, cà phê');
    expect(screen.getByText('Overture Maps Places · Meta')).toBeTruthy();
    expect(categoryBadge.textContent).not.toContain('Phường Thuận Hóa');
    expect(screen.queryByText(/Nhà hàng, quán ăn, cà phê.*Phường Thuận Hóa/)).toBeNull();
    expect(screen.getByText(/16\.46011, 107\.60241/)).toBeTruthy();
    const gmapsLink = screen.getByRole('link', { name: /Google Maps/ });
    expect(decodeURIComponent(gmapsLink.getAttribute('href') || '')).toContain(
      'Bánh Ép Trang - Đặc Sản Huế, Phường Thuận Hóa, Huế, Vietnam',
    );
  });

  it('fetches and merges all pages when getPois returns total_pages > 1', async () => {
    const makePoi = (id: string, name: string) => ({
      type: 'Feature' as const,
      id,
      properties: {
        id,
        osm_id: null,
        osm_type: 'overture',
        name,
        category: 'cafe',
        category_vi: 'Cà phê',
        subcategory: '',
        address: '',
        phone: '',
        website: '',
        opening_hours: '',
        lon: 107.59,
        lat: 16.47,
        ward_code: '19789',
        ward_name: 'Phường Thuận Hóa',
        source: 'Overture Maps',
      },
      geometry: { type: 'Point' as const, coordinates: [107.59, 16.47] as [number, number] },
    });

    apiMocks.getPois.mockImplementation(async (params?: { page?: number }) => {
      if (params?.page === 2) {
        return {
          type: 'FeatureCollection',
          features: [makePoi('poi-2', 'Quán Trang 2')],
          meta: { total: 2, page: 2, page_size: 15000, total_pages: 2, returned: 1 },
        };
      }
      return {
        type: 'FeatureCollection',
        features: [makePoi('poi-1', 'Quán Trang 1')],
        meta: { total: 2, page: 1, page_size: 15000, total_pages: 2, returned: 1 },
      };
    });

    render(<App />);
    await waitFor(() => expect(mapPropsSpy.lastPoisData?.features).toHaveLength(2));
    expect(apiMocks.getPois).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ page: 1, page_size: 15000 }),
    );
    expect(apiMocks.getPois).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ page: 2, page_size: 15000 }),
    );
    expect(mapPropsSpy.lastPoisData?.features.map((f) => f.properties.id)).toEqual(['poi-1', 'poi-2']);
    expect(mapPropsSpy.lastPoisData?.meta).toEqual({total:2, returned:2});
  });

  it('removes old POIs while a new filter loads and keeps the map empty if a later page fails', async () => {
    const next = createDeferred<unknown>();
    apiMocks.getPois.mockResolvedValueOnce({ type: 'FeatureCollection', features: [{ properties: { id: 'old' } }] })
      .mockResolvedValueOnce({ type: 'FeatureCollection', features: [{ properties: { id: 'partial' } }], meta: { total: 2, total_pages: 2 } })
      .mockReturnValueOnce(next.promise);
    render(<App />);
    await waitFor(() => expect(mapPropsSpy.lastPoisData?.features[0].properties.id).toBe('old'));
    fireEvent.click(screen.getByTitle('Mở lớp bản đồ & bộ lọc'));
    fireEvent.click(await screen.findByRole('button', { name: 'Select Ward B' }));
    await waitFor(() => expect(apiMocks.getPois).toHaveBeenCalledTimes(3));
    expect(mapPropsSpy.lastPoisData).toBeNull();
    await act(async () => next.reject(new Error('Page 2 failed')));
    expect(await screen.findByText(/Page 2 failed/)).toBeTruthy();
    expect(mapPropsSpy.lastPoisData).toBeNull();
  });

  it('ignores a late POI page when a newer filter has already completed', async () => {
    const next = createDeferred<unknown>();
    const page = (id: string, total: number) => ({
      type:'FeatureCollection', features:[{properties:{id}}], meta: { total, total_pages: total },
    });
    apiMocks.getPois.mockResolvedValueOnce(page('old',2))
      .mockReturnValueOnce(next.promise).mockResolvedValueOnce(page('new',1));
    render(<App />);
    await waitFor(() => expect(apiMocks.getPois).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByTitle('Mở lớp bản đồ & bộ lọc'));
    fireEvent.click(await screen.findByRole('button', { name: 'Select Ward B' }));
    await waitFor(() => expect(mapPropsSpy.lastPoisData?.features[0].properties.id).toBe('new'));
    await act(async () => next.resolve(page('old-2',2)));
    expect(mapPropsSpy.lastPoisData?.features.map(f => f.properties.id)).toEqual(['new']);
    expect(screen.queryByText(/Không thể tải dữ liệu POI/)).toBeNull();
  });
});

describe('RightAnalytics investor intelligence', () => {
  it('renders road context, location DNA, synergy anchors, residents per competitor, and triggers Street View callback', async () => {
    const { RightAnalytics } = await vi.importActual<typeof import('./components/RightAnalytics')>(
      './components/RightAnalytics',
    );
    const onOpenSurveyStreetView = vi.fn();
    const onChangeTravelMode = vi.fn();
    const onChangeTravelMinutes = vi.fn();
    const toggleSurveyGroup = vi.fn();

    render(
      <RightAnalytics
        premises={{}}
        onChangePremises={vi.fn()}
        atCentroid={false}
        radarPanel={null}
        onToggleRadar={vi.fn()}
        suggestions={{ topThreeRankings: [] }}
        activeTab="analysis"
        onChangeTab={vi.fn()}
        analysisMode="radius"
        onChangeAnalysisMode={vi.fn()}
        provinceStats={null}
        wardStats={null}
        selectedWardCode=""
        onClearSelectedWard={vi.fn()}
        onSelectWardFromTable={vi.fn()}
        businessType="cafe"
        onChangeBusinessType={vi.fn()}
        competitorData={null}
        radiusM={1000}
        onChangeRadiusM={vi.fn()}
        travelMode="walk"
        travelMinutes={15}
        onChangeTravelMode={onChangeTravelMode}
        onChangeTravelMinutes={onChangeTravelMinutes}
        onOpenSurveyStreetView={onOpenSurveyStreetView}
        onToggleRadiusPlaceGroup={toggleSurveyGroup}
        radiusPlaceGroup="accommodation"
        radiusResult={{
          center: { lat: 16.47, lon: 107.59 },
          center_ward_code: '19789',
          center_ward_name: 'Phường Thuận Hóa',
          radius_m: 1000,
          radius_km: 1,
          travel_mode: 'walk',
          travel_minutes: 15,
          distance_type: 'isochrone',
          distance_note: 'Ước tính vùng đi bộ',
          area_km2: 1.5,
          buffer_coverage_pct: 100,
          is_partially_outside_province: false,
          coverage_note: null,
          intersecting_wards: [],
          estimated_population: 32000,
          population_estimation_method: 'WorldPop',
          poi_count: 110,
          company_count: 20,
          poi_by_category: [],
          companies_by_industry: [],
          competitor_filter: 'cafe',
          competitor_count: 8,
          residents_per_competitor: 4000,
          competitors: [],
          tourism_context: {
            nearby_accommodations: 12,
            nearby_attractions: 5,
            nearby_fb_count: 35,
            fb_segments: [],
            nearest_landmarks: [],
          },
          road_context: {
            nearest_road_name: 'Đường Lê Lợi',
            road_class: 'primary',
            road_class_vi: 'Đường chính',
            oneway: true,
            distance_m: 12,
          },
          synergy_anchors: [
            { key: 'schools', label: 'Trường học', count: 6 },
            { key: 'hotels', label: 'Khách sạn', count: 12 },
          ],
          location_dna: ['Phố du lịch', 'Đông học sinh'],
          buffer_geojson: { type: 'FeatureCollection', features: [] },
          pois_in_radius: [],
          companies_in_radius: [],
        }}
        radiusLoading={false}
        siteComparisonMode={false}
        comparisonSites={[]}
        comparisonData={{}}
        onStartSiteComparison={vi.fn()}
        onRemoveComparisonSite={vi.fn()}
        onClearComparisonSites={vi.fn()}
        onExportComparisonPdf={vi.fn()}
        potentialWeights={{
          w_pop_density: 30,
          w_poi_density: 25,
          w_low_competition: 20,
          w_road_access: 15,
          w_business_activity: 10,
        }}
        onChangePotentialWeight={vi.fn()}
        potentialResult={null}
        populationList={[]}
        businessConcentration={null}
        dataQuality={null}
      />,
    );

    expect(screen.getByText('Chân dung vị trí')).toBeTruthy();
    expect(screen.getByText('Gần Đường Lê Lợi (~12 m) · Đường chính')).toBeTruthy();
    expect(screen.getByText('1 chiều')).toBeTruthy();
    expect(screen.getByText('Phố du lịch')).toBeTruthy();
    expect(screen.getByText('~4.000 dân / đối thủ')).toBeTruthy();
    for (const [label, value, group] of [
      ['Đối thủ trong vùng', '8', 'competitors'],
      ['Lưu trú gần đó', '12', 'accommodation'],
      ['Ăn uống gần đó', '35', 'food_beverage'],
    ]) {
      const card = screen.getByRole('button', { name: new RegExp(label) });
      expect(card.textContent).toContain(value);
      expect(card.getAttribute('aria-pressed')).toBe(String(group === 'accommodation'));
      fireEvent.click(card);
      expect(toggleSurveyGroup).toHaveBeenLastCalledWith(group);
    }
    expect(screen.getByText('WorldPop 100 m')).toBeTruthy();
    expect(screen.getByText('Nguồn kéo khách quanh đây')).toBeTruthy();
    expect(screen.getByText('Trường học')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Đi bộ' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: '15p' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Street View' }));
    expect(onOpenSurveyStreetView).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Xe máy' }));
    expect(onChangeTravelMode).toHaveBeenCalledWith('motorbike');
    fireEvent.click(screen.getByRole('button', { name: '5p' }));
    expect(onChangeTravelMinutes).toHaveBeenCalledWith(5);
  });

  it('surfaces isochrone fallback warning banner and sparse POI wording in single-site survey (M4, M5)', async () => {
    const { RightAnalytics } = await vi.importActual<typeof import('./components/RightAnalytics')>(
      './components/RightAnalytics',
    );
    const onLevel = vi.fn();
    render(
      <RightAnalytics
        premises={{}}
        onChangePremises={vi.fn()}
        atCentroid={false}
        radarPanel={null}
        onToggleRadar={vi.fn()}
        suggestions={{ topThreeRankings: [] }}
        activeTab="analysis"
        onChangeTab={vi.fn()}
        analysisMode="radius"
        onChangeAnalysisMode={vi.fn()}
        provinceStats={null}
        wardStats={null}
        selectedWardCode=""
        onClearSelectedWard={vi.fn()}
        onSelectWardFromTable={vi.fn()}
        businessType="cafe"
        onChangeBusinessType={vi.fn()}
        competitorData={null}
        radiusPlaceGroup="competitors"
        competitionLevel="indirect"
        onChangeCompetitionLevel={onLevel}
        radiusM={1000}
        onChangeRadiusM={vi.fn()}
        travelMode="walk"
        travelMinutes={10}
        radiusResult={{
          center: { lat: 16.47, lon: 107.59 },
          center_ward_code: '19789',
          center_ward_name: 'Xã Vùng Xa',
          radius_m: 1000,
          radius_km: 1,
          travel_mode: 'walk',
          travel_minutes: 10,
          distance_type: 'fallback_buffer',
          distance_note: 'Khu vực thưa dữ liệu đường OSM, tạm dùng bán kính tham chiếu ước tính.',
          isochrone_fallback: true,
          area_km2: 1.5,
          buffer_coverage_pct: 100,
          is_partially_outside_province: false,
          coverage_note: null,
          intersecting_wards: [],
          estimated_population: 8000,
          population_estimation_method: 'areal',
          poi_count: 2,
          company_count: 0,
          poi_by_category: [],
          companies_by_industry: [],
          competitor_filter: 'cafe',
          competitor_count: 0,
          competition_counts: { direct: 0, indirect: 1, unknown: 1 },
          residents_per_competitor: null,
          competitors: [],
          tourism_context: {
            nearby_accommodations: 0,
            nearby_attractions: 0,
            nearby_fb_count: 0,
            fb_segments: [],
            nearest_landmarks: [],
          },
          buffer_geojson: { type: 'FeatureCollection', features: [] },
          pois_in_radius: [],
          companies_in_radius: [],
        }}
        radiusLoading={false}
        siteComparisonMode={false}
        comparisonSites={[]}
        comparisonData={{}}
        onStartSiteComparison={vi.fn()}
        onRemoveComparisonSite={vi.fn()}
        onClearComparisonSites={vi.fn()}
        onExportComparisonPdf={vi.fn()}
        potentialWeights={{
          w_pop_density: 30,
          w_poi_density: 25,
          w_low_competition: 20,
          w_road_access: 15,
          w_business_activity: 10,
        }}
        onChangePotentialWeight={vi.fn()}
        potentialResult={null}
        populationList={[]}
        businessConcentration={null}
        dataQuality={null}
      />,
    );

    expect(screen.getByRole('button', { name: 'Gián tiếp 1' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Chưa rõ 1' }));
    expect(onLevel).toHaveBeenCalledWith('unknown');
    const banner = screen.getByTestId('isochrone-fallback-banner');
    expect(banner.textContent).toContain('Khu vực thưa dữ liệu đường OSM, tạm dùng bán kính tham chiếu ước tính.');
    expect(screen.getByTestId('basemap-poi-notice').textContent).toContain('Dữ liệu thưa.');
    expect(screen.getByText('POI: 2 · Doanh nghiệp: 0')).toBeTruthy();
  });

  it('sorts underserved wards first and pushes sparse POI wards last when toggling Vùng ít đối thủ (M5)', async () => {
    const { RightAnalytics } = await vi.importActual<typeof import('./components/RightAnalytics')>(
      './components/RightAnalytics',
    );

    const onLevel = vi.fn();
    render(
      <RightAnalytics
        premises={{}}
        onChangePremises={vi.fn()}
        atCentroid={false}
        radarPanel={null}
        onToggleRadar={vi.fn()}
        suggestions={{ topThreeRankings: [] }}
        activeTab="analysis"
        onChangeTab={vi.fn()}
        competitionLevel="direct"
        onChangeCompetitionLevel={onLevel}
        analysisMode="competitors"
        onChangeAnalysisMode={vi.fn()}
        provinceStats={null}
        wardStats={null}
        selectedWardCode=""
        onClearSelectedWard={vi.fn()}
        onSelectWardFromTable={vi.fn()}
        businessType="cafe"
        onChangeBusinessType={vi.fn()}
        competitorData={{
          business_type: 'cafe',
          business_label: 'Cà phê',
          available_presets: [],
          total_competitors: 25,
          competition_counts: { direct: 25, indirect: 8, unknown: 3 },
          filtered_competitors: 25,
          wards_with_competitors: 2,
          geojson: { type: 'FeatureCollection', features: [] },
          by_ward: [
            {
              ward_code: 'w-crowded',
              ward_name: 'Phường Đông ĐT',
              unit_type: 'Phường',
              competitor_count: 20,
              area_km2: 5,
              population: 20000,
              competitors_per_km2: 4,
              competitors_per_1k_pop: 1,
              residents_per_competitor: 1000,
              competition_level: 'Cao',
            },
            {
              ward_code: 'w-gap',
              ward_name: 'Phường Thiếu Quán',
              unit_type: 'Phường',
              competitor_count: 5,
              area_km2: 6,
              population: 40000,
              competitors_per_km2: 0.83,
              competitors_per_1k_pop: 0.13,
              residents_per_competitor: 8000,
              competition_level: 'Thấp',
            },
            {
              ward_code: 'w-small-zero',
              ward_name: 'Xã Nhỏ Chưa Có',
              unit_type: 'Xã',
              competitor_count: 0,
              area_km2: 10,
              population: 6000,
              competitors_per_km2: 0,
              competitors_per_1k_pop: 0,
              residents_per_competitor: null,
              competition_level: 'Thấp',
            },
            {
              ward_code: 'w-big-zero',
              ward_name: 'Xã Lớn Trắng',
              unit_type: 'Xã',
              competitor_count: 0,
              area_km2: 12,
              population: 18000,
              competitors_per_km2: 0,
              competitors_per_1k_pop: 0,
              residents_per_competitor: null,
              competition_level: 'Thấp',
              poi_count: 25,
              poi_data_sufficient: true,
            },
            {
              ward_code: 'w-sparse',
              ward_name: 'Xã Ít Dữ Liệu',
              unit_type: 'Xã',
              competitor_count: 0,
              area_km2: 20,
              population: 36000,
              competitors_per_km2: 0,
              competitors_per_1k_pop: 0,
              residents_per_competitor: null,
              competition_level: 'Thấp',
              poi_count: 2,
              poi_data_sufficient: false,
            },
          ],
        }}
        radiusM={1000}
        onChangeRadiusM={vi.fn()}
        radiusResult={null}
        radiusLoading={false}
        siteComparisonMode={false}
        comparisonSites={[]}
        comparisonData={{}}
        onStartSiteComparison={vi.fn()}
        onRemoveComparisonSite={vi.fn()}
        onClearComparisonSites={vi.fn()}
        onExportComparisonPdf={vi.fn()}
        potentialWeights={{
          w_pop_density: 30,
          w_poi_density: 25,
          w_low_competition: 20,
          w_road_access: 15,
          w_business_activity: 10,
        }}
        onChangePotentialWeight={vi.fn()}
        potentialResult={null}
        populationList={[]}
        businessConcentration={null}
        dataQuality={null}
      />,
    );

    expect(screen.getByRole('button', { name: 'Trực tiếp 25' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Gián tiếp 8' }));
    expect(onLevel).toHaveBeenCalledWith('indirect');
    fireEvent.click(screen.getByRole('button', { name: 'Chưa rõ 3' }));
    expect(onLevel).toHaveBeenCalledWith('unknown');
    const rowsBefore = screen.getAllByRole('row').slice(1).map((r) => r.textContent || '');
    expect(rowsBefore[0]).toContain('Phường Đông ĐT');

    fireEvent.click(screen.getByRole('button', { name: 'Vùng ít đối thủ' }));
    const rowsAfter = screen.getAllByRole('row').slice(1).map((r) => r.textContent || '');
    expect(rowsAfter[0]).toContain('Xã Lớn Trắng');
    expect(rowsAfter[0]).toContain('Chưa ghi nhận');
    expect(rowsAfter[0]).not.toContain('Thấp');
    expect(rowsAfter[1]).toContain('Phường Thiếu Quán');
    expect(rowsAfter[1]).toContain('~8.000 dân / đối thủ');
    expect(rowsAfter[2]).toContain('Phường Đông ĐT');
    expect(rowsAfter[3]).toContain('Xã Nhỏ Chưa Có');
    const sparseRowEl = screen.getAllByRole('row').slice(1)[4];
    expect(rowsAfter[4]).toContain('Xã Ít Dữ Liệu');
    expect(rowsAfter[4]).toContain('Thiếu dữ liệu');
    expect(rowsAfter[4]).not.toContain('Thấp');
    const sparseBadge = Array.from(sparseRowEl.querySelectorAll('span')).find(
      (el) => el.textContent?.trim() === 'Thiếu dữ liệu',
    );
    expect(sparseBadge?.className).toContain('bg-slate-100');
    expect(sparseBadge?.className).not.toContain('bg-emerald-100');
  });

  it('deduplicates 1-way badge when road_context.oneway is true and location_dna includes Đường 1 chiều (Low #2)', async () => {
    const { RightAnalytics } = await vi.importActual<typeof import('./components/RightAnalytics')>(
      './components/RightAnalytics',
    );

    render(
      <RightAnalytics
        premises={{}}
        onChangePremises={vi.fn()}
        atCentroid={false}
        radarPanel={null}
        onToggleRadar={vi.fn()}
        suggestions={{ topThreeRankings: [] }}
        activeTab="analysis"
        onChangeTab={vi.fn()}
        analysisMode="radius"
        onChangeAnalysisMode={vi.fn()}
        provinceStats={null}
        wardStats={null}
        selectedWardCode=""
        onClearSelectedWard={vi.fn()}
        onSelectWardFromTable={vi.fn()}
        businessType="cafe"
        onChangeBusinessType={vi.fn()}
        competitorData={null}
        radiusM={1000}
        onChangeRadiusM={vi.fn()}
        travelMode="walk"
        travelMinutes={10}
        radiusResult={{
          center: { lat: 16.47, lon: 107.59 },
          center_ward_code: '19789',
          center_ward_name: 'Phường Thuận Hóa',
          radius_m: 1000,
          radius_km: 1,
          travel_mode: 'walk',
          travel_minutes: 10,
          distance_type: 'isochrone',
          distance_note: 'Ước tính vùng đi bộ',
          area_km2: 1.5,
          buffer_coverage_pct: 100,
          is_partially_outside_province: false,
          coverage_note: null,
          intersecting_wards: [],
          estimated_population: 32000,
          population_estimation_method: 'areal',
          poi_count: 110,
          company_count: 20,
          poi_by_category: [],
          companies_by_industry: [],
          competitor_filter: 'cafe',
          competitor_count: 8,
          residents_per_competitor: 4000,
          competitors: [],
          tourism_context: {
            nearby_accommodations: 12,
            nearby_attractions: 5,
            nearby_fb_count: 35,
            fb_segments: [],
            nearest_landmarks: [],
          },
          road_context: {
            nearest_road_name: 'Đường Lê Lợi',
            road_class: 'primary',
            road_class_vi: 'Đường chính',
            oneway: true,
            distance_m: 12,
          },
          synergy_anchors: [],
          location_dna: ['Đường 1 chiều', 'Gần đường chính'],
          buffer_geojson: { type: 'FeatureCollection', features: [] },
          pois_in_radius: [],
          companies_in_radius: [],
        }}
        radiusLoading={false}
        siteComparisonMode={false}
        comparisonSites={[]}
        comparisonData={{}}
        onStartSiteComparison={vi.fn()}
        onRemoveComparisonSite={vi.fn()}
        onClearComparisonSites={vi.fn()}
        onExportComparisonPdf={vi.fn()}
        potentialWeights={{
          w_pop_density: 30,
          w_poi_density: 25,
          w_low_competition: 20,
          w_road_access: 15,
          w_business_activity: 10,
        }}
        onChangePotentialWeight={vi.fn()}
        potentialResult={null}
        populationList={[]}
        businessConcentration={null}
        dataQuality={null}
      />,
    );

    expect(screen.getAllByText('1 chiều')).toHaveLength(1);
    expect(screen.queryByText('Đường 1 chiều')).toBeNull();
    expect(screen.getByText('Gần Đường Lê Lợi (~12 m) · Đường chính')).toBeTruthy();
    expect(screen.queryByText('Gần đường chính')).toBeNull();
  });

  it('deduplicates Gần đường dân sinh when road_class_vi is Đường dân sinh and invokes onSelectCompetitorPlace from Đối thủ gần nhất', async () => {
    const { RightAnalytics } = await vi.importActual<typeof import('./components/RightAnalytics')>(
      './components/RightAnalytics',
    );
    const onSelectCompetitorPlace = vi.fn();
    const competitor = {
      id: 'comp-1',
      name: 'Bánh Ép O Thọ',
      type: 'Nhà hàng, quán ăn, cà phê',
      address: '12 Huỳnh Tấn Phát',
      ward_name: 'Phường Thuận Hóa',
      distance_m: 145.4,
      lon: 107.602406,
      lat: 16.460109,
    };

    const baseRadiusResult = {
      center: { lat: 16.46, lon: 107.602 },
      center_ward_code: '19789',
      center_ward_name: 'Phường Thuận Hóa',
      radius_m: 1000,
      radius_km: 1,
      travel_mode: 'radius' as const,
      travel_minutes: null,
      distance_type: 'buffer' as const,
      distance_note: 'Ước tính bán kính',
      area_km2: 3.14,
      buffer_coverage_pct: 100,
      is_partially_outside_province: false,
      coverage_note: null,
      intersecting_wards: [],
      estimated_population: 32000,
      population_estimation_method: 'areal' as const,
      poi_count: 110,
      company_count: 20,
      poi_by_category: [],
      companies_by_industry: [],
      competitor_filter: 'cafe',
      competitor_count: 1,
      residents_per_competitor: 32000,
      competitors: [competitor],
      tourism_context: {
        nearby_accommodations: 4,
        nearby_attractions: 2,
        nearby_fb_count: 15,
        fb_segments: [],
        nearest_landmarks: [],
      },
      road_context: {
        nearest_road_name: 'Huỳnh Tấn Phát',
        road_class: 'residential',
        road_class_vi: 'Đường dân sinh',
        oneway: false,
        distance_m: 13,
      },
      synergy_anchors: [],
      location_dna: ['Gần đường dân sinh', 'Khu dân cư'],
      buffer_geojson: { type: 'FeatureCollection' as const, features: [] },
      pois_in_radius: [],
      companies_in_radius: [],
    };
    const baseProps = {
      premises: {},
      onChangePremises: vi.fn(),
      atCentroid: false,
      radarPanel: null,
      onToggleRadar: vi.fn(),
      suggestions: { topThreeRankings: [] },
      activeTab: 'analysis' as const,
      onChangeTab: vi.fn(),
      analysisMode: 'radius' as const,
      onChangeAnalysisMode: vi.fn(),
      provinceStats: null,
      wardStats: null,
      selectedWardCode: '',
      onClearSelectedWard: vi.fn(),
      onSelectWardFromTable: vi.fn(),
      businessType: 'cafe',
      onChangeBusinessType: vi.fn(),
      competitorData: null,
      radiusM: 1000,
      onChangeRadiusM: vi.fn(),
      travelMode: 'radius' as const,
      travelMinutes: 10 as const,
      onSelectCompetitorPlace,
      radiusLoading: false,
      siteComparisonMode: false,
      comparisonSites: [],
      comparisonData: {},
      onStartSiteComparison: vi.fn(),
      onRemoveComparisonSite: vi.fn(),
      onClearComparisonSites: vi.fn(),
      onExportComparisonPdf: vi.fn(),
      potentialWeights: {
        w_pop_density: 30,
        w_poi_density: 25,
        w_low_competition: 20,
        w_road_access: 15,
        w_business_activity: 10,
      },
      onChangePotentialWeight: vi.fn(),
      potentialResult: null,
      populationList: [],
      businessConcentration: null,
      dataQuality: null,
    };

    const { rerender } = render(<RightAnalytics {...baseProps} radiusResult={baseRadiusResult} />);

    expect(screen.getByText('Gần Huỳnh Tấn Phát (~13 m) · Đường dân sinh')).toBeTruthy();
    expect(screen.queryByText('Gần đường dân sinh')).toBeNull();
    expect(screen.getByText('Khu dân cư')).toBeTruthy();

    fireEvent.click(screen.getByText('Đối thủ trực tiếp gần nhất (1 / 1)'));
    fireEvent.click(screen.getByRole('button', { name: /Bánh Ép O Thọ/ }));
    expect(onSelectCompetitorPlace).toHaveBeenCalledOnce();
    expect(onSelectCompetitorPlace).toHaveBeenCalledWith(competitor);

    rerender(
      <RightAnalytics
        {...baseProps}
        radiusResult={{
          ...baseRadiusResult,
          road_context: {
            nearest_road_name: 'Kiệt 42 Nguyễn Công Trứ',
            road_class: 'alley',
            road_class_vi: 'Ngõ, ngách',
            oneway: false,
            distance_m: 8,
          },
          location_dna: ['Gần kiệt / hẻm', 'Vành đai trường học'],
        }}
      />,
    );

    expect(screen.getByText('Gần Kiệt 42 Nguyễn Công Trứ (~8 m) · Ngõ, ngách')).toBeTruthy();
    expect(screen.queryByText('Gần kiệt / hẻm')).toBeNull();
    expect(screen.getByText('Vành đai trường học')).toBeTruthy();
  });

  it('deduplicates unnamed road pill, keeps class on named road pill, and shows basemap transparency notice when competitor_count is 0', async () => {
    const { RightAnalytics } = await vi.importActual<typeof import('./components/RightAnalytics')>(
      './components/RightAnalytics',
    );

    const baseRadiusResult = {
      center: { lat: 16.46, lon: 107.602 },
      center_ward_code: '19789',
      center_ward_name: 'Phường Thuận Hóa',
      radius_m: 1000,
      radius_km: 1,
      travel_mode: 'radius' as const,
      travel_minutes: null,
      distance_type: 'buffer' as const,
      distance_note: 'Ước tính bán kính',
      area_km2: 3.14,
      buffer_coverage_pct: 100,
      is_partially_outside_province: false,
      coverage_note: null,
      intersecting_wards: [],
      estimated_population: 32000,
      population_estimation_method: 'areal' as const,
      poi_count: 18,
      company_count: 5,
      poi_by_category: [],
      companies_by_industry: [],
      competitor_filter: 'cafe',
      competitor_count: 0,
      residents_per_competitor: null,
      competitors: [],
      tourism_context: {
        nearby_accommodations: 1,
        nearby_attractions: 0,
        nearby_fb_count: 3,
        fb_segments: [],
        nearest_landmarks: [],
      },
      road_context: {
        nearest_road_name: 'Đường dân sinh (không tên)',
        road_class: 'residential',
        road_class_vi: 'Đường dân sinh',
        oneway: false,
        distance_m: 7,
      },
      synergy_anchors: [],
      location_dna: [],
      buffer_geojson: { type: 'FeatureCollection' as const, features: [] },
      pois_in_radius: [],
      companies_in_radius: [],
    };

    const baseProps = {
      premises: {},
      onChangePremises: vi.fn(),
      atCentroid: false,
      radarPanel: null,
      onToggleRadar: vi.fn(),
      suggestions: { topThreeRankings: [] },
      activeTab: 'analysis' as const,
      onChangeTab: vi.fn(),
      analysisMode: 'radius' as const,
      onChangeAnalysisMode: vi.fn(),
      provinceStats: null,
      wardStats: null,
      selectedWardCode: '',
      onClearSelectedWard: vi.fn(),
      onSelectWardFromTable: vi.fn(),
      businessType: 'cafe',
      onChangeBusinessType: vi.fn(),
      competitorData: null,
      radiusM: 1000,
      onChangeRadiusM: vi.fn(),
      radiusLoading: false,
      siteComparisonMode: false,
      comparisonSites: [],
      comparisonData: {},
      onStartSiteComparison: vi.fn(),
      onRemoveComparisonSite: vi.fn(),
      onClearComparisonSites: vi.fn(),
      onExportComparisonPdf: vi.fn(),
      potentialWeights: {
        w_pop_density: 30,
        w_poi_density: 25,
        w_low_competition: 20,
        w_road_access: 15,
        w_business_activity: 10,
      },
      onChangePotentialWeight: vi.fn(),
      potentialResult: null,
      populationList: [],
      businessConcentration: null,
      dataQuality: null,
    };

    const { rerender } = render(<RightAnalytics {...baseProps} radiusResult={baseRadiusResult} />);
    expect(screen.getByText('Gần Đường dân sinh không tên (~7 m)')).toBeTruthy();
    expect(screen.queryByText(/· Đường dân sinh/)).toBeNull();
    expect(screen.getByTestId('basemap-poi-notice').textContent).toContain('Có thể còn cơ sở chưa được thống kê');
    expect(screen.getAllByText('Chưa ghi nhận').length).toBeGreaterThan(0);
    expect(
      screen.getByText('OSM, Overture Maps và Tripmap · Nhãn trên nền bản đồ có thể khác.'),
    ).toBeTruthy();

    rerender(
      <RightAnalytics
        {...baseProps}
        radiusResult={{
          ...baseRadiusResult,
          competitor_count: 6,
          poi_count: 40,
          road_context: {
            nearest_road_name: 'Đường Lê Lợi',
            road_class: 'primary',
            road_class_vi: 'Đường chính',
            oneway: false,
            distance_m: 12,
          },
        }}
      />,
    );
    expect(screen.getByText('Gần Đường Lê Lợi (~12 m) · Đường chính')).toBeTruthy();
    expect(screen.queryByTestId('basemap-poi-notice')).toBeNull();
  });

  it('groups F&B business types without Đặc sản Huế and hides Gián tiếp for restaurant', async () => {
    const { RightAnalytics } = await vi.importActual<typeof import('./components/RightAnalytics')>(
      './components/RightAnalytics',
    );
    const baseProps = {
      premises: {},
      onChangePremises: vi.fn(),
      atCentroid: false,
      radarPanel: null,
      onToggleRadar: vi.fn(),
      suggestions: { topThreeRankings: [] },
      activeTab: 'analysis' as const,
      onChangeTab: vi.fn(),
      analysisMode: 'competitors' as const,
      onChangeAnalysisMode: vi.fn(),
      provinceStats: null,
      wardStats: null,
      selectedWardCode: '',
      onClearSelectedWard: vi.fn(),
      onSelectWardFromTable: vi.fn(),
      onChangeBusinessType: vi.fn(),
      competitorData: {
        business_type: 'restaurant',
        business_label: 'Nhà hàng & quán ăn',
        available_presets: [],
        total_competitors: 12,
        competition_counts: { direct: 12, indirect: 0, unknown: 2 },
        filtered_competitors: 12,
        wards_with_competitors: 3,
        geojson: { type: 'FeatureCollection' as const, features: [] },
        by_ward: [],
      },
      competitionLevel: 'direct' as const,
      onChangeCompetitionLevel: vi.fn(),
      radiusM: 1000,
      onChangeRadiusM: vi.fn(),
      radiusResult: null,
      radiusLoading: false,
      siteComparisonMode: false,
      comparisonSites: [],
      comparisonData: {},
      onStartSiteComparison: vi.fn(),
      onRemoveComparisonSite: vi.fn(),
      onClearComparisonSites: vi.fn(),
      onExportComparisonPdf: vi.fn(),
      potentialWeights: {
        w_pop_density: 30,
        w_poi_density: 25,
        w_low_competition: 20,
        w_road_access: 15,
        w_business_activity: 10,
      },
      onChangePotentialWeight: vi.fn(),
      potentialResult: null,
      populationList: [],
      businessConcentration: null,
      dataQuality: null,
    };

    const { rerender } = render(<RightAnalytics {...baseProps} businessType="restaurant" />);

    const select = screen.getByRole('combobox');
    const fbGroup = select.querySelector('optgroup[label="F&B (Ăn uống & Đồ uống)"]');
    expect(fbGroup).toBeTruthy();
    const fbLabels = Array.from(fbGroup!.querySelectorAll('option')).map((opt) => opt.textContent);
    expect(fbLabels).toEqual(['Cà phê & trà sữa', 'Nhà hàng & quán ăn']);
    expect(screen.queryByRole('option', { name: 'Đặc sản Huế' })).toBeNull();

    const picker = screen.getByLabelText('Mức độ cạnh tranh');
    expect(picker.className).toContain('grid-cols-2');
    expect(within(picker).getByRole('button', { name: 'Trực tiếp 12' })).toBeTruthy();
    expect(within(picker).getByRole('button', { name: 'Chưa rõ 2' })).toBeTruthy();
    expect(within(picker).queryByRole('button', { name: /Gián tiếp/ })).toBeNull();

    rerender(<RightAnalytics {...baseProps} businessType="cafe" />);
    const cafePicker = screen.getByLabelText('Mức độ cạnh tranh');
    expect(cafePicker.className).toContain('grid-cols-3');
    expect(within(cafePicker).getByRole('button', { name: /Gián tiếp/ })).toBeTruthy();
  });
});

describe('PlaceDetailsCard & search selection', () => {
  beforeEach(() => {
    apiMocks.getPlacePhotos.mockResolvedValue({ place_id: '', has_verified_photo: false, photos: [] });
  });

  it('links a Tripmap source but never guesses OpenStreetMap for an unlabelled place', () => {
    const place = { id: 'example', kind: 'competitor' as const, name: 'Thủy Tiên', lat: 16.47, lon: 107.59 };
    const url = 'https://tripmap.vn/restaurant-nha_hang_thuy_tien-bbf7ab6a-phuong_kim_tra.html';
    const props = { onClose: vi.fn(), onShowSatellite: vi.fn() };
    const { rerender } = render(<PlaceDetailsCard {...props} place={{...place, source: 'Tripmap', sourceRef: url}} />);
    expect(screen.getByRole('link',{name:/Tripmap/}).getAttribute('href')).toBe(url);
    rerender(<PlaceDetailsCard {...props} place={{...place, sourceRef: 'javascript:alert(1)'}} />);
    expect(screen.getByText('Chưa rõ nguồn dữ liệu').closest('a')).toBeNull();
    expect(screen.queryByText(/OpenStreetMap/)).toBeNull();
  });

  it('uses the recorded venue and Hue locality in Maps searches, with coordinates shown separately when address is absent', () => {
    render(
      <PlaceDetailsCard
        place={{
          id: 'poi-banh-ep',
          kind: 'competitor',
          name: 'Bánh Ép O Thọ',
          categoryLabel: 'Đối thủ cạnh tranh',
          wardName: 'Phường Thuận Hóa',
          lat: 16.460109,
          lon: 107.602406,
          source: 'OpenStreetMap',
        }}
        onClose={vi.fn()}
        onShowSatellite={vi.fn()}
      />,
    );

    const gmapsLink = screen.getByRole('link', { name: /Google Maps/ });
    expect(decodeURIComponent(gmapsLink.getAttribute('href') || '')).toContain('Bánh Ép O Thọ, Phường Thuận Hóa, Huế, Vietnam');
    expect(gmapsLink.getAttribute('href')).not.toContain('16.460109,107.602406');
    expect(screen.queryByText('Đối thủ · Đối thủ cạnh tranh')).toBeNull();
    expect(screen.getByText('Đối thủ cùng ngành')).toBeTruthy();
    expect(screen.getByText(/Chưa có địa chỉ chi tiết · xem ghim theo tọa độ/)).toBeTruthy();
    expect(screen.queryByTitle(/Google Street View/)).toBeNull();
    expect(screen.getByRole('button', { name: /Street View gần đây/ })).toBeTruthy();
  });

  it('uses a recorded street address for Maps search and directions and keeps nearby Street View optional', () => {
    const place = {
      id: 'poi-king-laptop', kind: 'poi' as const, name: 'KING Laptop', address: '44 Hồ Đắc Di',
      wardName: 'Phường An Cựu', lat: 16.451, lon: 107.601, source: 'OpenStreetMap',
    };
    render(<PlaceDetailsCard place={place} onClose={vi.fn()} onShowSatellite={vi.fn()} />);
    const href = screen.getByRole('link', { name: /Google Maps/ }).getAttribute('href') || '';
    expect(decodeURIComponent(href)).toContain('KING Laptop, 44 Hồ Đắc Di, Phường An Cựu, Huế, Vietnam');
    expect(screen.getByRole('link', { name: /Mở ghim theo tọa độ/ }).getAttribute('href')).toContain('query=16.451,107.601');
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    fireEvent.click(screen.getByRole('button', { name: 'Đường đi' }));
    expect(decodeURIComponent(String(openSpy.mock.calls[0][0] || ''))).toContain('KING Laptop, 44 Hồ Đắc Di, Phường An Cựu, Huế, Vietnam');
    openSpy.mockRestore();
    expect(screen.queryByText(/Mở panorama lân cận/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Street View gần đây/ }));
    expect(screen.getByText(/không xác nhận đây là cửa hàng/)).toBeTruthy();
    const panoLink = screen.getByRole('link', { name: 'Mở panorama lân cận' });
    expect(panoLink.getAttribute('href')).toContain('viewpoint=16.451,107.601');
  });

  it('drops a generated category name and uses the specific recorded address for lookup and directions', () => {
    const place = {
      id: 'poi-oc-cay', kind: 'poi' as const, name: 'Nhà hàng, quán ăn, cà phê (restaurant)',
      address: '3 Kiệt 38 Hồ Đắc Di', wardName: 'Phường An Cựu', lat: 16.45, lon: 107.60,
    };
    render(<PlaceDetailsCard place={place} onClose={vi.fn()} onShowSatellite={vi.fn()} />);
    const lookup = screen.getByRole('link', { name: /Google Maps/ }).getAttribute('href') || '';
    expect(decodeURIComponent(lookup)).toBe('https://www.google.com/maps/search/?api=1&query=3 Kiệt 38 Hồ Đắc Di, Phường An Cựu, Huế, Vietnam');
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    fireEvent.click(screen.getByRole('button', { name: 'Đường đi' }));
    expect(decodeURIComponent(String(openSpy.mock.calls[0][0] || ''))).toContain('destination=3 Kiệt 38 Hồ Đắc Di, Phường An Cựu, Huế, Vietnam');
    openSpy.mockRestore();
  });
});
