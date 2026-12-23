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
});
