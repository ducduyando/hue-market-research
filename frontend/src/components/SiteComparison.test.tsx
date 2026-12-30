import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SiteComparison, type ComparisonSite, type ComparisonSiteEntry } from './SiteComparison';

const sites: ComparisonSite[] = [
  { id: 'a', label: 'A', lat: 16.4674, lon: 107.5905 },
  { id: 'b', label: 'B', lat: 16.48, lon: 107.6 },
];

describe('SiteComparison', () => {
  it('compares concrete radius metrics and enables PDF export when both sites are ready', () => {
    const onExportPdf = vi.fn();
    render(
      <SiteComparison
        sites={sites}
        data={{
          a: { result: { estimated_population: 79875, competitor_count: 157, poi_count: 885 } },
          b: { result: { estimated_population: 62000, competitor_count: 43, poi_count: 286 } },
        }}
        radiusM={1500}
        businessLabel="Quán cà phê & Trà sữa"
        onRemoveSite={vi.fn()}
        onClear={vi.fn()}
        onExportPdf={onExportPdf}
      />,
    );

    expect(screen.getAllByText('~79.875')).toHaveLength(2);
    expect(screen.getAllByText('157').length).toBeGreaterThan(0);
    expect(screen.getAllByText('885').length).toBeGreaterThan(0);
    const exportButton = screen.getByRole('button', { name: 'In / Lưu PDF' });
    expect((exportButton as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(exportButton);
    expect(onExportPdf).toHaveBeenCalledOnce();
  });

  it('keeps PDF export disabled until at least two results are ready', () => {
    render(
      <SiteComparison
        sites={[sites[0]]}
        data={{ a: { loading: true } }}
        radiusM={1000}
        businessLabel="Quán cà phê"
        onRemoveSite={vi.fn()}
        onClear={vi.fn()}
        onExportPdf={vi.fn()}
      />,
    );

    expect((screen.getByRole('button', { name: 'In / Lưu PDF' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('does not turn a missing metric into a zero in the printable report', () => {
    render(
      <SiteComparison
        sites={sites}
        data={{ a: { result: {} }, b: { result: {} } }}
        radiusM={1000}
        businessLabel="Quán cà phê"
        onRemoveSite={vi.fn()}
        onClear={vi.fn()}
        onExportPdf={vi.fn()}
      />,
    );

    expect(screen.getAllByText('—')).toHaveLength(12);
  });

  it('includes tourism context and scenario label in both screen comparison and printable report', () => {
    const legacyComparisonData = {
      a: {
        result: {
          estimated_population: 65000,
          competitor_count: 18,
          poi_count: 240,
          intersecting_wards: [{ ward_name: 'Phường Thuận Hóa' }],
          tourism_context: {
            nearby_accommodations: 42,
            nearby_attractions: 9,
            estimated_monthly_total_spending_bn: 312.5,
            tourist_share_pct: 68.4,
          },
        },
      },
      b: {
        result: {
          estimated_population: 48000,
          competitor_count: 7,
          poi_count: 110,
          intersecting_wards: [{ ward_name: 'Phường Phú Xuân' }],
          tourism_context: {
            nearby_accommodations: 6,
            nearby_attractions: 31,
            estimated_monthly_total_spending_bn: 205.0,
            tourist_share_pct: 52.1,
          },
        },
      },
    } as unknown as Record<string, ComparisonSiteEntry>;
    render(
      <SiteComparison
        sites={sites}
        data={legacyComparisonData}
        radiusM={1000}
        businessLabel="Quán đặc sản Huế"
        scenarioLabel="Mùa mưa · Ban đêm"
        onRemoveSite={vi.fn()}
        onClear={vi.fn()}
        onExportPdf={vi.fn()}
      />,
    );

    expect(screen.getAllByText(/Mùa mưa · Ban đêm/)).toHaveLength(2);
    expect(screen.getAllByText('Phường Thuận Hóa')).toHaveLength(2);
    expect(screen.getAllByText('42 cơ sở')).toHaveLength(2);
    expect(screen.queryByText('~312,5 tỷ')).toBeNull();
  });

  it('prints user rent only, including zero, with no invented tie winner', () => {
    const result = { estimated_population: 10, competitor_count: 5, poi_count: 100 };
    render(<SiteComparison sites={[{...sites[0], overrides:{monthly_rent_million:0}},sites[1]]}
      data={{a:{result}, b:{result}}} radiusM={500} businessLabel="Cà phê"
      onRemoveSite={vi.fn()} onClear={vi.fn()} onExportPdf={vi.fn()}/>);
    expect(screen.getAllByText(/Thuê bạn nhập 0 tr/)).toHaveLength(2);
    expect(screen.queryByText(/đông dân nhất|ít đối thủ nhất|mùa mưa/)).toBeNull();
  });

  it('derives the readiness banner from readySites instead of selected sites count', () => {
    render(
      <SiteComparison
        sites={sites}
        data={{
          a: { result: { estimated_population: 50000, competitor_count: 10, poi_count: 100 } },
          b: { loading: true },
        }}
        radiusM={1000}
        businessLabel="Quán cà phê"
        onRemoveSite={vi.fn()}
        onClear={vi.fn()}
        onExportPdf={vi.fn()}
      />,
    );

    expect(screen.getByText(/1\/2 điểm đã có dữ liệu/)).toBeTruthy();
    expect(screen.queryByText(/đã sẵn sàng so sánh/)).toBeNull();
  });

  it('prefers center_ward_name over intersecting_wards[0] and labels the row Phường / Xã chứa điểm', () => {
    render(
      <SiteComparison
        sites={sites}
        data={{
          a: {
            result: {
              center_ward_name: 'Phường Vỹ Dạ',
              estimated_population: 55000,
              competitor_count: 12,
              poi_count: 140,
              intersecting_wards: [
                {
                  ward_code: '19789',
                  ward_name: 'Phường Thuận Hóa',
                  overlap_area_km2: 2.1,
                  overlap_pct: 66,
                  ward_official_population: 130000,
                  estimated_population_in_radius: 40000,
                },
              ],
              tourism_context: {
                nearby_accommodations: 15,
                nearby_attractions: 4,
                nearby_fb_count: 30,
                fb_segments: [],
                nearest_landmarks: [],
              },
            },
          },
          b: {
            result: {
              center_ward_name: 'Phường Phú Xuân',
              estimated_population: 48000,
              competitor_count: 9,
              poi_count: 95,
              intersecting_wards: [],
              tourism_context: {
                nearby_accommodations: 8,
                nearby_attractions: 6,
                nearby_fb_count: 20,
                fb_segments: [],
                nearest_landmarks: [],
              },
            },
          },
        }}
        radiusM={1000}
        businessLabel="Quán cà phê"
        onRemoveSite={vi.fn()}
        onClear={vi.fn()}
        onExportPdf={vi.fn()}
      />,
    );

    expect(screen.getAllByText('Phường / Xã chứa điểm')).toHaveLength(2);
    expect(screen.getAllByText('Phường Vỹ Dạ')).toHaveLength(2);
    expect(screen.queryByText('Phường Thuận Hóa')).toBeNull();
  });

  it('waits for all selected sites before showing trade-off summary when 3 sites are selected', () => {
    const threeSites: ComparisonSite[] = [
      ...sites,
      { id: 'c', label: 'C', lat: 16.49, lon: 107.61 },
    ];
    render(
      <SiteComparison
        sites={threeSites}
        data={{
          a: { result: { estimated_population: 60000, competitor_count: 5, poi_count: 100 } },
          b: { result: { estimated_population: 40000, competitor_count: 15, poi_count: 80 } },
          c: { loading: true },
        }}
        radiusM={1000}
        businessLabel="Quán cà phê"
        onRemoveSite={vi.fn()}
        onClear={vi.fn()}
        onExportPdf={vi.fn()}
      />,
    );

    expect(screen.getByText('2/3 điểm đã có dữ liệu · đang chờ các điểm còn lại...')).toBeTruthy();
    expect(screen.queryByText(/đông dân nhất|ít đối thủ nhất/)).toBeNull();
  });

  it('shows failed-site readiness message instead of waiting text when a site fails', () => {
    render(
      <SiteComparison
        sites={sites}
        data={{
          a: { result: { estimated_population: 60000, competitor_count: 5, poi_count: 100 } },
          b: { error: 'Không thể tải dữ liệu' },
        }}
        radiusM={1000}
        businessLabel="Quán cà phê"
        onRemoveSite={vi.fn()}
        onRetrySite={vi.fn()}
        onClear={vi.fn()}
        onExportPdf={vi.fn()}
      />,
    );

    expect(
      screen.getByText('1/2 điểm đã có dữ liệu · 1 điểm gặp lỗi — bấm Thử lại trong bảng.'),
    ).toBeTruthy();
    expect(screen.queryByText(/đang chờ các điểm còn lại/)).toBeNull();
    expect((screen.getByRole('button', { name: 'In / Lưu PDF' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows failed-site readiness message even when only a single site is selected', () => {
    render(
      <SiteComparison
        sites={[sites[0]]}
        data={{ a: { error: 'Không thể tải dữ liệu' } }}
        radiusM={1000}
        businessLabel="Quán cà phê"
        onRemoveSite={vi.fn()}
        onRetrySite={vi.fn()}
        onClear={vi.fn()}
        onExportPdf={vi.fn()}
      />,
    );

    expect(
      screen.getByText('0/1 điểm đã có dữ liệu · 1 điểm gặp lỗi — bấm Thử lại trong bảng.'),
    ).toBeTruthy();
    expect(screen.queryByText(/Đã chọn 1\/3 điểm/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'In / Lưu PDF' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
