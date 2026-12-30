import React from 'react';
import { Download, X } from 'lucide-react';
import type {
  CompareOverlapResponse,
  FinanceOverrides,
  Premises,
  RadiusAnalysisResponse,
  TravelMode,
} from '../types/gis';
import { describePremises } from '../utils/marketPotential';

export interface ComparisonSite {
  id: string;
  label: string;
  lat: number;
  lon: number;
  overrides?: FinanceOverrides;
  premises?: Premises;
}

export interface ComparisonSiteEntry {
  result?: Partial<RadiusAnalysisResponse>;
  loading?: boolean;
  error?: string;
}

interface SiteComparisonProps {
  sites: ComparisonSite[];
  data: Record<string, ComparisonSiteEntry>;
  radiusM: number;
  travelMode?: TravelMode;
  travelMinutes?: number;
  overlapData?: CompareOverlapResponse | null;
  overlapLoading?: boolean;
  overlapError?: string | null;
  onRetryOverlap?: () => void;
  businessLabel: string;
  scenarioLabel?: string;
  duplicateNotice?: string | null;
  onRemoveSite: (id: string) => void;
  onRetrySite?: (id: string) => void;
  onClear: () => void;
  onExportPdf: () => void;
}

const SITE_DOT_COLORS: Record<string, string> = {
  A: 'bg-teal-700',
  B: 'bg-amber-600',
  C: 'bg-violet-600',
};

type MetricValue = number | string | undefined;

interface MetricDef {
  key: string;
  label: string;
  bestMode?: 'max' | 'min';
  getValue: (result?: Partial<RadiusAnalysisResponse>) => MetricValue;
  format: (value: number | string) => string;
  render?: (result?: Partial<RadiusAnalysisResponse>) => React.ReactNode;
}

const CORE_METRICS: MetricDef[] = [
  {
    key: 'estimated_population',
    label: 'Dân số ước tính',
    bestMode: 'max',
    getValue: (r) => r?.estimated_population,
    format: (value) => `~${Number(value).toLocaleString('vi-VN')}`,
  },
  {
    key: 'competitor_count',
    label: 'Đối thủ',
    bestMode: 'min',
    getValue: (r) => r?.competitor_count,
    format: (value) => value === 0 ? 'Chưa ghi nhận' : Number(value).toLocaleString('vi-VN'),
  },
  {
    key: 'poi_count',
    label: 'POI',
    bestMode: 'max',
    getValue: (r) => r?.poi_count,
    format: (value) => Number(value).toLocaleString('vi-VN'),
  },
];

const ROAD_CONTEXT_METRIC: MetricDef = {
  key: 'road_context',
  label: 'Đường gần nhất',
  getValue: (r) => {
    const rc = r?.road_context;
    if (!rc) return undefined;
    const base = rc.road_class_vi || rc.road_class || rc.nearest_road_name;
    if (!base) return undefined;
    const dist =
      typeof rc.distance_m === 'number' && Number.isFinite(rc.distance_m)
        ? ` (~${Math.round(rc.distance_m)} m)`
        : '';
    return rc.oneway ? `${base}${dist} · 1 chiều` : `${base}${dist}`;
  },
  format: (value) => String(value),
};

const TOURISM_METRICS: MetricDef[] = [
  {
    key: 'primary_ward',
    label: 'Phường / Xã chứa điểm',
    getValue: (r) => r?.center_ward_name || r?.intersecting_wards?.[0]?.ward_name,
    format: (value) => String(value),
  },
  {
    key: 'nearby_accommodations',
    label: 'Chỗ ở gần đó',
    bestMode: 'max',
    getValue: (r) => r?.tourism_context?.nearby_accommodations,
    format: (value) => `${Number(value).toLocaleString('vi-VN')} cơ sở`,
  },
  {
    key: 'nearby_attractions',
    label: 'Điểm tham quan',
    bestMode: 'max',
    getValue: (r) => r?.tourism_context?.nearby_attractions,
    format: (value) => `${Number(value).toLocaleString('vi-VN')} điểm`,
  },
];

