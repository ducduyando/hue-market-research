import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { TourismPanel } from './components/TourismPanel';
import type { GeoJSONFeatureCollection, TourismOverviewResponse } from './types/gis';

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
  getMarketPotential: vi.fn(),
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
    wardStats,
    radiusLoading,
    comparisonSites,
    comparisonData,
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
    wardStats: any;
    radiusLoading: boolean;
    comparisonSites: Array<{ id: string; label: string }>;
    comparisonData: Record<string, { result?: any; loading?: boolean; error?: string }>;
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
        <div data-testid="ward-stats">{wardStats?.ward_name || 'none'}</div>
        <div data-testid="radius-loading">{String(radiusLoading)}</div>
        <div data-testid="finance-overrides">{JSON.stringify(financeOverrides || {})}</div>
        <div data-testid="potential-result-count">{String(potentialResult?.rankings?.length ?? 'null')}</div>
        <button onClick={() => onChangeAnalysisMode('potential')}>Open potential analysis</button>
        <button onClick={() => onChangeAnalysisMode('competitors')}>Open competitors analysis</button>
        <button onClick={() => onChangeAnalysisMode('radius')}>Open radius analysis</button>
        <button onClick={() => onChangeBusinessType('hotel')}>Switch to hotel</button>
        <button onClick={() => onChangeRadiusM(500)}>Radius 500</button>
        <button onClick={() => onChangeRadiusM(1000)}>Radius 1000</button>
        <button onClick={() => onChangeFinanceOverrides?.({ monthly_rent_million: 30, peak_orders_per_day: 120 })}>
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
    apiMocks.getMarketPotential.mockResolvedValue({ rankings: [] });
  });

  it('lands on investor market potential mode by default and lazily loads other modes', async () => {
    render(<App />);
    await waitFor(() => expect(apiMocks.getStatistics).toHaveBeenCalledOnce());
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

    fireEvent.click(screen.getByTitle('Hiện bảng phân tích'));
    fireEvent.click(await screen.findByRole('button', { name: 'Start comparison' }));

    expect(screen.queryByRole('button', { name: 'Đóng bảng bên' })).toBeNull();
    fireEvent.click(screen.getByTestId('map'));
    fireEvent.click(screen.getByTestId('map'));

    await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(2));
    const defaultScenario = {
      season: 'all',
      time_of_day: 'all',
      avg_spend_million: 2.1,
      intl_share_pct: 30,
    };
    expect(apiMocks.getRadiusAnalysis).toHaveBeenNthCalledWith(1, 16.47, 107.59, 1000, 'cafe', defaultScenario);
    expect(apiMocks.getRadiusAnalysis).toHaveBeenNthCalledWith(2, 16.47, 107.59, 1000, 'cafe', defaultScenario);

    await waitFor(() => expect(mapPropsSpy.lastRadiusBufferData?.features).toHaveLength(2));
    expect(mapPropsSpy.lastRadiusBufferData?.features.map((f) => f.properties.site_label)).toEqual(['A', 'B']);

    // Closing the analysis panel hides both buffer and picking mode consistently
    fireEvent.click(screen.getByTitle('Ẩn bảng phân tích'));
    expect(mapPropsSpy.lastRadiusBufferData).toBeNull();
    expect(mapPropsSpy.lastRadiusPickActive).toBe(false);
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
        { season: 'all', time_of_day: 'all', avg_spend_million: 2.1, intl_share_pct: 30 },
      ),
    );
    const callsBeforeAdd = apiMocks.getRadiusAnalysis.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Add current to comparison' }));
    expect(screen.getByRole('button', { name: 'Retry A' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry B' })).toBeTruthy();
    expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(callsBeforeAdd);
  });

  it('keeps TourismPanel reporting period bound to returned scenario data during delayed seasonal refresh', () => {
    const baseData: TourismOverviewResponse = {
      macro_2025: {
        year: 2025,
        total_visitors: 6300000,
        international_visitors: 1890000,
        domestic_visitors: 4410000,
        international_share_pct: 30,
        total_revenue_bn_vnd: 13230,
        avg_spend_million_vnd: 2.1,
        avg_stay_days: 2.0,
        source: 'Test',
      },
      scenario: {
        season: 'all',
        season_label: 'Cả năm',
        season_note: '',
        time_of_day: 'all',
        time_of_day_label: 'Cả ngày',
        avg_spend_million_vnd: 2.1,
        effective_avg_spend_million_vnd: 2.1,
        intl_share_pct: 30,
        estimated_annual_visitors: 6300000,
        estimated_annual_tourist_spending_bn: 13230,
      },
      kpis: {
        total_tourism_pois: 1200,
        food_beverage_count: 789,
        accommodation_count: 219,
        attraction_count: 194,
        total_population: 1432986,
      },
      assumptions_note: 'Minh họa',
      spending_breakdown: [{ category: 'Lưu trú', share_pct: 32, estimated_bn: 4233.6 }],
      fb_segments: [],
      clusters: [
        {
          id: 'core',
          name: 'Lõi đô thị',
          short_name: 'Lõi',
          color: '#EA580C',
          peak_time: 'Cả ngày',
          highlight: '',
          ward_count: 4,
          population: 200000,
          food_count: 500,
          accommodation_count: 160,
          attraction_count: 100,
          estimated_visitors_year: 4000000,
          estimated_tourist_spending_bn: 6000,
          estimated_local_spending_bn: 3000,
          total_spending_bn: 9000,
          focus_ward_code: '19789',
          focus_lon: 107.59,
          focus_lat: 16.46,
        },
      ],
      service_gaps: [],
      wards: [
        {
          ward_code: '19789',
          ward_name: 'Phường Thuận Hóa',
          unit_type: 'Phường',
          cluster_id: 'core',
          cluster_name: 'Lõi đô thị',
          population: 98923,
          density: 14132,
          area_km2: 7,
          food_count: 368,
          accommodation_count: 146,
          attraction_count: 35,
          tourism_poi_count: 549,
          estimated_visitors_year: 1900000,
          estimated_visitors_month: 158333,
          estimated_tourist_spending_bn: 3974.6,
          estimated_local_spending_bn: 3323.8,
          total_spending_bn: 7298.4,
          tourist_spending_share_pct: 54.5,
          rainy_season_stability: 'Cân bằng',
          service_gap_label: 'Sôi động nhất',
          service_gap_advice: '',
          tourism_spending_score: 100,
          tourism_rank: 1,
          centroid_lon: 107.59,
          centroid_lat: 16.46,
        },
      ],
      landmarks_geojson: { type: 'FeatureCollection', features: [] },
    };

    // User clicked "peak", request is still loading, data still holds "all" scenario -> must remain annual (tỷ/năm)
    const { rerender } = render(
      <TourismPanel
        data={baseData}
        loading={true}
        season="peak"
        onChangeSeason={vi.fn()}
        timeOfDay="all"
        onChangeTimeOfDay={vi.fn()}
        avgSpendMillion={2.1}
        onChangeAvgSpendMillion={vi.fn()}
        intlSharePct={30}
        onChangeIntlSharePct={vi.fn()}
        selectedWardCode=""
        onSelectWard={vi.fn()}
      />,
    );

    expect(screen.getByText('3.974,6 tỷ/năm')).toBeTruthy();
    expect(screen.queryByText(/331,2/)).toBeNull();

    // Once peak response arrives -> atomically switches to monthly (tỷ/th)
    const peakData: TourismOverviewResponse = {
      ...baseData,
      scenario: { ...baseData.scenario, season: 'peak', estimated_annual_tourist_spending_bn: 18191.3 },
      wards: [{ ...baseData.wards[0], estimated_tourist_spending_bn: 5465.0 }],
    };
    rerender(
      <TourismPanel
        data={peakData}
        loading={false}
        season="peak"
        onChangeSeason={vi.fn()}
        timeOfDay="all"
        onChangeTimeOfDay={vi.fn()}
        avgSpendMillion={2.1}
        onChangeAvgSpendMillion={vi.fn()}
        intlSharePct={30}
        onChangeIntlSharePct={vi.fn()}
        selectedWardCode=""
        onSelectWard={vi.fn()}
      />,
    );

    expect(screen.getByText('455,4 tỷ/th')).toBeTruthy();
  });

  it('persists finance overrides across right panel toggle, carries them into comparison, and resets on business type change', async () => {
    apiMocks.getMarketPotential
      .mockResolvedValueOnce({ rankings: [{ ward_code: '19789', ward_name: 'Phường Thuận Hóa' }] })
      .mockImplementation(() => new Promise(() => {}));
    apiMocks.getRadiusAnalysis.mockResolvedValue({
      estimated_population: 60000,
      competitor_count: 15,
      poi_count: 140,
      unit_economics: {
        status: 'calculated',
        mode: 'orders',
        assumptions: {
          rent_tier: 'urban',
          rent_tier_label: 'Nội đô',
          rent_range_million: [15, 40],
          monthly_rent_million: 22,
          initial_capex_million: 180,
          fixed_staff_overhead_million: 28,
          contribution_margin_pct: 60,
          deposit_months: 3,
          avg_ticket_vnd: 45000,
          peak_orders_per_day: 75,
          adr_vnd: null,
          room_count: null,
          peak_occupancy_pct: null,
          baseline_tourist_share_pct: 50,
          rent_source: 'tier_assumption',
        },
        warnings: [],
      },
    });

    render(<App />);
    await waitFor(() => expect(screen.getByTestId('potential-result-count').textContent).toBe('1'));

    fireEvent.click(screen.getByRole('button', { name: 'Open radius analysis' }));
    fireEvent.click(screen.getByTestId('map'));
    await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(1));

    // Edit financial overrides and verify persistence across closing/reopening the right panel
    fireEvent.click(screen.getByRole('button', { name: 'Set finance override' }));
    expect(screen.getByTestId('finance-overrides').textContent).toBe(
      JSON.stringify({ monthly_rent_million: 30, peak_orders_per_day: 120 }),
    );
    fireEvent.click(screen.getByTitle('Ẩn bảng phân tích'));
    fireEvent.click(screen.getByTitle('Hiện bảng phân tích'));
    expect(screen.getByTestId('finance-overrides').textContent).toBe(
      JSON.stringify({ monthly_rent_million: 30, peak_orders_per_day: 120 }),
    );
    await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByTestId('radius-loading').textContent).toBe('false'));

    // Add current surveyed point to comparison -> stores recalculated unit_economics immediately
    fireEvent.click(screen.getByRole('button', { name: 'Add current to comparison' }));
    expect(mapPropsSpy.lastComparisonData['site-0']?.result?.unit_economics?.assumptions?.monthly_rent_million).toBe(30);
    expect(mapPropsSpy.lastComparisonData['site-0']?.result?.unit_economics?.assumptions?.peak_orders_per_day).toBe(120);

    // Changing radius refetches site A WITH its persisted overrides
    fireEvent.click(screen.getByRole('button', { name: 'Radius 500' }));
    await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(3));
    expect(apiMocks.getRadiusAnalysis).toHaveBeenLastCalledWith(
      16.47,
      107.59,
      500,
      'cafe',
      { season: 'all', time_of_day: 'all', avg_spend_million: 2.1, intl_share_pct: 30 },
      { monthly_rent_million: 30, peak_orders_per_day: 120 },
    );

    // Switching business type clears stale potentialResult and resets financeOverrides
    fireEvent.click(screen.getByRole('button', { name: 'Switch to hotel' }));
    expect(screen.getByTestId('finance-overrides').textContent).toBe('{}');
    expect(screen.getByTestId('potential-result-count').textContent).toBe('null');
  });
});
