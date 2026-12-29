import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Info,
  Landmark,
  Search,
  SlidersHorizontal,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { TourismOverviewResponse } from '../types/gis';

interface TourismPanelProps {
  data: TourismOverviewResponse | null;
  loading: boolean;
  season: 'all' | 'peak' | 'rainy';
  onChangeSeason: (season: 'all' | 'peak' | 'rainy') => void;
  timeOfDay: 'all' | 'day' | 'night';
  onChangeTimeOfDay: (time: 'all' | 'day' | 'night') => void;
  avgSpendMillion: number;
  onChangeAvgSpendMillion: (val: number) => void;
  intlSharePct: number;
  onChangeIntlSharePct: (val: number) => void;
  selectedWardCode: string;
  onSelectWard: (wardCode: string, lon?: number, lat?: number) => void;
}

const SEASON_OPTIONS: Array<{ key: 'all' | 'peak' | 'rainy'; label: string }> = [
  { key: 'all', label: 'Cả năm' },
  { key: 'peak', label: 'Lễ hội' },
  { key: 'rainy', label: 'Mùa mưa' },
];

const TIME_OPTIONS: Array<{ key: 'all' | 'day' | 'night'; label: string }> = [
  { key: 'all', label: 'Cả ngày' },
  { key: 'day', label: 'Ngày' },
  { key: 'night', label: 'Đêm' },
];

