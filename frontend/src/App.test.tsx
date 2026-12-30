import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { TourismPanel } from './components/TourismPanel';
import type { GeoJSONFeatureCollection } from './types/gis';

const apiMocks = vi.hoisted(() => ({
  getProvince: vi.fn(),
  getWards: vi.fn(),
  getFilterOptions: vi.fn(),
  getStatistics: vi.fn(),
  getWardStatistics: vi.fn(),
  getPopulation: vi.fn(),
  getPois: vi.fn(),
  getCompanies: vi.fn(),
  getBusinessPresets: vi.fn(),
  getTourismOverview: vi.fn(),
  getBusinessConcentration: vi.fn(),
  getDataQuality: vi.fn(),
  getCompetitors: vi.fn(),
  getRadiusAnalysis: vi.fn(),
  getRadar: vi.fn(),
  getMarketPotential: vi.fn(),
  search: vi.fn(),
}));

const mapPropsSpy = vi.hoisted(() => ({
  lastRadiusBufferData: null as GeoJSONFeatureCollection | null,
  lastRadiusCenter: null as { lat: number; lon: number } | null,
  lastRadiusPickActive: undefined as boolean | undefined,
  lastWardStats: null as any,
  lastRadiusLoading: false,
  lastComparisonData: {} as Record<string, { result?: any; loading?: boolean; error?: string }>,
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
    onPickRadiusCenter,
    radiusBufferData,
    radiusCenter,
    radiusPickActive,
  }: {
    onPickRadiusCenter: (lat: number, lon: number) => void;
    radiusBufferData: GeoJSONFeatureCollection | null;
    radiusCenter: { lat: number; lon: number } | null;
    radiusPickActive?: boolean;
  }) => {
    mapPropsSpy.lastRadiusBufferData = radiusBufferData;
    mapPropsSpy.lastRadiusCenter = radiusCenter;
    mapPropsSpy.lastRadiusPickActive = radiusPickActive;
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
    onChangeFinanceOverrides,
    onChangePotentialWeight,
    onResetPotentialWeights,
    onStartSiteComparison,
    onAddCurrentRadiusToComparison,
    onRetryComparisonSite,
  }: {
    radarPanel: React.ReactNode; onToggleRadar: () => void;
    wardStats: any;
    radiusLoading: boolean;
    comparisonSites: Array<{ id: string; label: string; overrides?: { monthly_rent_million?: number } }>;
    comparisonData: Record<string, { result?: any; loading?: boolean; error?: string }>;
    comparisonNotice?: string | null;
    financeOverrides?: Record<string, number>;
    potentialResult?: any;
    onChangeAnalysisMode: (mode: 'potential' | 'radius' | 'competitors') => void;
    onChangeBusinessType: (businessType: string) => void;
    onChangeRadiusM: (radiusM: number) => void;
    onChangeFinanceOverrides?: (overrides: Record<string, number>) => void;
    onChangePotentialWeight: (key: string, value: number) => void;
    onResetPotentialWeights?: () => void;
    onStartSiteComparison: () => void;
    onAddCurrentRadiusToComparison?: () => void;
    onRetryComparisonSite?: (id: string) => void;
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
        {comparisonNotice && <div data-testid="comparison-notice">{comparisonNotice}</div>}
        <div data-testid="potential-result-count">{String(potentialResult?.rankings?.length ?? 'null')}</div>
        <button onClick={() => onChangeAnalysisMode('potential')}>Open potential analysis</button>
        <button onClick={() => onChangeAnalysisMode('competitors')}>Open competitors analysis</button>
        <button onClick={() => onChangeAnalysisMode('radius')}>Open radius analysis</button>
        <button onClick={() => onChangeBusinessType('hotel')}>Switch to hotel</button>
        <button onClick={() => onChangeRadiusM(500)}>Radius 500</button>
        <button onClick={() => onChangeRadiusM(1000)}>Radius 1000</button>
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
    mapPropsSpy.lastRadiusBufferData = null;
    mapPropsSpy.lastRadiusCenter = null;
    mapPropsSpy.lastRadiusPickActive = undefined;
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
    expect(apiMocks.getRadiusAnalysis).toHaveBeenNthCalledWith(1, 16.47, 107.59, 1000, 'cafe');
    expect(apiMocks.getRadiusAnalysis).toHaveBeenNthCalledWith(2, 16.48, 107.6, 1000, 'cafe');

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
      expect(screen.queryByText('Alpha')).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(250);
      });
      expect(apiMocks.search).toHaveBeenCalledTimes(2);
      expect(apiMocks.search).toHaveBeenNthCalledWith(2, 'Delta');
      expect(screen.queryByText('Alpha')).toBeNull();
      expect(screen.getByText('Delta')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});
