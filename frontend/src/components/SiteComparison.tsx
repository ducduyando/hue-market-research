import React from 'react';
import { Download, X } from 'lucide-react';
import type { FinanceOverrides } from '../types/gis';

export interface ComparisonSite {
  id: string;
  label: string;
  lat: number;
  lon: number;
  overrides?: FinanceOverrides;
}

interface SiteComparisonProps {
  sites: ComparisonSite[];
  data: Record<string, { result?: any; loading?: boolean; error?: string }>;
  radiusM: number;
  businessLabel: string;
  scenarioLabel?: string;
  onRemoveSite: (id: string) => void;
  onRetrySite?: (id: string) => void;
  onClear: () => void;
  onExportPdf: () => void;
}

const SITE_DOT_COLORS: Record<string, string> = {
  A: 'bg-blue-700',
  B: 'bg-emerald-600',
  C: 'bg-violet-600',
};

interface MetricDef {
  key: string;
  label: string;
  getValue: (result: any) => unknown;
  format: (value: any) => string;
  render?: (result: any) => React.ReactNode;
}

const CORE_METRICS: MetricDef[] = [
  {
    key: 'estimated_population',
    label: 'Dân số ước tính',
    getValue: (r) => r?.estimated_population,
    format: (value: number) => `~${value.toLocaleString('vi-VN')}`,
  },
  {
    key: 'competitor_count',
    label: 'Đối thủ',
    getValue: (r) => r?.competitor_count,
    format: (value: number) => value.toLocaleString('vi-VN'),
  },
  {
    key: 'poi_count',
    label: 'POI',
    getValue: (r) => r?.poi_count,
    format: (value: number) => value.toLocaleString('vi-VN'),
  },
];

const TOURISM_METRICS: MetricDef[] = [
  {
    key: 'primary_ward',
    label: 'Khu vực chính',
    getValue: (r) => r?.intersecting_wards?.[0]?.ward_name,
    format: (value: string) => value,
  },
  {
    key: 'nearby_accommodations',
    label: 'Chỗ ở gần đó',
    getValue: (r) => r?.tourism_context?.nearby_accommodations,
    format: (value: number) => `${value.toLocaleString('vi-VN')} cơ sở`,
  },
  {
    key: 'nearby_attractions',
    label: 'Điểm tham quan',
    getValue: (r) => r?.tourism_context?.nearby_attractions,
    format: (value: number) => `${value.toLocaleString('vi-VN')} điểm`,
  },
  {
    key: 'monthly_spending',
    label: 'Sức mua ước tính/tháng',
    getValue: (r) => r?.tourism_context?.estimated_monthly_total_spending_bn,
    format: (value: number) => `~${value.toLocaleString('vi-VN')} tỷ`,
  },
  {
    key: 'tourist_share',
    label: 'Tỷ trọng từ du lịch',
    getValue: (r) => r?.tourism_context?.tourist_share_pct,
    format: (value: number) => `${value.toLocaleString('vi-VN')}%`,
  },
];