function formatCellValue(metric: MetricDef, result?: Partial<RadiusAnalysisResponse>): string {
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
  travelMode = 'radius',
  travelMinutes = 10,
  overlapData = null,
  overlapLoading = false,
  overlapError = null,
  onRetryOverlap,
  businessLabel,
  scenarioLabel,
  duplicateNotice = null,
  onRemoveSite,
  onRetrySite,
  onClear,
  onExportPdf,
}) => {
  const siteNote = (site: ComparisonSite) => [
    describePremises(site.premises, site.overrides?.monthly_rent_million),
    site.overrides?.monthly_rent_million != null && 'Thuê bạn nhập ' + site.overrides.monthly_rent_million.toLocaleString('vi-VN') + ' tr/tháng',
  ].filter(Boolean).join(' · ');

  const readySites = sites.filter((site) => Boolean(data[site.id]?.result));
  const failedSites = sites.filter((site) => Boolean(data[site.id]?.error));
  const allSitesReady = sites.length >= 2 && readySites.length === sites.length;
  const canCompareCompetitors = readySites.every(({ id }) => {
    const result = data[id]?.result;
    return (result?.poi_count ?? 0) >= 5 && (result?.competitor_count ?? 0) > 0;
  });
  const canExport = allSitesReady && !overlapLoading;
  const hasFallback = Boolean(overlapData?.has_fallback)
    || readySites.some((site) => Boolean(data[site.id]?.result?.isochrone_fallback));
  const radiusLabel = radiusM >= 1000 ? `${(radiusM / 1000).toLocaleString('vi-VN')} km` : `${radiusM} m`;
  const catchmentLabel = travelMode === 'walk'
    ? `Đi bộ ${travelMinutes} phút`
    : travelMode === 'motorbike'
      ? `Đi xe máy ${travelMinutes} phút`
      : `Bán kính ${radiusLabel}`;
  const hasTourismContext = sites.some((site) => Boolean(data[site.id]?.result?.tourism_context));
  const hasRoadContext = sites.some((site) => Boolean(data[site.id]?.result?.road_context));
  const coreMetrics = hasRoadContext ? [...CORE_METRICS, ROAD_CONTEXT_METRIC] : CORE_METRICS;
  const metricGroups: Array<{ key: string; title: string; metrics: MetricDef[] }> = [
    { key: 'core', title: 'Thị trường', metrics: coreMetrics },
    ...(hasTourismContext ? [{ key: 'tourism', title: 'Du lịch', metrics: TOURISM_METRICS }] : []),
  ];
  const activeMetrics = metricGroups.flatMap((group) => group.metrics);
  const populationMethods = Array.from(new Set(readySites
    .map((site) => data[site.id]?.result?.population_estimation_method?.trim())
    .filter((method): method is string => Boolean(method))));

  const overlapBadgeClass = (pct: number) => (
    pct < 15
      ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
      : pct < 40
        ? 'bg-amber-100 text-amber-800 border-amber-200'
        : 'bg-rose-100 text-rose-800 border-rose-200'
  );

  // Short trade-off summary ONLY when all selected sites are ready (never pick an arbitrary tie winner!)
  let tradeoffSummary = '';
  if (allSitesReady) {
    const popWinner = findUniqueExtreme(readySites, (s) => data[s.id]?.result?.estimated_population, 'max');
    const compWinner = canCompareCompetitors
      ? findUniqueExtreme(readySites, (s) => data[s.id]?.result?.competitor_count, 'min')
      : null;
    const accomWinner = hasTourismContext
      ? findUniqueExtreme(readySites, (s) => data[s.id]?.result?.tourism_context?.nearby_accommodations, 'max')
      : null;
    const parts: string[] = [];
    if (popWinner) parts.push(`Điểm ${popWinner.site.label} đông dân nhất`);
    if (compWinner) parts.push(`Điểm ${compWinner.site.label} ít đối thủ nhất`);
    if (accomWinner && accomWinner.value > 0) {
      parts.push(`Điểm ${accomWinner.site.label} nhiều chỗ ở du lịch nhất`);
    }
    tradeoffSummary = parts.join(' · ');
  }

  return (
    <section className="space-y-3" data-testid="site-comparison">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] leading-relaxed text-slate-600">
          Bấm bản đồ để chọn 2–3 điểm cùng {catchmentLabel.toLowerCase()} · {businessLabel}.
          {scenarioLabel ? ` Kịch bản: ${scenarioLabel}.` : ''}
        </p>
        {sites.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="shrink-0 rounded-lg px-2 py-1 text-[11px] font-medium text-teal-800 hover:bg-teal-50"
          >
            Xóa điểm
          </button>
        )}
      </div>

      {duplicateNotice && (
        <div
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-900"
        >
          {duplicateNotice}
        </div>
      )}

      <div className="rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-[11px] font-medium text-teal-950">
        {failedSites.length > 0
          ? `${readySites.length}/${sites.length} điểm đã có dữ liệu · ${failedSites.length} điểm gặp lỗi — bấm Thử lại trong bảng.`
          : sites.length < 2
            ? `Đã chọn ${sites.length}/3 điểm · chọn thêm ít nhất ${2 - sites.length} điểm trên bản đồ để so sánh.`
            : readySites.length < sites.length
              ? `${readySites.length}/${sites.length} điểm đã có dữ liệu · đang chờ các điểm còn lại...`
              : tradeoffSummary || `${readySites.length}/${sites.length} điểm đã sẵn sàng so sánh.`}
      </div>

      {allSitesReady && (overlapLoading || overlapError || overlapData) && (
        <div
          data-testid="overlap-summary"
          className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-1.5 text-[11px]"
        >
          <div className="font-semibold text-teal-950">Độ phủ ròng &amp; Trùng vùng khách</div>
          {overlapLoading && !overlapData ? (
            <div className="text-slate-500">Đang tính độ trùng vùng giữa các điểm...</div>
          ) : overlapError && !overlapLoading ? (
            <div className="flex items-start justify-between gap-2 text-rose-700" role="alert">
              <span>{overlapError}</span>
              {onRetryOverlap && (
                <button
                  type="button"
                  onClick={onRetryOverlap}
                  className="shrink-0 rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10.5px] font-medium text-rose-800 hover:bg-rose-100"
                >
                  Thử lại
                </button>
              )}
            </div>
          ) : overlapData ? (
            <>
              <div className="flex items-center justify-between gap-2 tabular-nums">
                <span className="text-slate-600">Dân số phủ ròng (không trùng):</span>
                <span className="font-bold text-teal-950">
                  ~{Number(overlapData.net_estimated_population).toLocaleString('vi-VN')} người
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 tabular-nums">
                <span className="text-slate-600">
                  Độ trùng vùng: <b className="text-slate-900">{Number(overlapData.overlap_pct).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%</b>
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${overlapBadgeClass(overlapData.overlap_pct)}`}
                >
                  {overlapData.assessment}
                </span>
              </div>
              {overlapData.pairs.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5 tabular-nums">
                  {overlapData.pairs.map((pair, idx) => (
                    <span
                      key={`${pair.from_label}__${pair.to_label}__${idx}`}
                      className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-700"
                    >
                      {pair.from_label}–{pair.to_label}: {Number(pair.overlap_pct).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%
                    </span>
                  ))}
                </div>
              )}
              <p className="text-[10px] leading-snug text-slate-500 pt-0.5">
                {overlapData.overlap_method_note || 'Tỷ lệ trùng chung tính bằng diện tích phủ bởi từ 2 điểm trở lên chia tổng diện tích phủ ròng (dân số trùng tính trên cùng vùng phủ ≥2 điểm); từng cặp tính trên diện tích vùng nhỏ hơn.'}
              </p>
            </>
          ) : null}
        </div>
      )}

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
                          className={`inline-block h-2.5 w-2.5 rounded-full ${SITE_DOT_COLORS[site.label] || 'bg-teal-700'}`}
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
                    {siteNote(site) && <div className="mt-1 break-words text-[10px] font-normal text-slate-500">{siteNote(site)}</div>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {metricGroups.map((group) => (
                <React.Fragment key={group.key}>
                  <tr className="bg-teal-50/40">
                    <th
                      colSpan={sites.length + 1}
                      className="px-2 py-1 text-left text-[10px] font-semibold uppercase tracking-wide text-teal-900"
                    >
                      {group.title}
                    </th>
                  </tr>
                  {group.metrics.map((metric) => {
                    const uniqueWinner =
                      metric.bestMode
                      && allSitesReady
                      && !(metric.key === 'competitor_count' && !canCompareCompetitors)
                        ? findUniqueExtreme(readySites, (s) => {
                            const v = metric.getValue(data[s.id]?.result);
                            return typeof v === 'number' && Number.isFinite(v) ? v : null;
                          }, metric.bestMode)
                        : null;
                    return (
                      <tr key={metric.key}>
                        <th className="sticky left-0 bg-white px-2 py-2 text-left font-medium text-slate-700">
                          {metric.label}
                        </th>
                        {sites.map((site) => {
                          const item = data[site.id];
                          const isBest = uniqueWinner?.site.id === site.id;
                          return (
                            <td
                              key={site.id}
                              className={`px-2 py-2 font-semibold ${isBest ? 'bg-teal-50/70 text-teal-900' : 'text-slate-900'}`}
                            >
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
                    );
                  })}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {hasFallback && (
        <div
          role="alert"
          data-testid="comparison-fallback-banner"
          className="rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-2 text-[10.5px] font-medium text-amber-950"
        >
          Một số điểm thưa dữ liệu đường OSM nên hệ thống tạm dùng bán kính tham chiếu ước tính.
        </div>
      )}

      {sites.some((site) => data[site.id]?.result?.is_partially_outside_province) && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2 text-[10px] text-amber-900">
          Lưu ý vùng biên: một số vùng khảo sát nằm một phần ngoài địa giới TP. Huế (biển/tỉnh lân cận).
        </div>
      )}

      <button
        type="button"
        onClick={onExportPdf}
        disabled={!canExport}
        className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-teal-800 px-3 py-2.5 text-xs font-semibold text-white hover:bg-teal-900 disabled:cursor-not-allowed disabled:bg-slate-300 transition-colors"
      >
        <Download className="h-3.5 w-3.5" />
        In / Lưu PDF
      </button>

      {canExport && (
        <section id="site-comparison-print" className="hidden print:block">
          <h1 className="text-xl font-bold text-slate-900">Báo cáo So sánh Vị trí Khảo sát — TP. Huế</h1>
          <p className="mb-3 text-sm text-slate-600">
            {catchmentLabel} · Mô hình: {businessLabel}
            {scenarioLabel ? ` · Kịch bản du lịch: ${scenarioLabel}` : ''} · {new Date().toLocaleDateString('vi-VN')}
          </p>
          {overlapError ? (
            <p className="mb-3 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
              Độ trùng vùng khách: chưa tính được do lỗi kết nối.
            </p>
          ) : overlapData ? (
            <div className="mb-3 rounded border border-slate-300 bg-slate-50 p-2 text-sm text-slate-800">
              <p>
                Dân số phủ ròng (không trùng): ~{Number(overlapData.net_estimated_population).toLocaleString('vi-VN')} người · Độ trùng vùng: {Number(overlapData.overlap_pct).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}% ({overlapData.assessment})
              </p>
              <p className="mt-1 text-xs text-slate-600">
                {overlapData.overlap_method_note || 'Tỷ lệ trùng chung tính bằng diện tích phủ bởi từ 2 điểm trở lên chia tổng diện tích phủ ròng (dân số trùng tính trên cùng vùng phủ ≥2 điểm); từng cặp tính trên diện tích vùng nhỏ hơn.'}
              </p>
            </div>
          ) : null}
          {tradeoffSummary && (
            <p className="mb-3 rounded border border-teal-300 bg-teal-50 p-2 text-sm font-medium text-teal-950">
              Tóm tắt nhanh: {tradeoffSummary}
            </p>
          )}
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className="border border-slate-300 bg-slate-50 p-2 text-left">Chỉ số</th>
                {sites.map((site) => (
                  <th key={site.id} className="border border-slate-300 bg-slate-50 p-2 text-left">
                    Điểm {site.label}<br />
                    <span className="font-normal text-xs">{site.lat.toFixed(5)}, {site.lon.toFixed(5)}</span>
                    {siteNote(site) && <><br /><span className="font-normal text-xs">{siteNote(site)}</span></>}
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
          {hasFallback && (
            <p className="mt-3 text-xs font-medium text-amber-900">
              Một số điểm thưa dữ liệu đường OSM nên hệ thống tạm dùng bán kính tham chiếu ước tính.
            </p>
          )}
          {sites.some((site) => data[site.id]?.result?.is_partially_outside_province) && (
            <p className="mt-3 text-xs text-amber-900">
              Cảnh báo vùng biên: có điểm khảo sát mở rộng một phần ra ngoài ranh giới hành chính TP. Huế.
            </p>
          )}
          <p className="mt-3 text-xs text-slate-600">
            {populationMethods.length > 0
              ? `Phương pháp dân số: ${populationMethods.join(' · ')} `
              : 'Dân số là giá trị ước tính; phương pháp chưa có trong dữ liệu trả về. '}
            Giá thuê và ghi chú mặt bằng do bạn nhập.
          </p>
        </section>
      )}
    </section>
  );
};
