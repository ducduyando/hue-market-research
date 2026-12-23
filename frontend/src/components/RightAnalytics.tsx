import React, { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CheckCircle2,
  Crosshair,
  Database,
  MapPin,
  RotateCcw,
  Sparkles,
  Swords,
  Table2,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AnalysisMode } from '../types/gis';
import { SiteComparison, type ComparisonSite } from './SiteComparison';

const CHART_COLORS = [
  '#1D4ED8', '#0284C7', '#0D9488', '#16A34A', '#D97706',
  '#EA580C', '#DC2626', '#7C3AED', '#DB2777', '#475569',
];

const BUSINESS_TYPES = [
  { key: 'cafe', label: 'Quán cà phê & Trà sữa' },
  { key: 'restaurant', label: 'Nhà hàng & Quán ăn' },
  { key: 'convenience', label: 'Siêu thị & Cửa hàng tiện lợi' },
  { key: 'pharmacy', label: 'Nhà thuốc & Phòng khám' },
  { key: 'hotel', label: 'Khách sạn & Lưu trú du lịch' },
  { key: 'bank', label: 'Ngân hàng & Tài chính' },
  { key: 'education', label: 'Giáo dục & Đào tạo' },
];

const RADIUS_PRESETS = [500, 1000, 2000, 5000];
const POTENTIAL_WEIGHT_LABELS: Record<string, string> = {
  pop_density: 'Mật độ dân số',
  poi_density: 'Mật độ POI',
  low_competition: 'Cạnh tranh thấp',
  road_access: 'Tiếp cận đường',
  business_activity: 'Hoạt động doanh nghiệp',
};

interface RightAnalyticsProps {
  activeTab: 'stats' | 'analysis' | 'rankings';
  onChangeTab: (t: 'stats' | 'analysis' | 'rankings') => void;
  analysisMode: AnalysisMode;
  onChangeAnalysisMode: (m: AnalysisMode) => void;
  provinceStats: any;
  wardStats: any;
  selectedWardCode: string;
  onClearSelectedWard: () => void;
  onSelectWardFromTable: (wardCode: string, lon?: number, lat?: number) => void;
  // Competitor analysis
  businessType: string;
  onChangeBusinessType: (bt: string) => void;
  competitorData: any;
  // Radius analysis
  radiusM: number;
  onChangeRadiusM: (r: number) => void;
  radiusResult: any;
  radiusLoading: boolean;
  siteComparisonMode: boolean;
  comparisonSites: ComparisonSite[];
  comparisonData: Record<string, { result?: any; loading?: boolean; error?: string }>;
  onStartSiteComparison: () => void;
  onRemoveComparisonSite: (id: string) => void;
  onClearComparisonSites: () => void;
  onExportComparisonPdf: () => void;
  // Market potential
  potentialWeights: {
    w_pop_density: number;
    w_poi_density: number;
    w_low_competition: number;
    w_road_access: number;
    w_business_activity: number;
  };
  onChangePotentialWeight: (key: string, val: number) => void;
  potentialResult: any;
  // Tables & Quality
  populationList: any[];
  businessConcentration: any;
  dataQuality: any;
}