function fmtSignedMillion(value: number): string {
  const normalized = Math.abs(value) < 0.05 ? 0 : value;
  const prefix = normalized > 0 ? '+' : '';
  return `${prefix}${normalized.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;
}

const FINANCIAL_METRICS: MetricDef[] = [
  {
    key: 'suggested_rent',
    label: 'Thuê tham khảo/tháng',
    getValue: (r) => (r?.unit_economics?.status === 'calculated' ? r?.unit_economics?.assumptions?.monthly_rent_million : undefined),
    format: (value: number) => `~${Math.round(value).toLocaleString('vi-VN')} tr`,
  },
  {
    key: 'break_even_daily',
    label: 'Hòa vốn mỗi ngày',
    getValue: (r) => {
      const ue = r?.unit_economics;
      if (ue?.status !== 'calculated') return undefined;
      if (ue.mode === 'rooms') {
        const occ = ue.break_even?.occupancy_pct;
        if (typeof occ !== 'number' || !Number.isFinite(occ)) return undefined;
        return occ > 100
          ? '>100% phòng'
          : `${occ.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}% phòng`;
      }
      const orders = ue.break_even?.orders_per_day;
      if (typeof orders !== 'number' || !Number.isFinite(orders)) return undefined;
      return `${orders.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} đơn/ng`;
    },
    format: (value: string) => value,
  },
  {
    key: 'rainy_survival',
    label: 'Gồng mùa mưa (T9–T12)',
    getValue: (r) => {
      const ue = r?.unit_economics;
      if (ue?.status !== 'calculated') return undefined;
      const cf = ue.rainy?.cashflow_million;
      const reserve = ue.capital?.reserve_million;
      if (typeof cf !== 'number' || !Number.isFinite(cf) || typeof reserve !== 'number' || !Number.isFinite(reserve)) {
        return undefined;
      }
      return `${fmtSignedMillion(cf)} tr/th · Dự phòng ${Math.round(reserve).toLocaleString('vi-VN')} tr`;
    },
    format: (value: string) => value,
    render: (r) => {
      const ue = r?.unit_economics;
      if (ue?.status !== 'calculated') return '—';
      const cf = ue.rainy?.cashflow_million;
      const reserve = ue.capital?.reserve_million;
      if (typeof cf !== 'number' || !Number.isFinite(cf) || typeof reserve !== 'number' || !Number.isFinite(reserve)) {
        return '—';
      }
      return (
        <span className="inline-flex flex-col leading-tight">
          <span className={cf >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
            {fmtSignedMillion(cf)} tr/th
          </span>
          <span className="text-[10px] font-normal text-slate-500">
            Dự phòng {Math.round(reserve).toLocaleString('vi-VN')} tr
          </span>
        </span>
      );
    },
  },
];

function formatCellValue(metric: MetricDef, result: any): string {
  const val = metric.getValue(result);
  if (typeof val === 'string' && val.trim().length > 0) return metric.format(val);
  if (typeof val === 'number' && Number.isFinite(val)) return metric.format(val);
  return '—';
}

function findUniqueExtreme(
  candidates: ComparisonSite[],
  getNumeric: (site: ComparisonSite) => number | null | undefined,
  mode: 'max' | 'min',
): { site: ComparisonSite; value: number } | null {
  const valid = candidates
    .map((site) => ({ site, value: getNumeric(site) }))
    .filter((item): item is { site: ComparisonSite; value: number } => (
      typeof item.value === 'number' && Number.isFinite(item.value)
    ));
  if (valid.length < 2) return null;
  const target = mode === 'max'
    ? Math.max(...valid.map((item) => item.value))
    : Math.min(...valid.map((item) => item.value));
  const winners = valid.filter((item) => Math.abs(item.value - target) < 1e-9);
  return winners.length === 1 ? winners[0] : null;
}

export const SiteComparison: React.FC<SiteComparisonProps> = ({
  sites,
  data,
  radiusM,
  businessLabel,
  scenarioLabel,
  onRemoveSite,
  onRetrySite,
  onClear,
  onExportPdf,
}) => {
  const readySites = sites.filter((site) => Boolean(data[site.id]?.result));
  const canExport = sites.length >= 2 && readySites.length === sites.length;
  const radiusLabel = radiusM >= 1000 ? `${(radiusM / 1000).toLocaleString('vi-VN')} km` : `${radiusM} m`;
  const hasTourismContext = sites.some((site) => Boolean(data[site.id]?.result?.tourism_context));
  const hasFinancialMetrics = sites.some((site) => data[site.id]?.result?.unit_economics?.status === 'calculated');

  const metricGroups: Array<{ key: string; title: string; metrics: MetricDef[] }> = [
    { key: 'core', title: 'Thị trường', metrics: CORE_METRICS },
    ...(hasTourismContext ? [{ key: 'tourism', title: 'Du lịch', metrics: TOURISM_METRICS }] : []),
    ...(hasFinancialMetrics ? [{ key: 'finance', title: 'Tài chính', metrics: FINANCIAL_METRICS }] : []),
  ];
  const activeMetrics = metricGroups.flatMap((group) => group.metrics);

  // Short trade-off summary when >= 2 sites are ready (never pick an arbitrary tie winner!)
  let tradeoffSummary = '';
  if (readySites.length >= 2) {
    const popWinner = findUniqueExtreme(readySites, (s) => data[s.id]?.result?.estimated_population, 'max');
    const compWinner = findUniqueExtreme(readySites, (s) => data[s.id]?.result?.competitor_count, 'min');
    const accomWinner = hasTourismContext
      ? findUniqueExtreme(readySites, (s) => data[s.id]?.result?.tourism_context?.nearby_accommodations, 'max')
      : null;
    const sitesWithEconomics = readySites.filter(
      (site) => data[site.id]?.result?.unit_economics?.status === 'calculated'
        && typeof data[site.id]?.result?.unit_economics?.rainy?.cashflow_million === 'number'
        && Number.isFinite(data[site.id]?.result?.unit_economics?.rainy?.cashflow_million),
    );
    const rainyWinner = sitesWithEconomics.length >= 2
      ? findUniqueExtreme(
          sitesWithEconomics,
          (s) => data[s.id]?.result?.unit_economics?.rainy?.cashflow_million,
          'max',
        )
      : null;

    const parts: string[] = [];
    if (popWinner) parts.push(`Điểm ${popWinner.site.label} đông dân nhất`);
    if (compWinner) parts.push(`Điểm ${compWinner.site.label} ít đối thủ nhất`);
    if (accomWinner && accomWinner.value > 0) {
      parts.push(`Điểm ${accomWinner.site.label} nhiều chỗ ở du lịch nhất`);
    }
    if (rainyWinner) {
      parts.push(
        rainyWinner.value >= 0
          ? `Điểm ${rainyWinner.site.label} dễ gồng mùa mưa nhất`
          : `Điểm ${rainyWinner.site.label} lỗ mùa mưa ít nhất`,
      );
    }
    tradeoffSummary = parts.join(' · ');
  }

  return (
    <section className="space-y-3" data-testid="site-comparison">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] leading-relaxed text-slate-600">
          Bấm bản đồ để chọn 2–3 điểm cùng bán kính {radiusLabel} · {businessLabel}.
          {scenarioLabel ? ` Kịch bản: ${scenarioLabel}.` : ''}
        </p>
        {sites.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="shrink-0 rounded px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100"
          >
            Xóa điểm
          </button>
        )}
      </div>

      <div className="rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-2 text-[11px] text-sky-900">
        {sites.length < 2
          ? `Đã chọn ${sites.length}/3 điểm · chọn thêm ít nhất ${2 - sites.length} điểm trên bản đồ để so sánh.`
          : readySites.length < 2
            ? `${readySites.length}/${sites.length} điểm đã có dữ liệu · chờ ít nhất 2 điểm sẵn sàng để so sánh.`
            : tradeoffSummary || `${readySites.length}/${sites.length} điểm đã sẵn sàng so sánh.`}
      </div>

      {sites.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className={`w-full text-[11px] ${sites.length > 2 ? 'min-w-[420px]' : 'min-w-[310px]'}`}>
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="sticky left-0 bg-slate-50 px-2 py-1.5 text-left font-medium">Chỉ số</th>
                {sites.map((site) => (
                  <th key={site.id} className="min-w-[96px] px-2 py-1.5 text-left font-medium">
                    <div className="flex items-center justify-between gap-1">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className={`inline-block h-2 w-2 rounded-full ${SITE_DOT_COLORS[site.label] || 'bg-blue-700'}`}
                        />
                        <span>Điểm {site.label}</span>
                      </span>
                      <button
                        type="button"
                        aria-label={`Xóa điểm ${site.label}`}
                        onClick={() => onRemoveSite(site.id)}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {metricGroups.map((group) => (
                <React.Fragment key={group.key}>
                  <tr className="bg-slate-50/70">
                    <th
                      colSpan={sites.length + 1}
                      className="px-2 py-1 text-left text-[10px] font-semibold uppercase tracking-wide text-slate-500"
                    >
                      {group.title}
                    </th>
                  </tr>
                  {group.metrics.map((metric) => (
                    <tr key={metric.key}>
                      <th className="sticky left-0 bg-white px-2 py-2 text-left font-medium text-slate-700">
                        {metric.label}
                      </th>
                      {sites.map((site) => {
                        const item = data[site.id];
                        return (
                          <td key={site.id} className="px-2 py-2 font-semibold text-slate-900">
                            {item?.loading
                              ? 'Đang tính…'
                              : item?.error
                                ? (
                                  <span className="inline-flex flex-col items-start gap-1 font-normal text-rose-700">
                                    <span>Lỗi: {item.error}</span>
                                    {onRetrySite && metric.key === 'estimated_population' && (
                                      <button
                                        type="button"
                                        onClick={() => onRetrySite(site.id)}
                                        className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-800 hover:bg-rose-100"
                                      >
                                        Thử lại
                                      </button>
                                    )}
                                  </span>
                                )
                                : metric.render
                                  ? metric.render(item?.result)
                                  : formatCellValue(metric, item?.result)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {sites.some((site) => data[site.id]?.result?.is_partially_outside_province) && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2 text-[10px] text-amber-900">
          Lưu ý vùng biên: một số vòng tròn khảo sát nằm một phần ngoài địa giới TP. Huế (biển/tỉnh lân cận).
        </div>
      )}

      <button
        type="button"
        onClick={onExportPdf}
        disabled={!canExport}
        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-800 px-3 py-2 text-xs font-medium text-white hover:bg-blue-900 disabled:cursor-not-allowed disabled:bg-slate-300"
      >
        <Download className="h-3.5 w-3.5" />
        In / Lưu PDF
      </button>

      {canExport && (
        <section id="site-comparison-print" className="hidden print:block">
          <h1 className="text-xl font-bold text-slate-900">Báo cáo So sánh Vị trí Đầu tư — TP. Huế</h1>
          <p className="mb-3 text-sm text-slate-600">
            Bán kính: {radiusLabel} · Mô hình: {businessLabel}
            {scenarioLabel ? ` · Kịch bản du lịch: ${scenarioLabel}` : ''} · {new Date().toLocaleDateString('vi-VN')}
          </p>
          {tradeoffSummary && (
            <p className="mb-3 rounded border border-slate-300 bg-slate-50 p-2 text-sm font-medium text-slate-800">
              Tóm tắt nhanh: {tradeoffSummary}
            </p>
          )}
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className="border border-slate-300 p-2 text-left">Chỉ số</th>
                {sites.map((site) => (
                  <th key={site.id} className="border border-slate-300 p-2 text-left">
                    Điểm {site.label}<br />
                    {site.lat.toFixed(5)}, {site.lon.toFixed(5)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {activeMetrics.map((metric) => (
                <tr key={metric.key}>
                  <th className="border border-slate-300 p-2 text-left">{metric.label}</th>
                  {sites.map((site) => (
                    <td key={site.id} className="border border-slate-300 p-2">
                      {formatCellValue(metric, data[site.id]?.result)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {sites.some((site) => data[site.id]?.result?.is_partially_outside_province) && (
            <p className="mt-3 text-xs text-amber-900">
              Cảnh báo vùng biên: có điểm khảo sát mở rộng một phần ra ngoài ranh giới hành chính TP. Huế.
            </p>
          )}
          <p className="mt-3 text-xs text-slate-600">
            Lưu ý: Dân số và sức mua là ước tính minh họa theo giả định du lịch và diện tích giao cắt (không phải doanh thu cam kết); cần khảo sát thêm giá thuê mặt bằng, lưu lượng giao thông và mùa mưa thực tế.
          </p>
        </section>
      )}
    </section>
  );
};
