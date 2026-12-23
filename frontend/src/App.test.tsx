import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

const apiMocks = vi.hoisted(() => ({
  getProvince: vi.fn(),
  getWards: vi.fn(),
  getFilterOptions: vi.fn(),
  getStatistics: vi.fn(),
  getPopulation: vi.fn(),
  getPois: vi.fn(),
  getCompanies: vi.fn(),
  getBusinessConcentration: vi.fn(),
  getDataQuality: vi.fn(),
  getCompetitors: vi.fn(),
  getRadiusAnalysis: vi.fn(),
  getMarketPotential: vi.fn(),
}));

vi.mock('./services/api', () => ({ api: apiMocks }));
vi.mock('./components/LeftSidebar', () => ({ LeftSidebar: () => <div /> }));
vi.mock('./components/WeMapCanvas', () => ({
  WeMapCanvas: ({ onPickRadiusCenter }: { onPickRadiusCenter: (lat: number, lon: number) => void }) => (
    <button data-testid="map" onClick={() => onPickRadiusCenter(16.47, 107.59)}>Map</button>
  ),
}));
vi.mock('./components/RightAnalytics', () => ({
  RightAnalytics: ({
    onChangeAnalysisMode,
    onStartSiteComparison,
  }: {
    onChangeAnalysisMode: (mode: 'potential') => void;
    onStartSiteComparison: () => void;
  }) => (
    <>
      <button onClick={() => onChangeAnalysisMode('potential')}>Open potential analysis</button>
      <button onClick={onStartSiteComparison}>Start comparison</button>
    </>
  ),
}));

describe('App analysis loading', () => {
  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
  });

  beforeEach(() => {
    vi.clearAllMocks();
    const emptyCollection = { type: 'FeatureCollection', features: [] };
    apiMocks.getProvince.mockResolvedValue(emptyCollection);
    apiMocks.getWards.mockResolvedValue(emptyCollection);
    apiMocks.getFilterOptions.mockResolvedValue({});
    apiMocks.getStatistics.mockResolvedValue({});
    apiMocks.getPopulation.mockResolvedValue({ items: [] });
    apiMocks.getPois.mockResolvedValue(emptyCollection);
    apiMocks.getCompanies.mockResolvedValue(emptyCollection);
    apiMocks.getBusinessConcentration.mockResolvedValue({});
    apiMocks.getDataQuality.mockResolvedValue({});
    apiMocks.getCompetitors.mockResolvedValue({});
    apiMocks.getRadiusAnalysis.mockResolvedValue({});
    apiMocks.getMarketPotential.mockResolvedValue({ rankings: [] });
  });

  it('does not request analysis until its panel and matching mode are opened', async () => {
    render(<App />);
    await waitFor(() => expect(apiMocks.getStatistics).toHaveBeenCalledOnce());

    expect(apiMocks.getCompetitors).not.toHaveBeenCalled();
    expect(apiMocks.getMarketPotential).not.toHaveBeenCalled();
    expect(apiMocks.getBusinessConcentration).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTitle('Hiện bảng phân tích'));
    fireEvent.click(await screen.findByRole('button', { name: 'Open potential analysis' }));

    await waitFor(() => expect(apiMocks.getMarketPotential).toHaveBeenCalledOnce());
    expect(apiMocks.getCompetitors).not.toHaveBeenCalled();
    expect(apiMocks.getMarketPotential).toHaveBeenCalledWith({
      business_type: 'cafe',
      w_pop_density: 30,
      w_poi_density: 25,
      w_low_competition: 20,
      w_road_access: 15,
      w_business_activity: 10,
    });
  });

  it('keeps the map interactive under the mobile analysis sheet for site comparison', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    apiMocks.getRadiusAnalysis.mockResolvedValue({});
    render(<App />);

    fireEvent.click(screen.getByTitle('Hiện bảng phân tích'));
    fireEvent.click(await screen.findByRole('button', { name: 'Start comparison' }));

    expect(screen.queryByRole('button', { name: 'Đóng bảng bên' })).toBeNull();
    fireEvent.click(screen.getByTestId('map'));
    fireEvent.click(screen.getByTestId('map'));

    await waitFor(() => expect(apiMocks.getRadiusAnalysis).toHaveBeenCalledTimes(2));
    expect(apiMocks.getRadiusAnalysis).toHaveBeenNthCalledWith(1, 16.47, 107.59, 1000, 'cafe');
    expect(apiMocks.getRadiusAnalysis).toHaveBeenNthCalledWith(2, 16.47, 107.59, 1000, 'cafe');
  });
});