export const RightAnalytics: React.FC<RightAnalyticsProps> = ({
  activeTab,
  onChangeTab,
  analysisMode,
  onChangeAnalysisMode,
  provinceStats,
  wardStats,
  selectedWardCode,
  onClearSelectedWard,
  onSelectWardFromTable,
  businessType,
  onChangeBusinessType,
  competitorData,
  radiusM,
  onChangeRadiusM,
  radiusResult,
  radiusLoading,
  siteComparisonMode,
  comparisonSites,
  comparisonData,
  onStartSiteComparison,
  onRemoveComparisonSite,
  onClearComparisonSites,
  onExportComparisonPdf,
  potentialWeights,
  onChangePotentialWeight,
  potentialResult,
  populationList,
  businessConcentration,
  dataQuality,
}) => {
  const [tableSort, setTableSort] = useState<'population' | 'density' | 'companies_per_km2'>('population');

  const isWardScope = Boolean(selectedWardCode && wardStats);
  const kpis = isWardScope ? wardStats.kpis : provinceStats?.kpis;

  const sortedWards = React.useMemo(() => {
    const merged = (businessConcentration?.wards || populationList || []).slice();
    merged.sort((a: any, b: any) => (b[tableSort] ?? 0) - (a[tableSort] ?? 0));
    return merged;
  }, [businessConcentration, populationList, tableSort]);

  const poiChartData = (isWardScope ? wardStats.poi_by_category : provinceStats?.poi_by_category || []).slice(0, 8);
  const compIndustryData = (isWardScope ? wardStats.companies_by_industry : provinceStats?.companies_by_industry || []).slice(0, 8);
  const topPopWards = (provinceStats?.top_10_population_wards || []).map((w: any) => ({
    ...w,
    shortLabel: String(w.name).replace(/^Phường |^Xã /, ''),
  }));
  const compByWardData = (provinceStats?.companies_by_ward || []).slice(0, 10).map((w: any) => ({
    ...w,
    shortLabel: String(w.name).replace(/^Phường |^Xã /, ''),
  }));

  return (
    <aside className="flex h-full min-h-0 w-full shrink-0 flex-col border-l border-slate-200 bg-white lg:w-[375px]">
      {/* Top Tabs */}
      <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50/70">
        <button
          onClick={() => onChangeTab('stats')}
          className={`py-2.5 text-xs font-medium flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
            activeTab === 'stats'
              ? 'border-blue-700 text-blue-800 bg-white'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          Thống kê
        </button>
        <button
          onClick={() => onChangeTab('analysis')}
          className={`py-2.5 text-xs font-medium flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
            activeTab === 'analysis'
              ? 'border-blue-700 text-blue-800 bg-white'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          Phân tích
        </button>
        <button
          onClick={() => onChangeTab('rankings')}
          className={`py-2.5 text-xs font-medium flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
            activeTab === 'rankings'
              ? 'border-blue-700 text-blue-800 bg-white'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <Table2 className="w-3.5 h-3.5" />
          Xếp hạng
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="min-h-0 flex-1 overflow-y-auto gis-scroll p-3.5 space-y-4">
        {/* ================= TAB 1: MARKET STATISTICS ================= */}
        {activeTab === 'stats' && (
          <>
            {/* Scope Header */}
            <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-100">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {isWardScope ? wardStats.ward_name : 'Toàn Thành phố Huế'}
                </h2>
                <p className="text-[11px] text-slate-500">
                  {isWardScope
                    ? `Mã ĐVHC ${wardStats.ward_code} · Hạng #${wardStats.rankings.population_rank}/40 dân số · #${wardStats.rankings.density_rank}/40 mật độ`
                    : 'Số liệu chính thức sau NQ 1675/NQ-UBTVQH15 (2025)'}
                </p>
              </div>
              {isWardScope && (
                <button
                  onClick={onClearSelectedWard}
                  className="text-[11px] px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center gap-1 shrink-0"
                >
                  <RotateCcw className="w-3 h-3" />
                  Toàn tỉnh
                </button>
              )}
            </div>

            {isWardScope && wardStats.merged_from && (
              <div className="text-[11px] bg-blue-50/70 border border-blue-100 rounded-lg p-2.5 text-slate-700">
                <span className="font-medium text-blue-900">Sáp nhập từ: </span>
                {wardStats.merged_from}
              </div>
            )}

            {/* KPI Grid */}
            {kpis && (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
                  <div className="text-[11px] text-slate-500 flex items-center gap-1">
                    <Users className="w-3 h-3 text-blue-700" />
                    Tổng dân số (2025)
                  </div>
                  <div className="text-base font-bold text-slate-900 tabular-nums mt-0.5">
                    {Number(kpis.total_population).toLocaleString('vi-VN')}
                  </div>
                  <div className="text-[10px] text-emerald-700 font-medium">Nguồn chính thức</div>
                </div>

                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
                  <div className="text-[11px] text-slate-500">Diện tích & Mật độ</div>
                  <div className="text-base font-bold text-slate-900 tabular-nums mt-0.5">
                    {Number(kpis.population_density).toLocaleString('vi-VN')} <span className="text-[10px] font-normal text-slate-500">ng/km²</span>
                  </div>
                  <div className="text-[10px] text-slate-500 tabular-nums">
                    Diện tích: {Number(kpis.total_area_km2).toLocaleString('vi-VN')} km²
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
                  <div className="text-[11px] text-slate-500 flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-emerald-600" />
                    Tổng số POI
                  </div>
                  <div className="text-base font-bold text-slate-900 tabular-nums mt-0.5">
                    {Number(kpis.total_pois).toLocaleString('vi-VN')}
                  </div>
                  <div className="text-[10px] text-slate-500 tabular-nums">
                    {Number(kpis.pois_per_1k_pop).toFixed(2)} POI / 1.000 dân
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
                  <div className="text-[11px] text-slate-500 flex items-center gap-1">
                    <Building2 className="w-3 h-3 text-amber-600" />
                    Doanh nghiệp & CSKD
                  </div>
                  <div className="text-base font-bold text-slate-900 tabular-nums mt-0.5">
                    {Number(kpis.total_companies).toLocaleString('vi-VN')}
                  </div>
                  <div className="text-[10px] text-slate-500 tabular-nums">
                    {Number(kpis.companies_per_km2).toFixed(2)} DN/km² · {Number(kpis.companies_per_1k_pop).toFixed(2)}/1k dân
                  </div>
                </div>
              </div>
            )}

            {/* Chart 1: Top 10 Wards by Population (Province view) */}
            {!isWardScope && topPopWards.length > 0 && (
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-slate-800">
                  Top 10 xã/phường đông dân nhất (2025)
                </h3>
                <div className="h-52 w-full bg-white border border-slate-200/80 rounded-lg p-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={topPopWards} layout="vertical" margin={{ top: 2, right: 12, left: 4, bottom: 2 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                      <XAxis type="number" tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                      <YAxis dataKey="shortLabel" type="category" width={145} interval={0} tick={{ fontSize: 10, fill: '#334155' }} />
                      <Tooltip
                        formatter={(val: any) => [Number(val).toLocaleString('vi-VN') + ' người', 'Dân số']}
                        contentStyle={{ fontSize: 11, borderRadius: 8 }}
                      />
                      <Bar dataKey="population" radius={[0, 4, 4, 0]} fill="#1D4ED8" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* Chart 2: POI by Category */}
            <div className="space-y-1.5">
              <h3 className="text-xs font-semibold text-slate-800">
                Phân bố POI theo danh mục {isWardScope ? `(${wardStats.ward_name})` : ''}
              </h3>
              {poiChartData.length === 0 ? (
                <div className="text-xs text-slate-400 p-3 border border-dashed border-slate-200 rounded-lg text-center">
                  Chưa có dữ liệu POI trong khu vực này
                </div>
              ) : (
                <div className="h-48 w-full bg-white border border-slate-200/80 rounded-lg p-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={poiChartData} layout="vertical" margin={{ top: 2, right: 12, left: 4, bottom: 2 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                      <XAxis type="number" tick={{ fontSize: 10, fill: '#64748b' }} />
                      <YAxis dataKey="category_vi" type="category" width={200} interval={0} tick={{ fontSize: 10, fill: '#334155' }} />
                      <Tooltip
                        formatter={(val: any) => [Number(val).toLocaleString('vi-VN') + ' điểm', 'Số lượng']}
                        contentStyle={{ fontSize: 11, borderRadius: 8 }}
                      />
                      <Bar dataKey="count" radius={[0, 4, 4, 0]}>
                        {poiChartData.map((_: any, i: number) => (
                          <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Chart 3: Companies by Industry */}
            <div className="space-y-1.5">
              <h3 className="text-xs font-semibold text-slate-800">
                Doanh nghiệp theo ngành nghề {isWardScope ? `(${wardStats.ward_name})` : ''}
              </h3>
              {compIndustryData.length === 0 ? (
                <div className="text-xs text-slate-400 p-3 border border-dashed border-slate-200 rounded-lg text-center">
                  Chưa ghi nhận doanh nghiệp trong khu vực này
                </div>
              ) : (
                <div className="h-48 w-full bg-white border border-slate-200/80 rounded-lg p-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={compIndustryData} layout="vertical" margin={{ top: 2, right: 12, left: 4, bottom: 2 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                      <XAxis type="number" tick={{ fontSize: 10, fill: '#64748b' }} />
                      <YAxis dataKey="industry" type="category" width={220} interval={0} tick={{ fontSize: 10, fill: '#334155' }} />
                      <Tooltip
                        formatter={(val: any) => [Number(val).toLocaleString('vi-VN') + ' cơ sở', 'Số lượng']}
                        contentStyle={{ fontSize: 11, borderRadius: 8 }}
                      />
                      <Bar dataKey="count" radius={[0, 4, 4, 0]} fill="#D97706" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Chart 4: Companies by Ward (Province view) */}
            {!isWardScope && compByWardData.length > 0 && (
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-slate-800">
                  Top 10 xã/phường tập trung nhiều doanh nghiệp nhất
                </h3>
                <div className="h-48 w-full bg-white border border-slate-200/80 rounded-lg p-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={compByWardData} layout="vertical" margin={{ top: 2, right: 12, left: 4, bottom: 2 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                      <XAxis type="number" tick={{ fontSize: 10, fill: '#64748b' }} />
                      <YAxis dataKey="shortLabel" type="category" width={145} interval={0} tick={{ fontSize: 10, fill: '#334155' }} />
                      <Tooltip
                        formatter={(val: any) => [Number(val).toLocaleString('vi-VN') + ' DN', 'Doanh nghiệp']}
                        contentStyle={{ fontSize: 11, borderRadius: 8 }}
                      />
                      <Bar dataKey="company_count" radius={[0, 4, 4, 0]} fill="#0D9488" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </>
        )}

        {/* ================= TAB 2: MARKET RESEARCH ANALYSIS ================= */}
        {activeTab === 'analysis' && (
          <div className="space-y-4">
            {/* Analysis Tool Selector */}
            <div className="grid grid-cols-4 gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200">
              <button
                onClick={() => onChangeAnalysisMode('competitors')}
                className={`py-1.5 px-2 rounded-md text-[11px] font-medium flex items-center justify-center gap-1 transition-colors ${
                  analysisMode === 'competitors' ? 'bg-white text-rose-700 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Swords className="w-3 h-3" />
                Đối thủ
              </button>
              <button
                onClick={() => onChangeAnalysisMode('radius')}
                className={`py-1.5 px-2 rounded-md text-[11px] font-medium flex items-center justify-center gap-1 transition-colors ${
                  analysisMode === 'radius' && !siteComparisonMode ? 'bg-white text-amber-800 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Crosshair className="w-3 h-3" />
                Bán kính
              </button>
              <button
                onClick={onStartSiteComparison}
                className={`py-1.5 px-1 rounded-md text-[10px] font-medium flex items-center justify-center gap-1 transition-colors ${
                  siteComparisonMode ? 'bg-white text-blue-800 shadow-xs' : 'text-slate-600'
                }`}
              >
                <MapPin className="w-3 h-3" />
                So sánh
              </button>
              <button
                onClick={() => onChangeAnalysisMode('potential')}
                className={`py-1.5 px-2 rounded-md text-[11px] font-medium flex items-center justify-center gap-1 transition-colors ${
                  analysisMode === 'potential' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                Tiềm năng
              </button>
            </div>

            {/* Common Business Type Selector */}
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-600 block">
                Loại hình kinh doanh khảo sát
              </label>
              <select
                value={businessType}
                onChange={(e) => onChangeBusinessType(e.target.value)}
                className="w-full h-8 px-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              >
                {BUSINESS_TYPES.map((b) => (
                  <option key={b.key} value={b.key}>
                    {b.label}
                  </option>
                ))}
              </select>
            </div>

            {/* --- 6.3 COMPETITOR ANALYSIS --- */}
            {(analysisMode === 'competitors' || analysisMode === 'explore') && competitorData && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2.5 rounded-lg bg-rose-50/70 border border-rose-200">
                    <div className="text-[11px] text-rose-700">Tổng đối thủ ghi nhận</div>
                    <div className="text-lg font-bold text-rose-900 tabular-nums">
                      {competitorData.total_competitors}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-600">Độ phủ địa bàn</div>
                    <div className="text-lg font-bold text-slate-900 tabular-nums">
                      {competitorData.wards_with_competitors}/40 <span className="text-xs font-normal">xã/phường</span>
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <h4 className="text-xs font-semibold text-slate-800">
                    Mật độ cạnh tranh theo xã/phường ({competitorData.business_label})
                  </h4>
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <table className="w-full text-[11px]">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="py-1.5 px-2 text-left font-medium">Xã/Phường</th>
                          <th className="py-1.5 px-2 text-right font-medium">Số lượng</th>
                          <th className="py-1.5 px-2 text-right font-medium">/km²</th>
                          <th className="py-1.5 px-2 text-right font-medium">Mức độ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 tabular-nums">
                        {competitorData.by_ward.slice(0, 15).map((r: any) => (
                          <tr
                            key={r.ward_code}
                            onClick={() => onSelectWardFromTable(r.ward_code)}
                            className="hover:bg-slate-50 cursor-pointer"
                          >
                            <td className="py-1.5 px-2 font-medium text-slate-800">{r.ward_name}</td>
                            <td className="py-1.5 px-2 text-right font-semibold">{r.competitor_count}</td>
                            <td className="py-1.5 px-2 text-right text-slate-600">{r.competitors_per_km2}</td>
                            <td className="py-1.5 px-2 text-right">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                  r.competition_level === 'Cao'
                                    ? 'bg-rose-100 text-rose-800'
                                    : r.competition_level === 'Trung bình'
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {r.competition_level}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* --- 6.4 RADIUS SITE ANALYSIS --- */}
            {analysisMode === 'radius' && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium text-slate-600 block">
                    Bán kính khảo sát (đường chim bay)
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {RADIUS_PRESETS.map((r) => (
                      <button
                        key={r}
                        onClick={() => onChangeRadiusM(r)}
                        className={`py-1.5 rounded-md text-xs font-medium border transition-colors ${
                          radiusM === r
                            ? 'bg-amber-600 text-white border-amber-700'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {r >= 1000 ? `${r / 1000} km` : `${r} m`}
                      </button>
                    ))}
                  </div>
                </div>

                {siteComparisonMode && (
                  <SiteComparison
                    sites={comparisonSites}
                    data={comparisonData}
                    radiusM={radiusM}
                    businessLabel={BUSINESS_TYPES.find((item) => item.key === businessType)?.label || businessType}
                    onRemoveSite={onRemoveComparisonSite}
                    onClear={onClearComparisonSites}
                    onExportPdf={onExportComparisonPdf}
                  />
                )}

                {!siteComparisonMode && radiusLoading && (
                  <div className="p-4 text-xs text-center text-slate-500 bg-slate-50 rounded-lg border border-slate-200">
                    Đang truy vấn không gian trong bán kính {radiusM}m...
                  </div>
                )}

                {!siteComparisonMode && !radiusLoading && !radiusResult && (
                  <div className="p-4 text-xs text-slate-600 bg-amber-50/70 border border-amber-200 rounded-lg space-y-1">
                    <div className="font-semibold text-amber-900">Chọn vị trí trên bản đồ</div>
                    <p>
                      Nhấp vào bất kỳ điểm nào trên bản đồ Thành phố Huế để hệ thống khoanh vùng bán kính {radiusM >= 1000 ? `${radiusM / 1000} km` : `${radiusM} m`} và thống kê POI, doanh nghiệp, đối thủ cùng dân số ước tính.
                    </p>
                  </div>
                )}

                {!siteComparisonMode && !radiusLoading && radiusResult && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2 tabular-nums">
                      <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200">
                        <div className="text-[11px] text-amber-800">Dân số ước tính</div>
                        <div className="text-base font-bold text-amber-950">
                          ~{Number(radiusResult.estimated_population).toLocaleString('vi-VN')}
                        </div>
                        <div className="text-[10px] text-amber-700">Diện tích vùng: {radiusResult.area_km2} km²</div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200">
                        <div className="text-[11px] text-rose-700">Đối thủ trong vùng</div>
                        <div className="text-base font-bold text-rose-900">{radiusResult.competitor_count}</div>
                        <div className="text-[10px] text-rose-600">
                          Tổng POI: {radiusResult.poi_count} · DN: {radiusResult.company_count}
                        </div>
                      </div>
                    </div>

                    <div className="text-[11px] bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-slate-600 space-y-1">
                      <div className="font-semibold text-slate-800 flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        Phân biệt bán kính địa lý & khoảng cách đường đi
                      </div>
                      <p>{radiusResult.distance_note}</p>
                      <p className="text-[10px] text-slate-500">{radiusResult.population_estimation_method}</p>
                    </div>

                    {radiusResult.poi_by_category?.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-xs font-semibold text-slate-800">Phân bố POI trong vùng</div>
                        <div className="space-y-1">
                          {radiusResult.poi_by_category.slice(0, 7).map((c: any) => (
                            <div key={c.category} className="flex items-center justify-between text-[11px] px-2 py-1 bg-slate-50 rounded">
                              <span className="text-slate-700">{c.category_vi}</span>
                              <span className="font-semibold text-slate-900 tabular-nums">{c.count}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {radiusResult.competitors?.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-xs font-semibold text-slate-800">
                          Đối thủ gần nhất ({radiusResult.competitors.length})
                        </div>
                        <div className="max-h-44 overflow-y-auto gis-scroll border border-slate-200 rounded-lg divide-y divide-slate-100">
                          {radiusResult.competitors.slice(0, 20).map((c: any) => (
                            <div key={c.id} className="px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-medium text-slate-800 truncate">{c.name}</div>
                                <div className="text-[10px] text-slate-500 truncate">{c.ward_name}</div>
                              </div>
                              <span className="text-[10px] font-semibold text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded shrink-0 tabular-nums">
                                {Math.round(c.distance_m)} m
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* --- 6.5 MARKET POTENTIAL SCORE --- */}
            {analysisMode === 'potential' && (
              <div className="space-y-3">
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                  <div className="text-xs font-semibold text-slate-800">
                    Tùy chỉnh trọng số mô hình (tự động chuẩn hóa tổng = 100%)
                  </div>
                  {[
                    { key: 'w_pop_density', label: 'Mật độ dân số' },
                    { key: 'w_poi_density', label: 'Mật độ POI / sức hút' },
                    { key: 'w_low_competition', label: 'Dư địa cạnh tranh thấp' },
                    { key: 'w_road_access', label: 'Tiếp cận giao thông' },
                    { key: 'w_business_activity', label: 'Mức độ sôi động DN' },
                  ].map((item) => {
                    const val = (potentialWeights as any)[item.key];
                    return (
                      <div key={item.key} className="space-y-0.5">
                        <div className="flex justify-between text-[11px] text-slate-700">
                          <span>{item.label}</span>
                          <span className="font-semibold tabular-nums">{val}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={60}
                          step={5}
                          value={val}
                          onChange={(e) => onChangePotentialWeight(item.key, Number(e.target.value))}
                          className="w-full accent-emerald-700 h-1"
                        />
                      </div>
                    );
                  })}
                </div>

                {potentialResult && (
                  <>
                    <div className="text-[11px] bg-amber-50/80 border border-amber-200 rounded-lg p-2.5 text-amber-950 space-y-1">
                      <div className="font-semibold flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        Lưu ý phương pháp luận (Heuristic)
                      </div>
                      <p className="text-[10px] leading-relaxed">
                        {potentialResult.methodology.limitations_disclaimer}
                      </p>
                    </div>

                    {(() => {
                      const threshold = potentialResult.methodology.low_poi_count_threshold ?? 5;
                      const sparseWards = potentialResult.rankings.filter(
                        (ward: any) => !ward.poi_data_sufficient,
                      );
                      const sensitivity = potentialResult.sensitivity_analysis;
                      const scenarios = sensitivity?.scenarios || [];

                      return (
                        <>
                          <div className="rounded-lg border border-orange-200 bg-orange-50/70 p-2.5 space-y-1.5">
                            <div className="text-[11px] font-semibold text-orange-950">
                              Thiếu dữ liệu POI: {sparseWards.length}/40 xã/phường
                            </div>
                            <p className="text-[10px] leading-relaxed text-orange-900">
                              Dưới {threshold} POI; điểm cạnh tranh được đặt trung tính ở 50, không suy ra rằng ít POI đồng nghĩa với ít đối thủ.
                            </p>
                            <div className="flex flex-wrap gap-1">
                              {sparseWards.map((ward: any) => (
                                <span
                                  key={ward.ward_code}
                                  className="rounded border border-orange-200 bg-white px-1.5 py-0.5 text-[10px] text-orange-900"
                                  title={`${ward.poi_count} POI`}
                                >
                                  {ward.ward_name} ({ward.poi_count})
                                </span>
                              ))}
                            </div>
                          </div>

                          {scenarios.length > 0 && (
                            <div className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-1.5">
                              <div className="text-[11px] font-semibold text-slate-800">
                                Độ nhạy Top 10 khi đổi trọng số ±20%
                              </div>
                              <p className="text-[10px] text-slate-500">
                                Giữ các trọng số khác, sau đó chuẩn hóa lại tổng về 100%.
                              </p>
                              <div className="max-h-56 overflow-y-auto">
                                <table className="w-full text-[10px]">
                                  <thead className="sticky top-0 bg-slate-50 text-slate-600">
                                    <tr>
                                      <th className="px-1 py-1 text-left font-medium">Tiêu chí</th>
                                      <th className="px-1 py-1 text-right font-medium">Đổi</th>
                                      <th className="px-1 py-1 text-right font-medium">Giữ</th>
                                      <th className="px-1 py-1 text-left font-medium">Vào / ra</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {scenarios.map((scenario: any, index: number) => {
                                      const changes = [
                                        ...(scenario.entered_top_10 || []).map(
                                          (ward: any) => `+${ward.ward_name}`,
                                        ),
                                        ...(scenario.left_top_10 || []).map(
                                          (ward: any) => `−${ward.ward_name}`,
                                        ),
                                      ];
                                      return (
                                        <tr key={`${scenario.weight}-${scenario.change_pct}-${index}`}>
                                          <td className="px-1 py-1 text-slate-700">
                                            {POTENTIAL_WEIGHT_LABELS[scenario.weight] || scenario.weight}
                                          </td>
                                          <td className="px-1 py-1 text-right tabular-nums">
                                            {scenario.change_pct > 0 ? '+' : ''}{scenario.change_pct}%
                                          </td>
                                          <td className="px-1 py-1 text-right tabular-nums">
                                            {scenario.top_10_overlap_count}/10
                                          </td>
                                          <td
                                            className="max-w-32 truncate px-1 py-1 text-slate-600"
                                            title={changes.join(' · ') || 'Không đổi'}
                                          >
                                            {changes.join(' · ') || 'Không đổi'}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}
                        </>
                      );
                    })()}

                    <div className="border border-slate-200 rounded-lg overflow-hidden">
                      <table className="w-full text-[11px]">
                        <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                          <tr>
                            <th className="py-1.5 px-2 text-left font-medium">#</th>
                            <th className="py-1.5 px-2 text-left font-medium">Xã / Phường</th>
                            <th className="py-1.5 px-2 text-right font-medium">Điểm</th>
                            <th className="py-1.5 px-2 text-right font-medium">Xếp loại</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          {potentialResult.rankings.slice(0, 15).map((r: any) => (
                            <tr
                              key={r.ward_code}
                              onClick={() => onSelectWardFromTable(r.ward_code)}
                              className="hover:bg-slate-50 cursor-pointer"
                            >
                              <td className="py-1.5 px-2 text-slate-500">{r.rank}</td>
                              <td className="py-1.5 px-2 font-medium text-slate-800">
                                {r.ward_name}
                                {!r.poi_data_sufficient && (
                                  <span
                                    className="ml-1 rounded bg-orange-100 px-1 py-0.5 text-[9px] font-semibold text-orange-800"
                                    title={`Thiếu dữ liệu: ${r.poi_count} POI`}
                                  >
                                    Thiếu dữ liệu
                                  </span>
                                )}
                              </td>
                              <td className="py-1.5 px-2 text-right font-bold text-emerald-800">
                                {r.market_potential_score.toFixed(1)}
                              </td>
                              <td className="py-1.5 px-2 text-right">
                                <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-medium">
                                  {r.potential_tier}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* ================= TAB 3: RANKINGS & DATA QUALITY ================= */}
        {activeTab === 'rankings' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-800">
                Bảng xếp hạng 40 xã/phường (2025)
              </h3>
              <select
                value={tableSort}
                onChange={(e) => setTableSort(e.target.value as any)}
                className="h-7 px-2 text-[11px] bg-white border border-slate-200 rounded"
              >
                <option value="population">Theo dân số</option>
                <option value="density">Theo mật độ dân số</option>
                <option value="companies_per_km2">Theo DN / km²</option>
              </select>
            </div>

            <div className="border border-slate-200 rounded-lg overflow-hidden max-h-[340px] overflow-y-auto gis-scroll">
              <table className="w-full text-[11px]">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="py-1.5 px-2 text-left font-medium">#</th>
                    <th className="py-1.5 px-2 text-left font-medium">Xã / Phường</th>
                    <th className="py-1.5 px-2 text-right font-medium">Dân số</th>
                    <th className="py-1.5 px-2 text-right font-medium">Mật độ</th>
                    <th className="py-1.5 px-2 text-right font-medium">DN</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {sortedWards.map((w: any, idx: number) => (
                    <tr
                      key={w.ward_code}
                      onClick={() => onSelectWardFromTable(w.ward_code, w.centroid_lon, w.centroid_lat)}
                      className={`cursor-pointer hover:bg-blue-50/60 ${
                        selectedWardCode === w.ward_code ? 'bg-amber-50' : ''
                      }`}
                    >
                      <td className="py-1.5 px-2 text-slate-400">{idx + 1}</td>
                      <td className="py-1.5 px-2 font-medium text-slate-800">{w.name}</td>
                      <td className="py-1.5 px-2 text-right">{Number(w.population).toLocaleString('vi-VN')}</td>
                      <td className="py-1.5 px-2 text-right text-slate-600">{Math.round(w.density).toLocaleString('vi-VN')}</td>
                      <td className="py-1.5 px-2 text-right font-semibold text-amber-800">{w.company_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Data Quality & Provenance Summary */}
            {dataQuality && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-blue-700" />
                    Kiểm định nguồn & chất lượng dữ liệu
                  </span>
                  {dataQuality.all_checks_passed && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                      <CheckCircle2 className="w-3 h-3" />
                      Đạt chuẩn
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-600 space-y-1">
                  <div>• Địa giới & Dân số 2025: <b>sapnhap.bando.com.vn</b> (40/40 chính thức)</div>
                  <div>• Giao thông, POI & Doanh nghiệp: <b>OpenStreetMap / Geofabrik</b> (ODbL 1.0)</div>
                  <div>
                    • Kiểm tra toàn vẹn hình học & tọa độ trong tỉnh:{' '}
                    <b>{dataQuality.all_checks_passed ? '10/10 tiêu chí đạt' : 'Có cảnh báo'}</b>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
