import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SiteComparison, type ComparisonSite } from './SiteComparison';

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
    render(
      <SiteComparison
        sites={sites}
        data={{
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
        }}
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
    expect(screen.getAllByText('~312,5 tỷ')).toHaveLength(2);
  });

  it('renders financial rows and rainy-season trade-off summary in both screen and print DOM', () => {
    render(
      <SiteComparison
        sites={sites}
        data={{
          a: {
            result: {
              estimated_population: 65000,
              competitor_count: 18,
              poi_count: 240,
              unit_economics: {
                status: 'calculated',
                mode: 'orders',
                assumptions: { monthly_rent_million: 45 },
                break_even: { revenue_million: 91.7, orders_per_day: 77, occupancy_pct: null },
                rainy: { retention_pct: 50, revenue_million: 50, cashflow_million: -11.8, four_month_deficit_million: 47.2 },
                capital: { deposit_million: 90, reserve_million: 165, required_million: 435 },
              },
            },
          },
          b: {
            result: {
              estimated_population: 48000,
              competitor_count: 7,
              poi_count: 110,
              unit_economics: {
                status: 'calculated',
                mode: 'rooms',
                assumptions: { monthly_rent_million: 28 },
                break_even: { revenue_million: 60.5, orders_per_day: null, occupancy_pct: 52.9 },
                rainy: { retention_pct: 60, revenue_million: 80, cashflow_million: 14.1, four_month_deficit_million: 0 },
                capital: { deposit_million: 56, reserve_million: 120, required_million: 376 },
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

    expect(screen.getAllByText('Thuê tham khảo/tháng')).toHaveLength(2);
    expect(screen.getAllByText('Hòa vốn mỗi ngày')).toHaveLength(2);
    expect(screen.getAllByText('Gồng mùa mưa (T9–T12)')).toHaveLength(2);
    expect(screen.getAllByText('~45 tr')).toHaveLength(2);
    expect(screen.getAllByText('77,0 đơn/ng')).toHaveLength(2);
    expect(screen.getAllByText('52,9% phòng')).toHaveLength(2);
    expect(screen.getByText('-11,8 tr/th · Dự phòng 165 tr')).toBeTruthy();
    expect(screen.getByText('+14,1 tr/th · Dự phòng 120 tr')).toBeTruthy();
    expect(screen.getAllByText(/Điểm B dễ gồng mùa mưa nhất/)).toHaveLength(2);
  });

  it('does not declare arbitrary winners on ties and words all-negative rainy cashflow honestly', () => {
    render(
      <SiteComparison
        sites={sites}
        data={{
          a: {
            result: {
              estimated_population: 50000,
              competitor_count: 10,
              poi_count: 100,
              unit_economics: {
                status: 'calculated',
                mode: 'orders',
                assumptions: { monthly_rent_million: 30 },
                break_even: { revenue_million: 80, orders_per_day: 60, occupancy_pct: null },
                rainy: { retention_pct: 50, revenue_million: 45, cashflow_million: -22.4, four_month_deficit_million: 89.6 },
                capital: { deposit_million: 90, reserve_million: 150, required_million: 420 },
              },
            },
          },
          b: {
            result: {
              estimated_population: 50000,
              competitor_count: 10,
              poi_count: 120,
              unit_economics: {
                status: 'calculated',
                mode: 'orders',
                assumptions: { monthly_rent_million: 20 },
                break_even: { revenue_million: 70, orders_per_day: 52, occupancy_pct: null },
                rainy: { retention_pct: 55, revenue_million: 52, cashflow_million: -8.1, four_month_deficit_million: 32.4 },
                capital: { deposit_million: 60, reserve_million: 120, required_million: 360 },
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

    expect(screen.queryByText(/đông dân nhất/)).toBeNull();
    expect(screen.queryByText(/ít đối thủ nhất/)).toBeNull();
    expect(screen.getAllByText(/Điểm B lỗ mùa mưa ít nhất/)).toHaveLength(2);
    expect(screen.queryByText(/dễ gồng mùa mưa nhất/)).toBeNull();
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
});