function formatVisitors(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} tr`;
  if (count >= 1_000) return `${Math.round(count / 1_000).toLocaleString('vi-VN')}k`;
  return count.toLocaleString('vi-VN');
}

export const TourismPanel: React.FC<TourismPanelProps> = ({
  data,
  loading,
  season,
  onChangeSeason,
  timeOfDay,
  onChangeTimeOfDay,
  avgSpendMillion,
  onChangeAvgSpendMillion,
  intlSharePct,
  onChangeIntlSharePct,
  selectedWardCode,
  onSelectWard,
}) => {
  const [wardSearch, setWardSearch] = useState('');
  const [showAssumptions, setShowAssumptions] = useState(false);

  const hasGrowthPoles = Boolean(data?.growth_poles && data.growth_poles.length > 0);
  const macro2026 = data?.macro_2026;
  const estVisitors2026Tr = macro2026?.estimated_visitors
    ? (macro2026.estimated_visitors / 1_000_000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })
    : null;
  const estRevenue2026Bn = macro2026?.estimated_revenue_bn_vnd
    ? Math.round(macro2026.estimated_revenue_bn_vnd).toLocaleString('vi-VN')
    : null;
  const peakOccRangeText = macro2026?.peak_occupancy_pct_range?.length === 2
    ? `${macro2026.peak_occupancy_pct_range[0]}–${macro2026.peak_occupancy_pct_range[1]}%`
    : null;

  const filteredWards = useMemo(() => {
    const items = data?.wards || [];
    const q = wardSearch.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (w) => w.ward_name.toLowerCase().includes(q) || w.cluster_name.toLowerCase().includes(q),
    );
  }, [data?.wards, wardSearch]);

  const maxFbSegment = useMemo(
    () => Math.max(...(data?.fb_segments || []).map((s) => s.count), 1),
    [data?.fb_segments],
  );

  const activeDataSeason = data?.scenario?.season ?? season;
  const isSeasonalView = activeDataSeason !== 'all';
  const periodDivisor = isSeasonalView ? 12 : 1;
  const periodUnit = isSeasonalView ? 'tháng' : 'năm';
  const periodShort = isSeasonalView ? 'th' : 'năm';
  const formatPeriodBn = (annualBn: number, maxDigits = 1) =>
    (annualBn / periodDivisor).toLocaleString('vi-VN', { maximumFractionDigits: maxDigits });

  const primaryGroups = hasGrowthPoles ? (data?.growth_poles || []) : (data?.clusters || []);

  return (
    <div className="space-y-3.5">
      {/* Compact Header + 1-line Scenario Controls */}
      <div className="rounded-xl border border-orange-200 bg-white p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5 min-w-0">
            <Landmark className="w-3.5 h-3.5 text-orange-600 shrink-0" />
            <span className="truncate">{macro2026 ? 'Du lịch Huế 2025 → 2026' : 'Du lịch Huế 2025'}</span>
          </h2>
          <div className="flex items-center gap-1.5 shrink-0">
            {macro2026 && (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 tabular-nums">
                GRDP +{macro2026.grdp_growth_pct.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%
              </span>
            )}
            {loading && <span className="text-[10px] text-orange-600">Đang cập nhật...</span>}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <div className="grid grid-cols-3 gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
            {TIME_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => onChangeTimeOfDay(opt.key)}
                className={`py-1 rounded-md text-[10px] font-medium transition-colors ${
                  timeOfDay === opt.key ? 'bg-orange-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
            {SEASON_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => onChangeSeason(opt.key)}
                className={`py-1 rounded-md text-[10px] font-medium transition-colors ${
                  season === opt.key ? 'bg-blue-800 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowAssumptions((v) => !v)}
          className="w-full flex items-center justify-between text-[10px] font-medium text-slate-600 hover:text-slate-900 pt-1 border-t border-slate-100"
        >
          <span className="inline-flex items-center gap-1">
            <SlidersHorizontal className="w-3 h-3 text-orange-600" />
            Giả định: {avgSpendMillion.toLocaleString('vi-VN', { minimumFractionDigits: 1 })} tr/khách · {intlSharePct}% quốc tế
          </span>
          {showAssumptions ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>

        {showAssumptions && (
          <div className="grid grid-cols-2 gap-2.5 pt-1 border-t border-slate-100">
            <div className="space-y-0.5">
              <div className="flex justify-between text-[10px] text-slate-700">
                <span>Chi tiêu / khách</span>
                <span className="font-semibold tabular-nums">
                  {avgSpendMillion.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} tr
                </span>
              </div>
              <input
                type="range"
                min={1.0}
                max={4.0}
                step={0.1}
                value={avgSpendMillion}
                onChange={(e) => onChangeAvgSpendMillion(Number(e.target.value))}
                className="w-full accent-orange-600 h-1"
              />
            </div>
            <div className="space-y-0.5">
              <div className="flex justify-between text-[10px] text-slate-700">
                <span>Khách quốc tế</span>
                <span className="font-semibold tabular-nums">{intlSharePct}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={50}
                step={5}
                value={intlSharePct}
                onChange={(e) => onChangeIntlSharePct(Number(e.target.value))}
                className="w-full accent-orange-600 h-1"
              />
            </div>
          </div>
        )}
      </div>

      {loading && !data && (
        <div className="p-4 text-xs text-center text-slate-500 bg-white rounded-xl border border-slate-200">
          Đang tải dữ liệu du lịch Huế...
        </div>
      )}

      {data && (
        <>
          {/* Macro KPIs + Compact Ecosystem Summary Strip */}
          <div className="space-y-2 tabular-nums">
            <div className="grid grid-cols-2 gap-2">
              <div className="p-2.5 rounded-xl bg-orange-50 border border-orange-200">
                <div className="text-[10px] text-orange-800 flex items-center gap-1">
                  <TrendingUp className="w-3 h-3" />
                  {isSeasonalView ? 'Lượt khách / tháng' : 'Lượt khách ước tính'}
                </div>
                <div className="text-base font-bold text-orange-950 mt-0.5">
                  {isSeasonalView
                    ? `${formatVisitors(Math.round(data.scenario.estimated_annual_visitors / 12))}/th`
                    : `${formatVisitors(data.scenario.estimated_annual_visitors)}/năm`}
                </div>
                {estVisitors2026Tr && (
                  <div className="text-[10px] text-orange-700">Mục tiêu 2026: ~{estVisitors2026Tr} tr</div>
                )}
              </div>

              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="text-[10px] text-emerald-800 flex items-center gap-1">
                  <Wallet className="w-3 h-3" />
                  {isSeasonalView ? 'Chi tiêu / tháng' : 'Chi tiêu ước tính'}
                </div>
                <div className="text-base font-bold text-emerald-950 mt-0.5">
                  {isSeasonalView
                    ? `${formatPeriodBn(data.scenario.estimated_annual_tourist_spending_bn, 0)} tỷ/th`
                    : `${data.scenario.estimated_annual_tourist_spending_bn.toLocaleString('vi-VN')} tỷ/năm`}
                </div>
                {estRevenue2026Bn && (
                  <div className="text-[10px] text-emerald-700">Mục tiêu 2026: ~{estRevenue2026Bn} tỷ</div>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-[10.5px] text-slate-700 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span><b>{data.kpis.food_beverage_count.toLocaleString('vi-VN')}</b> quán ăn &amp; cafe</span>
              <span className="text-slate-300">·</span>
              <span><b>{data.kpis.accommodation_count.toLocaleString('vi-VN')}</b> chỗ ở</span>
              <span className="text-slate-300">·</span>
              <span><b>{data.kpis.attraction_count.toLocaleString('vi-VN')}</b> di sản</span>
              {peakOccRangeText && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="text-slate-500">Đỉnh lễ hội kín {peakOccRangeText}</span>
                </>
              )}
            </div>
          </div>

          {/* MACRO → MICRO: 3 Growth Poles FIRST */}
          {primaryGroups.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-800">
                {hasGrowthPoles ? '3 cực tăng trưởng du lịch Huế' : '5 cụm du lịch chính của Huế'}
              </h3>
              <div className="space-y-1.5">
                {primaryGroups.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.focus_ward_code) {
                        onSelectWard(item.focus_ward_code, item.focus_lon, item.focus_lat);
                      }
                    }}
                    className="w-full text-left rounded-xl border border-slate-200 bg-white p-2.5 hover:border-orange-300 transition-colors space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="truncate">{item.name}</span>
                      </span>
                      <span className="text-[11px] font-bold text-orange-700 tabular-nums shrink-0">
                        ~{formatPeriodBn(item.estimated_tourist_spending_bn)} tỷ/{periodUnit}
                      </span>
                    </div>
                    {hasGrowthPoles && item.highlight && (
                      <p className="text-[10px] text-slate-600 leading-snug">{item.highlight}</p>
                    )}
                    <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] text-slate-500 tabular-nums">
                      <span>Quán ăn: {item.food_count}</span>
                      <span>Chỗ ở: {item.accommodation_count}</span>
                      <span>Tham quan: {item.attraction_count}</span>
                      <span>Dân: {formatVisitors(item.population)}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* MICRO: Service Gaps capped at top 3 */}
          {data.service_gaps.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-800">
                Điểm nóng &amp; Vùng đáng khảo sát
              </h3>
              <div className="space-y-1.5">
                {data.service_gaps.slice(0, 3).map((gap) => (
                  <button
                    key={gap.ward_code}
                    type="button"
                    onClick={() => onSelectWard(gap.ward_code)}
                    className="w-full text-left rounded-xl border border-slate-200 bg-white p-2.5 hover:border-orange-300 hover:bg-orange-50/30 transition-colors space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">{gap.ward_name}</span>
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-900 shrink-0">
                        {gap.gap_label}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-600 leading-relaxed">{gap.advice}</p>
                    <div className="text-[10px] text-slate-500 tabular-nums">
                      Quán ăn: <b>{gap.food_count}</b> · Chỗ ở: <b>{gap.accommodation_count}</b> · Tham quan: <b>{gap.attraction_count}</b>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Collapsible F&B Segments */}
          {data.fb_segments.length > 0 && (
            <details className="rounded-xl border border-slate-200 bg-white p-3">
              <summary className="cursor-pointer text-xs font-semibold text-slate-800 select-none">
                Phân loại quán ăn &amp; đồ uống tại Huế
              </summary>
              <div className="mt-2.5 pt-2 border-t border-slate-100 space-y-1.5">
                {data.fb_segments.map((seg) => (
                  <div key={seg.key} className="space-y-0.5">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-700 truncate" title={seg.label}>{seg.label}</span>
                      <span className="font-semibold text-slate-900 tabular-nums shrink-0">{seg.count} điểm</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-amber-600"
                        style={{ width: `${Math.max(4, Math.round((seg.count / maxFbSegment) * 100))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </details>
          )}

          {/* Collapsible 5 Tourism Clusters (when 3 Growth Poles are shown above) */}
          {hasGrowthPoles && data.clusters.length > 0 && (
            <details className="rounded-xl border border-slate-200 bg-white p-3">
              <summary className="cursor-pointer text-xs font-semibold text-slate-800 select-none">
                5 cụm du lịch chi tiết
              </summary>
              <div className="mt-2.5 pt-2 border-t border-slate-100 space-y-1.5">
                {data.clusters.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.focus_ward_code) {
                        onSelectWard(item.focus_ward_code, item.focus_lon, item.focus_lat);
                      }
                    }}
                    className="w-full text-left rounded-lg border border-slate-200 bg-slate-50/60 p-2 hover:border-orange-300 transition-colors space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-900 flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="truncate">{item.name}</span>
                      </span>
                      <span className="text-[10.5px] font-bold text-orange-700 tabular-nums shrink-0">
                        ~{formatPeriodBn(item.estimated_tourist_spending_bn)} tỷ/{periodUnit}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] text-slate-500 tabular-nums">
                      <span>Quán ăn: {item.food_count}</span>
                      <span>Chỗ ở: {item.accommodation_count}</span>
                      <span>Tham quan: {item.attraction_count}</span>
                      <span>Dân: {formatVisitors(item.population)}</span>
                    </div>
                  </button>
                ))}
              </div>
            </details>
          )}

          {/* Collapsible 40-Ward Table & Spending Breakdown */}
          <details className="rounded-xl border border-slate-200 bg-white p-3">
            <summary className="cursor-pointer text-xs font-semibold text-slate-800 select-none">
              Bảng 40 xã/phường &amp; Cơ cấu chi tiêu
            </summary>
            <div className="mt-3 space-y-3 pt-2 border-t border-slate-100">
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-slate-700">
                  Cơ cấu chi tiêu minh họa ({isSeasonalView ? 'theo tháng' : 'theo năm'})
                </div>
                {data.spending_breakdown.map((item) => (
                  <div key={item.category} className="flex justify-between text-[10px] text-slate-600 tabular-nums">
                    <span>{item.category}</span>
                    <span className="font-semibold text-slate-800">
                      {item.share_pct}% (~{formatPeriodBn(item.estimated_bn)} tỷ/{periodShort})
                    </span>
                  </div>
                ))}
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
                <input
                  type="text"
                  value={wardSearch}
                  onChange={(e) => setWardSearch(e.target.value)}
                  placeholder="Lọc nhanh tên xã/phường..."
                  className="w-full h-7 pl-8 pr-2 text-[11px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-orange-500"
                />
              </div>

              <div className="border border-slate-200 rounded-lg overflow-hidden max-h-[260px] overflow-y-auto gis-scroll">
                <table className="w-full text-[11px]">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="py-1.5 px-2 text-left font-medium">#</th>
                      <th className="py-1.5 px-2 text-left font-medium">Xã / Phường</th>
                      <th className="py-1.5 px-2 text-right font-medium">Chi tiêu DL/{periodShort}</th>
                      <th className="py-1.5 px-2 text-right font-medium">Từ DL</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {filteredWards.map((w) => (
                      <tr
                        key={w.ward_code}
                        onClick={() => onSelectWard(w.ward_code, w.centroid_lon, w.centroid_lat)}
                        className={`cursor-pointer hover:bg-orange-50/60 ${
                          selectedWardCode === w.ward_code ? 'bg-amber-50' : ''
                        }`}
                      >
                        <td className="py-1.5 px-2 text-slate-400">{w.tourism_rank}</td>
                        <td className="py-1.5 px-2">
                          <div className="font-medium text-slate-800">{w.ward_name}</div>
                          <div className="text-[10px] text-slate-500">
                            {w.food_count} ăn uống · {w.accommodation_count} chỗ ở · {w.attraction_count} tham quan
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-right font-semibold text-orange-800 whitespace-nowrap">
                          {formatPeriodBn(w.estimated_tourist_spending_bn)} tỷ/{periodShort}
                        </td>
                        <td className="py-1.5 px-2 text-right text-slate-600 whitespace-nowrap">
                          {w.tourist_spending_share_pct.toLocaleString('vi-VN')}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </details>

          {/* Collapsible Transparency Note */}
          {data.assumptions_note && (
            <details className="rounded-xl border border-slate-200 bg-white p-2.5 text-[10px] leading-relaxed text-slate-600">
              <summary className="cursor-pointer font-semibold text-slate-700 flex items-center gap-1.5 select-none">
                <Info className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                Phương pháp &amp; giả định ước tính
              </summary>
              <p className="mt-2 pt-2 border-t border-slate-100">{data.assumptions_note}</p>
            </details>
          )}
        </>
      )}
    </div>
  );
};
