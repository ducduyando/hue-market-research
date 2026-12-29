import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Landmark,
  MapPin,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import type {
  AnalysisMode,
  BudgetFitStatus,
  BudgetTier,
  FinanceOverrides,
  TourismOverviewResponse,
  UnitEconomicsResult,
} from '../types/gis';
import { recalculateUnitEconomics, sanitizeFinanceOverrides, translateFinanceWarning } from '../utils/marketPotential';
import { SiteComparison, type ComparisonSite } from './SiteComparison';
import { TourismPanel } from './TourismPanel';

const BAR_COLORS = [
  '#1D4ED8', '#0284C7', '#0D9488', '#16A34A', '#D97706',
  '#EA580C', '#DC2626', '#7C3AED', '#DB2777', '#475569',
];

const BUSINESS_TYPES = [
  { key: 'cafe', label: 'Quán cà phê & Trà sữa' },
  { key: 'hue_specialty', label: 'Quán đặc sản Huế (Bún bò, Cơm hến, Bánh)' },
  { key: 'restaurant', label: 'Nhà hàng & Quán ăn' },
  { key: 'homestay', label: 'Homestay & Lưu trú nhỏ' },
  { key: 'hotel', label: 'Khách sạn & Lưu trú du lịch' },
  { key: 'convenience', label: 'Siêu thị & Cửa hàng tiện lợi' },
  { key: 'pharmacy', label: 'Nhà thuốc & Phòng khám' },
  { key: 'bank', label: 'Ngân hàng & Tài chính' },
  { key: 'education', label: 'Giáo dục & Đào tạo' },
];

const RADIUS_PRESETS = [500, 1000, 2000, 5000];
const BUDGET_TIERS: Array<{ key: BudgetTier; label: string }> = [
  { key: 'all', label: 'Tất cả' },
  { key: 'under_300', label: 'Dưới 300tr' },
  { key: '300_800', label: '300–800tr' },
  { key: 'over_800', label: 'Trên 800tr' },
];
const BUDGET_FIT_BADGES: Record<BudgetFitStatus, { label: string; className: string }> = {
  comfortable: { label: 'Hợp vốn', className: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  tight: { label: 'Sát vốn', className: 'bg-amber-50 text-amber-800 border-amber-200' },
  over_budget: { label: 'Vượt vốn', className: 'bg-rose-50 text-rose-800 border-rose-200' },
  unsupported: { label: 'Tùy mô hình', className: 'bg-slate-100 text-slate-600 border-slate-200' },
};

function fmtInt(value: number): string {
  return Math.round(value).toLocaleString('vi-VN');
}

function fmt1(value: number): string {
  const normalized = Math.abs(value) < 0.05 ? 0 : value;
  return normalized.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function fmtSigned1(value: number): string {
  const normalized = Math.abs(value) < 0.05 ? 0 : value;
  const prefix = normalized > 0 ? '+' : '';
  return `${prefix}${normalized.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;
}

function fmtK(vnd: number): string {
  return Math.round(vnd / 1000).toLocaleString('vi-VN');
}

const POTENTIAL_WEIGHT_LABELS: Record<string, string> = {
  pop_density: 'Mật độ dân số',
  poi_density: 'Mức độ sầm uất',
  low_competition: 'Ít đối thủ',
  road_access: 'Đường giao thông',
  business_activity: 'Hoạt động kinh doanh',
};

interface BarListItem {
  key: string;
  label: string;
  value: number;
  displayValue: string;
  color?: string;
  onClick?: () => void;
}

const HorizontalBarList: React.FC<{
  title: string;
  items: BarListItem[];
  emptyText?: string;
  defaultColor?: string;
}> = ({ title, items, emptyText = 'Chưa có dữ liệu', defaultColor = '#1D4ED8' }) => {
  const maxVal = Math.max(...items.map((item) => item.value), 1);

  return (
    <div className="rounded-xl border border-slate-200/90 bg-white p-3 space-y-2.5">
      <h3 className="text-xs font-semibold text-slate-800">{title}</h3>
      {items.length === 0 ? (
        <div className="text-xs text-slate-400 py-3 text-center">{emptyText}</div>
      ) : (
        <div className="space-y-2">
          {items.map((item, idx) => {
            const pct = Math.max(3, Math.round((item.value / maxVal) * 100));
            const content = (
              <>
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-700 font-medium truncate" title={item.label}>
                    {item.label}
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums shrink-0">
                    {item.displayValue}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${pct}%`, backgroundColor: item.color || defaultColor }}
                  />
                </div>
              </>
            );

            if (item.onClick) {
              return (
                <button
                  key={`${item.key}-${idx}`}
                  type="button"
                  onClick={item.onClick}
                  className="w-full text-left space-y-1 rounded-md px-1 -mx-1 py-0.5 hover:bg-slate-50 transition-colors"
                >
                  {content}
                </button>
              );
            }
            return (
              <div key={`${item.key}-${idx}`} className="space-y-1">
                {content}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface RightAnalyticsProps {
  activeTab: 'tourism' | 'stats' | 'analysis' | 'rankings';
  onChangeTab: (t: 'tourism' | 'stats' | 'analysis' | 'rankings') => void;
  analysisMode: AnalysisMode;
  onChangeAnalysisMode: (m: AnalysisMode) => void;
  // Tourism intelligence
  tourismData?: TourismOverviewResponse | null;
  tourismLoading?: boolean;
  tourismSeason?: 'all' | 'peak' | 'rainy';
  onChangeTourismSeason?: (s: 'all' | 'peak' | 'rainy') => void;
  tourismTimeOfDay?: 'all' | 'day' | 'night';
  onChangeTourismTimeOfDay?: (t: 'all' | 'day' | 'night') => void;
  tourismAvgSpend?: number;
  onChangeTourismAvgSpend?: (v: number) => void;
  tourismIntlShare?: number;
  onChangeTourismIntlShare?: (v: number) => void;
  provinceStats: any;
  wardStats: any;
  selectedWardCode: string;
  selectedWardName?: string;
  scenarioSummary?: string;
  onClearSelectedWard: () => void;
  onSelectWardFromTable: (wardCode: string, lon?: number, lat?: number) => void;
  onInspectWardCompetitors?: (wardCode: string) => void;
  onSurveyWardLocation?: (wardCode: string) => void;
  // Competitor analysis
  businessType: string;
  onChangeBusinessType: (bt: string) => void;
  competitorData: any;
  // Radius analysis
  radiusM: number;
  onChangeRadiusM: (r: number) => void;
  radiusCenter?: { lat: number; lon: number } | null;
  radiusResult: any;
  radiusLoading: boolean;
  financeOverrides?: FinanceOverrides;
  onChangeFinanceOverrides?: React.Dispatch<React.SetStateAction<FinanceOverrides>>;
  siteComparisonMode: boolean;
  comparisonSites: ComparisonSite[];
  comparisonData: Record<string, { result?: any; loading?: boolean; error?: string }>;
  onStartSiteComparison: () => void;
  onAddCurrentRadiusToComparison?: () => void;
  onRemoveComparisonSite: (id: string) => void;
  onRetryComparisonSite?: (id: string) => void;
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
  onResetPotentialWeights?: () => void;
  potentialResult: any;
  potentialLoading?: boolean;
  potentialError?: string;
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
  tourismData = null,
  tourismLoading = false,
  tourismSeason = 'all',
  onChangeTourismSeason,
  tourismTimeOfDay = 'all',
  onChangeTourismTimeOfDay,
  tourismAvgSpend = 2.1,
  onChangeTourismAvgSpend,
  tourismIntlShare = 30,
  onChangeTourismIntlShare,
  provinceStats,
  wardStats,
  selectedWardCode,
  selectedWardName = '',
  scenarioSummary = '',
  onClearSelectedWard,
  onSelectWardFromTable,
  onInspectWardCompetitors,
  onSurveyWardLocation,
  businessType,
  onChangeBusinessType,
  competitorData,
  radiusM,
  onChangeRadiusM,
  radiusCenter = null,
  radiusResult,
  radiusLoading,
  financeOverrides: financeOverridesProp,
  onChangeFinanceOverrides,
  siteComparisonMode,
  comparisonSites,
  comparisonData,
  onStartSiteComparison,
  onAddCurrentRadiusToComparison,
  onRemoveComparisonSite,
  onRetryComparisonSite,
  onClearComparisonSites,
  onExportComparisonPdf,
  potentialWeights,
  onChangePotentialWeight,
  onResetPotentialWeights,
  potentialResult,
  potentialLoading = false,
  potentialError,
  populationList,
  businessConcentration,
  dataQuality,
}) => {
  const [tableSort, setTableSort] = useState<'population' | 'density' | 'companies_per_km2'>('population');
  const [showWeightsEditor, setShowWeightsEditor] = useState(false);
  const [budgetTier, setBudgetTier] = useState<BudgetTier>('all');
  const [showFinanceEditor, setShowFinanceEditor] = useState(false);
  const [uncontrolledOverrides, setUncontrolledOverrides] = useState<FinanceOverrides>({});
  const [expandedWardCode, setExpandedWardCode] = useState<string | null>(null);
  const [potentialSearch, setPotentialSearch] = useState('');
  const [competitorSearch, setCompetitorSearch] = useState('');

  const financeOverrides = financeOverridesProp ?? uncontrolledOverrides;
  const updateFinanceOverrides = onChangeFinanceOverrides ?? setUncontrolledOverrides;

  // Keep reference to radiusCenter prop unused warning-free
  void radiusCenter;

  const isWardScope = Boolean(selectedWardCode && wardStats);
  const kpis = isWardScope ? wardStats.kpis : provinceStats?.kpis;

  const sortedWards = useMemo(() => {
    const merged = (businessConcentration?.wards || populationList || []).slice();
    merged.sort((a: any, b: any) => (b[tableSort] ?? 0) - (a[tableSort] ?? 0));
    return merged;
  }, [businessConcentration, populationList, tableSort]);

  const topPopItems: BarListItem[] = useMemo(
    () =>
      (provinceStats?.top_10_population_wards || []).map((w: any) => ({
        key: String(w.ward_code),
        label: String(w.name).replace(/^Phường |^Xã /, ''),
        value: Number(w.population) || 0,
        displayValue: `${Number(w.population).toLocaleString('vi-VN')} dân`,
        color: '#1D4ED8',
        onClick: () => onSelectWardFromTable(String(w.ward_code)),
      })),
    [onSelectWardFromTable, provinceStats?.top_10_population_wards],
  );

  const poiBarItems: BarListItem[] = useMemo(
    () =>
      (isWardScope ? wardStats.poi_by_category : provinceStats?.poi_by_category || [])
        .slice(0, 8)
        .map((c: any, idx: number) => ({
          key: String(c.category),
          label: String(c.category_vi),
          value: Number(c.count) || 0,
          displayValue: `${Number(c.count).toLocaleString('vi-VN')} điểm`,
          color: BAR_COLORS[idx % BAR_COLORS.length],
        })),
    [isWardScope, provinceStats?.poi_by_category, wardStats?.poi_by_category],
  );

  const compIndustryItems: BarListItem[] = useMemo(
    () =>
      (isWardScope ? wardStats.companies_by_industry : provinceStats?.companies_by_industry || [])
        .slice(0, 8)
        .map((c: any) => ({
          key: String(c.industry),
          label: String(c.industry),
          value: Number(c.count) || 0,
          displayValue: `${Number(c.count).toLocaleString('vi-VN')} cơ sở`,
          color: '#D97706',
        })),
    [isWardScope, provinceStats?.companies_by_industry, wardStats?.companies_by_industry],
  );

  const filteredCompetitorWards = useMemo(() => {
    const rows = competitorData?.by_ward || [];
    const q = competitorSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r: any) => String(r.ward_name).toLowerCase().includes(q));
  }, [competitorData?.by_ward, competitorSearch]);

  const filteredPotentialRankings = useMemo(() => {
    const rows = potentialResult?.rankings || [];
    const q = potentialSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r: any) => String(r.ward_name).toLowerCase().includes(q));
  }, [potentialResult?.rankings, potentialSearch]);

  const {
    topThreeRankings,
    comfortableBudgetCount,
    totalBudgetCount,
    budgetAllUnsupported,
    budgetNoFit,
    minRequiredCapital,
  } = useMemo(() => {
    const allRows: any[] = Array.isArray(potentialResult?.rankings) ? potentialResult.rankings : [];
    const sortedByScore = [...allRows].sort(
      (a, b) => Number(b.market_potential_score ?? 0) - Number(a.market_potential_score ?? 0),
    );
    if (budgetTier === 'all') {
      return {
        topThreeRankings: sortedByScore.slice(0, 3),
        comfortableBudgetCount: 0,
        totalBudgetCount: allRows.length,
        budgetAllUnsupported: false,
        budgetNoFit: false,
        minRequiredCapital: null as number | null,
      };
    }
    const allUnsupported = allRows.length > 0 && allRows.every(
      (r) => !r.budget_fit || r.budget_fit.fit_by_tier?.[budgetTier] === 'unsupported',
    );
    if (allUnsupported) {
      return {
        topThreeRankings: sortedByScore.slice(0, 3),
        comfortableBudgetCount: 0,
        totalBudgetCount: allRows.length,
        budgetAllUnsupported: true,
        budgetNoFit: false,
        minRequiredCapital: null as number | null,
      };
    }
    const comfortable = sortedByScore.filter(
      (r) => r.budget_fit?.fit_by_tier?.[budgetTier] === 'comfortable',
    );
    const comfortableViable = comfortable.filter(
      (r) => r.budget_fit?.annual_cashflow_million === null
        || r.budget_fit?.annual_cashflow_million === undefined
        || Number(r.budget_fit.annual_cashflow_million) > 0,
    );
    const comfortableNegative = comfortable.filter(
      (r) => r.budget_fit?.annual_cashflow_million !== null
        && r.budget_fit?.annual_cashflow_million !== undefined
        && Number(r.budget_fit.annual_cashflow_million) <= 0,
    );
    const tight = sortedByScore.filter(
      (r) => r.budget_fit?.fit_by_tier?.[budgetTier] === 'tight',
    );
    const combined = [...comfortableViable, ...comfortableNegative, ...tight];
    const capValues = allRows
      .map((r) => Number(r.budget_fit?.required_capital_million))
      .filter((n) => Number.isFinite(n) && n > 0);
    return {
      topThreeRankings: combined.slice(0, 3),
      comfortableBudgetCount: comfortable.length,
      totalBudgetCount: allRows.length,
      budgetAllUnsupported: false,
      budgetNoFit: combined.length === 0,
      minRequiredCapital: capValues.length > 0 ? Math.min(...capValues) : null,
    };
  }, [budgetTier, potentialResult?.rankings]);

  const effectiveUnitEconomics: UnitEconomicsResult | null = useMemo(() => {
    const base: UnitEconomicsResult | undefined = radiusResult?.unit_economics;
    if (!base) return null;
    if (base.status !== 'calculated') return base;
    return recalculateUnitEconomics(base, financeOverrides);
  }, [financeOverrides, radiusResult?.unit_economics]);

  const hasLocalFinanceOverrides = useMemo(
    () => Object.keys(sanitizeFinanceOverrides(financeOverrides)).length > 0,
    [financeOverrides],
  );

  const handleFinanceInputChange = (field: keyof FinanceOverrides, rawValue: string, scale = 1) => {
    if (rawValue.trim() === '') {
      updateFinanceOverrides((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
      return;
    }
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return;
    const scaled = parsed * scale;
    const valid =
      field === 'monthly_rent_million' ? scaled > 0 && scaled <= 500
        : field === 'initial_capex_million' ? scaled > 0 && scaled <= 50_000
          : field === 'avg_ticket_vnd' || field === 'adr_vnd' ? scaled > 0 && scaled <= 50_000_000
            : field === 'peak_orders_per_day' ? scaled > 0 && scaled <= 10_000
              : field === 'room_count' ? scaled >= 1 && scaled <= 500
                : scaled > 0 && scaled <= 100;
    if (!valid) return;
    updateFinanceOverrides((prev) => ({
      ...prev,
      [field]: field === 'room_count' ? Math.round(scaled) : scaled,
    }));
  };

  const isOverviewMode = analysisMode === 'explore';

  return (
    <aside className="flex h-full min-h-0 w-full shrink-0 flex-col border-l border-slate-200 bg-slate-50 lg:w-[380px]">
      {/* Contextual Sub-header ONLY when a mode has 2 sub-views (no duplicate top tabs!) */}
      {isOverviewMode && (
        <div className="px-3.5 py-2.5 border-b border-slate-200 bg-white flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-800">Tổng quan Huế</span>
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
            <button
              type="button"
              onClick={() => onChangeTab('stats')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                activeTab !== 'rankings' ? 'bg-white text-blue-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Biểu đồ
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('rankings')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                activeTab === 'rankings' ? 'bg-white text-blue-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Bảng 40 xã
            </button>
          </div>
        </div>
      )}

      {analysisMode === 'radius' && (
        <div className="px-3.5 py-2.5 border-b border-slate-200 bg-white flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-800">Khảo sát vị trí</span>
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
            <button
              type="button"
              onClick={() => onChangeAnalysisMode('radius')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                !siteComparisonMode ? 'bg-white text-amber-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Đo 1 điểm
            </button>
            <button
              type="button"
              onClick={onStartSiteComparison}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                siteComparisonMode ? 'bg-white text-blue-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              So sánh 2–3 điểm
            </button>
          </div>
        </div>
      )}

      {/* Scrollable Body */}
      <div className="min-h-0 flex-1 overflow-y-auto gis-scroll p-3.5 space-y-3.5">
        {/* ================= MODE 1: HUE TOURISM & SPENDING ================= */}
        {analysisMode === 'tourism' && (
          <TourismPanel
            data={tourismData}
            loading={tourismLoading}
            season={tourismSeason}
            onChangeSeason={(s) => onChangeTourismSeason?.(s)}
            timeOfDay={tourismTimeOfDay}
            onChangeTimeOfDay={(t) => onChangeTourismTimeOfDay?.(t)}
            avgSpendMillion={tourismAvgSpend}
            onChangeAvgSpendMillion={(v) => onChangeTourismAvgSpend?.(v)}
            intlSharePct={tourismIntlShare}
            onChangeIntlSharePct={(v) => onChangeTourismIntlShare?.(v)}
            selectedWardCode={selectedWardCode}
            onSelectWard={onSelectWardFromTable}
          />
        )}

        {/* ================= MODE 2A: OVERVIEW CHARTS ================= */}
        {isOverviewMode && activeTab !== 'rankings' && (
          <>
            {/* Scope Header */}
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {isWardScope ? wardStats.ward_name : 'Toàn Thành phố Huế'}
                </h2>
                <p className="text-[11px] text-slate-500">
                  {isWardScope
                    ? `Hạng #${wardStats.rankings.population_rank}/40 dân số · #${wardStats.rankings.density_rank}/40 mật độ`
                    : 'Dữ liệu 40 xã/phường mới (2025)'}
                </p>
              </div>
              {isWardScope && (
                <button
                  type="button"
                  onClick={onClearSelectedWard}
                  className="text-[11px] px-2 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 flex items-center gap-1 shrink-0"
                >
                  <RotateCcw className="w-3 h-3" />
                  Toàn Huế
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
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-xl bg-white border border-slate-200/90">
                  <div className="text-[11px] text-slate-500 flex items-center gap-1">
                    <Users className="w-3 h-3 text-blue-700" />
                    Dân số (2025)
                  </div>
                  <div className="text-base font-bold text-slate-900 tabular-nums mt-0.5">
                    {Number(kpis.total_population).toLocaleString('vi-VN')}
                  </div>
                  <div className="text-[10px] text-slate-500 tabular-nums">
                    {Number(kpis.population_density).toLocaleString('vi-VN')} ng/km²
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-white border border-slate-200/90">
                  <div className="text-[11px] text-slate-500 flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-teal-600" />
                    Địa điểm (POI)
                  </div>
                  <div className="text-base font-bold text-slate-900 tabular-nums mt-0.5">
                    {Number(kpis.total_pois).toLocaleString('vi-VN')}
                  </div>
                  <div className="text-[10px] text-slate-500 tabular-nums">
                    {Number(kpis.pois_per_1k_pop).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} điểm / 1.000 dân
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-white border border-slate-200/90">
                  <div className="text-[11px] text-slate-500 flex items-center gap-1">
                    <Building2 className="w-3 h-3 text-amber-600" />
                    Doanh nghiệp
                  </div>
                  <div className="text-base font-bold text-slate-900 tabular-nums mt-0.5">
                    {Number(kpis.total_companies).toLocaleString('vi-VN')}
                  </div>
                  <div className="text-[10px] text-slate-500 tabular-nums">
                    {Number(kpis.companies_per_km2).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} DN/km²
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-white border border-slate-200/90">
                  <div className="text-[11px] text-slate-500">Diện tích</div>
                  <div className="text-base font-bold text-slate-900 tabular-nums mt-0.5">
                    {Number(kpis.total_area_km2).toLocaleString('vi-VN')}
                    <span className="text-[10px] font-normal text-slate-500"> km²</span>
                  </div>
                  <div className="text-[10px] text-slate-500 font-medium tabular-nums">
                    {isWardScope ? `Mã ${wardStats.ward_code}` : '21 phường · 19 xã'}
                  </div>
                </div>
              </div>
            )}

            {/* Clean Zero-Overlap Horizontal Bar Lists */}
            {!isWardScope && (
              <HorizontalBarList
                title="Top 10 xã/phường đông dân nhất (bấm để xem)"
                items={topPopItems}
                defaultColor="#1D4ED8"
              />
            )}

            <HorizontalBarList
              title={`Địa điểm theo nhóm ${isWardScope ? `(${wardStats.ward_name})` : ''}`}
              items={poiBarItems}
              emptyText="Chưa có dữ liệu địa điểm trong khu vực này"
            />

            <HorizontalBarList
              title={`Doanh nghiệp theo ngành ${isWardScope ? `(${wardStats.ward_name})` : ''}`}
              items={compIndustryItems}
              emptyText="Chưa ghi nhận doanh nghiệp trong khu vực này"
              defaultColor="#D97706"
            />
          </>
        )}

        {/* ================= MODE 2B: 40-WARD TABLE & QUALITY ================= */}
        {isOverviewMode && activeTab === 'rankings' && (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-800">40 xã/phường của Huế</h3>
              <select
                value={tableSort}
                onChange={(e) => setTableSort(e.target.value as any)}
                className="h-7 px-2 text-[11px] bg-white border border-slate-200 rounded-lg"
              >
                <option value="population">Xếp theo dân số</option>
                <option value="density">Xếp theo mật độ dân</option>
                <option value="companies_per_km2">Xếp theo DN / km²</option>
              </select>
            </div>

            <div className="border border-slate-200 rounded-xl bg-white overflow-hidden max-h-[380px] overflow-y-auto gis-scroll">
              <table className="w-full text-[11px]">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="py-2 px-2 text-left font-medium">#</th>
                    <th className="py-2 px-2 text-left font-medium">Xã / Phường</th>
                    <th className="py-2 px-2 text-right font-medium">Dân số</th>
                    <th className="py-2 px-2 text-right font-medium">Mật độ</th>
                    <th className="py-2 px-2 text-right font-medium">DN</th>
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

            {dataQuality && (
              <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-blue-700" />
                    Nguồn & Chất lượng dữ liệu
                  </span>
                  {dataQuality.all_checks_passed && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-full">
                      <CheckCircle2 className="w-3 h-3" />
                      10/10 đạt
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-600 space-y-1">
                  <div>• Địa giới & Dân số 2025: <b>sapnhap.bando.com.vn</b> (chính thức)</div>
                  <div>• Đường, Quán ăn & Doanh nghiệp: <b>OpenStreetMap</b></div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= MODE 3: COMPETITORS ================= */}
        {analysisMode === 'competitors' && (
          <div className="space-y-3.5">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-600 block">
                Chọn loại hình muốn xem đối thủ
              </label>
              <select
                value={businessType}
                onChange={(e) => onChangeBusinessType(e.target.value)}
                className="w-full h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              >
                {BUSINESS_TYPES.map((b) => (
                  <option key={b.key} value={b.key}>
                    {b.label}
                  </option>
                ))}
              </select>
            </div>

            {competitorData && (
              <>
                {selectedWardCode && (
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-rose-50/70 border border-rose-200 px-2.5 py-1.5 text-[11px]">
                    <span className="text-rose-900 truncate">
                      Đang lọc: <b>{selectedWardName || `Mã ${selectedWardCode}`}</b>
                    </span>
                    <button
                      type="button"
                      onClick={onClearSelectedWard}
                      className="text-[10px] font-medium text-rose-800 hover:underline shrink-0"
                    >
                      Xem toàn Huế
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 tabular-nums">
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200">
                    <div className="text-[11px] text-rose-700 truncate">
                      {selectedWardCode ? `Tại ${selectedWardName || 'khu vực chọn'}` : 'Tổng đối thủ'}
                    </div>
                    <div className="text-lg font-bold text-rose-900">
                      {selectedWardCode && competitorData.filtered_competitors !== undefined
                        ? competitorData.filtered_competitors
                        : competitorData.total_competitors}
                    </div>
                    {selectedWardCode && competitorData.filtered_competitors !== undefined && (
                      <div className="text-[10px] text-rose-700/80">
                        Toàn Huế: {competitorData.total_competitors}
                      </div>
                    )}
                  </div>
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200">
                    <div className="text-[11px] text-slate-600">Có mặt tại</div>
                    <div className="text-lg font-bold text-slate-900">
                      {competitorData.wards_with_competitors}/40 <span className="text-xs font-normal text-slate-500">xã/phường</span>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
                    <input
                      type="text"
                      value={competitorSearch}
                      onChange={(e) => setCompetitorSearch(e.target.value)}
                      placeholder="Tìm nhanh tên xã/phường..."
                      className="w-full h-7 pl-8 pr-2 text-[11px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div className="border border-slate-200 rounded-xl bg-white overflow-hidden max-h-[420px] overflow-y-auto gis-scroll">
                    <table className="w-full text-[11px]">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="py-2 px-2 text-left font-medium">Xã / Phường</th>
                          <th className="py-2 px-2 text-right font-medium">Số lượng</th>
                          <th className="py-2 px-2 text-right font-medium">/km²</th>
                          <th className="py-2 px-2 text-right font-medium">Mức độ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 tabular-nums">
                        {filteredCompetitorWards.map((r: any) => (
                          <tr
                            key={r.ward_code}
                            onClick={() => onSelectWardFromTable(r.ward_code)}
                            className={`hover:bg-slate-50 cursor-pointer ${
                              selectedWardCode === r.ward_code ? 'bg-rose-50/70' : ''
                            }`}
                          >
                            <td className="py-1.5 px-2 font-medium text-slate-800">{r.ward_name}</td>
                            <td className="py-1.5 px-2 text-right font-semibold">{r.competitor_count}</td>
                            <td className="py-1.5 px-2 text-right text-slate-600">
                              {Number(r.competitors_per_km2).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}
                            </td>
                            <td className="py-1.5 px-2 text-right">
                              <span
                                className={`px-1.5 py-0.5 rounded-full text-[10px] font-medium ${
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
              </>
            )}
          </div>
        )}

        {/* ================= MODE 4: RADIUS & SITE COMPARISON ================= */}
        {analysisMode === 'radius' && (
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 gap-2.5 bg-white p-3 rounded-xl border border-slate-200">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-600 block">Loại hình kinh doanh</label>
                <select
                  value={businessType}
                  onChange={(e) => onChangeBusinessType(e.target.value)}
                  className="w-full h-8 px-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                >
                  {BUSINESS_TYPES.map((b) => (
                    <option key={b.key} value={b.key}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-600 block">Bán kính quanh điểm chọn</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {RADIUS_PRESETS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => onChangeRadiusM(r)}
                      className={`py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        radiusM === r
                          ? 'bg-amber-600 text-white border-amber-700'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {r >= 1000 ? `${r / 1000} km` : `${r} m`}
                    </button>
                  ))}
                </div>
              </div>

              {!siteComparisonMode && scenarioSummary && (
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-[10px] text-slate-600">
                  <span className="truncate" title={scenarioSummary}>
                    Kịch bản: <b className="text-orange-900">{scenarioSummary}</b>
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeAnalysisMode('tourism')}
                    className="text-orange-700 hover:underline font-medium shrink-0"
                  >
                    Đổi mùa
                  </button>
                </div>
              )}
            </div>

            {siteComparisonMode && (
              <SiteComparison
                sites={comparisonSites}
                data={comparisonData}
                radiusM={radiusM}
                businessLabel={BUSINESS_TYPES.find((item) => item.key === businessType)?.label || businessType}
                scenarioLabel={scenarioSummary}
                onRemoveSite={onRemoveComparisonSite}
                onRetrySite={onRetryComparisonSite}
                onClear={onClearComparisonSites}
                onExportPdf={onExportComparisonPdf}
              />
            )}

            {!siteComparisonMode && radiusLoading && (
              <div className="p-4 text-xs text-center text-slate-500 bg-white rounded-xl border border-slate-200">
                Đang tính dữ liệu trong bán kính {radiusM >= 1000 ? `${radiusM / 1000} km` : `${radiusM} m`}...
              </div>
            )}

            {!siteComparisonMode && !radiusLoading && !radiusResult && (
              <div className="p-4 text-xs text-amber-950 bg-amber-50 border border-amber-200 rounded-xl space-y-1">
                <div className="font-semibold">Bấm vào 1 vị trí trên bản đồ</div>
                <p className="text-amber-900/90 leading-relaxed">
                  Hệ thống sẽ vẽ vòng tròn {radiusM >= 1000 ? `${radiusM / 1000} km` : `${radiusM} m`} và tính ngay dân số, sức mua du lịch, khách sạn và đối thủ xung quanh.
                </p>
              </div>
            )}

            {!siteComparisonMode && !radiusLoading && radiusResult && (
              <div className="space-y-3">
                {/* Block 2: Unified Area & Tourism Demand Card */}
                <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5 min-w-0">
                      <Landmark className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                      <span className="truncate">Khu vực trong bán kính</span>
                    </span>
                    {onAddCurrentRadiusToComparison && (
                      <button
                        type="button"
                        onClick={onAddCurrentRadiusToComparison}
                        className="shrink-0 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 px-2 py-0.5 text-[10.5px] font-semibold text-blue-900 transition-colors"
                      >
                        {comparisonSites.length >= 3
                          ? 'Thay C'
                          : `+ So sánh (${comparisonSites.length}/3)`}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 tabular-nums">
                    <div className="p-2 rounded-lg bg-amber-50/80 border border-amber-200/80">
                      <div className="text-[10px] text-amber-800">Dân số ước tính</div>
                      <div className="text-sm font-bold text-amber-950 mt-0.5">
                        ~{Number(radiusResult.estimated_population).toLocaleString('vi-VN')}
                      </div>
                      <div className="text-[10px] text-amber-700">
                        Diện tích: {Number(radiusResult.area_km2).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km²
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-rose-50/80 border border-rose-200/80">
                      <div className="text-[10px] text-rose-700">Đối thủ trong vùng</div>
                      <div className="text-sm font-bold text-rose-900 mt-0.5">{radiusResult.competitor_count}</div>
                      <div className="text-[10px] text-rose-600">
                        POI: {radiusResult.poi_count} · DN: {radiusResult.company_count}
                      </div>
                    </div>
                    {radiusResult.tourism_context && (
                      <>
                        <div className="p-2 rounded-lg bg-orange-50/60 border border-orange-100">
                          <div className="text-[10px] text-slate-600">Sức mua / tháng</div>
                          <div className="text-sm font-bold text-orange-900 mt-0.5">
                            ~{Number(radiusResult.tourism_context.estimated_monthly_total_spending_bn).toLocaleString('vi-VN')} tỷ
                          </div>
                          <div className="text-[10px] text-slate-500">
                            Du lịch {Number(radiusResult.tourism_context.tourist_share_pct).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}% · Dân {Number(100 - radiusResult.tourism_context.tourist_share_pct).toLocaleString('vi-VN', { maximumFractionDigits: 0 })}%
                          </div>
                        </div>
                        <div className="p-2 rounded-lg bg-orange-50/60 border border-orange-100">
                          <div className="text-[10px] text-slate-600">Hệ sinh thái du lịch</div>
                          <div className="text-xs font-bold text-slate-900 mt-0.5 leading-snug">
                            {radiusResult.tourism_context.nearby_accommodations} chỗ ở · {radiusResult.tourism_context.nearby_attractions} di sản
                          </div>
                          <div className="text-[10px] text-slate-500">
                            Quán ăn & cafe: {radiusResult.tourism_context.nearby_fb_count}
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  {radiusResult.tourism_context?.nearest_landmarks?.length > 0 && (
                    <div className="flex flex-wrap gap-1 text-[10px]">
                      {radiusResult.tourism_context.nearest_landmarks.map((lm: any) => (
                        <span key={lm.id} className="rounded-full bg-orange-50/70 px-2 py-0.5 border border-orange-200/80 text-slate-700">
                          {lm.name} · {Number(lm.distance_km).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km
                        </span>
                      ))}
                    </div>
                  )}

                  {radiusResult.tourism_context?.simple_advice && (
                    <p className="text-[11px] leading-relaxed text-slate-700">
                      {radiusResult.tourism_context.simple_advice}
                    </p>
                  )}
                </div>

                {/* Block 3: Break-even & Rainy-season Survival */}
                {effectiveUnitEconomics && effectiveUnitEconomics.status === 'unsupported' && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1">
                    <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                      <Calculator className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      Hòa vốn & Gồng mùa mưa
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-600">
                      {effectiveUnitEconomics.note || 'Mô hình này chưa hỗ trợ tính nhanh hòa vốn tự động.'}
                    </p>
                  </div>
                )}

                {effectiveUnitEconomics && effectiveUnitEconomics.status === 'calculated' && effectiveUnitEconomics.assumptions && effectiveUnitEconomics.break_even && effectiveUnitEconomics.peak && effectiveUnitEconomics.rainy && effectiveUnitEconomics.capital && (() => {
                  const a = effectiveUnitEconomics.assumptions;
                  const be = effectiveUnitEconomics.break_even;
                  const peak = effectiveUnitEconomics.peak;
                  const rainy = effectiveUnitEconomics.rainy;
                  const cap = effectiveUnitEconomics.capital;
                  const isRooms = effectiveUnitEconomics.mode === 'rooms';
                  const annualCf = effectiveUnitEconomics.annual_cashflow_million ?? 0;
                  const payback = effectiveUnitEconomics.payback_months;
                  const beOccOver100 = isRooms && be.occupancy_pct !== null && be.occupancy_pct > 100;
                  const roomCount = a.room_count ?? 1;
                  const beRoomsNeeded = isRooms && be.occupancy_pct !== null
                    ? (be.occupancy_pct / 100) * roomCount
                    : null;
                  const primaryWarningCode = effectiveUnitEconomics.warnings?.[0] || null;
                  const statusTone = beOccOver100 || annualCf <= 0 || peak.cashflow_million <= 0
                    ? 'border-rose-200 bg-rose-50 text-rose-900'
                    : rainy.cashflow_million < 0
                      ? 'border-amber-200 bg-amber-50 text-amber-950'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-900';
                  const statusText = primaryWarningCode
                    ? translateFinanceWarning(primaryWarningCode)
                    : (rainy.cashflow_million >= 0
                      ? 'Dòng tiền dự kiến vẫn dương cả mùa mưa (T9–T12).'
                      : 'Cần giữ đủ quỹ dự phòng để vượt qua 4 tháng mùa mưa.');

                  return (
                    <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5" data-testid="unit-economics-card">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                          <Calculator className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          Hòa vốn & Gồng mùa mưa
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowFinanceEditor((v) => !v)}
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-medium transition-colors shrink-0 ${
                            showFinanceEditor
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {showFinanceEditor ? 'Ẩn chỉnh số' : 'Chỉnh số'}
                        </button>
                      </div>

                      <div className="text-[10.5px] text-slate-600 tabular-nums">
                        {isRooms
                          ? `Thuê ${fmt1(a.monthly_rent_million)} tr · Vốn ${fmtInt(a.initial_capex_million)} tr · ${fmtInt(roomCount)} phòng · ${fmtK(a.adr_vnd ?? 0)}k/đêm`
                          : `Thuê ${fmt1(a.monthly_rent_million)} tr · Vốn ${fmtInt(a.initial_capex_million)} tr · Giá đơn ${fmtK(a.avg_ticket_vnd ?? 0)}k · ${fmtInt(a.peak_orders_per_day ?? 0)} đơn/ng`}
                      </div>

                      {showFinanceEditor && (
                        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 space-y-2">
                          <div className="grid grid-cols-2 gap-2">
                            <label className="space-y-0.5 text-[10px] text-slate-600">
                              <span className="block">Tiền thuê/tháng (tr)</span>
                              <input
                                type="number"
                                min={1}
                                max={500}
                                step={1}
                                value={financeOverrides.monthly_rent_million ?? a.monthly_rent_million}
                                onChange={(e) => handleFinanceInputChange('monthly_rent_million', e.target.value)}
                                className="w-full h-7 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                              />
                            </label>
                            <label className="space-y-0.5 text-[10px] text-slate-600">
                              <span className="block">{isRooms ? 'Vốn đầu tư (tr)' : 'Vốn mở quán (tr)'}</span>
                              <input
                                type="number"
                                min={1}
                                max={50000}
                                step={10}
                                value={financeOverrides.initial_capex_million ?? a.initial_capex_million}
                                onChange={(e) => handleFinanceInputChange('initial_capex_million', e.target.value)}
                                className="w-full h-7 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                              />
                            </label>
                            {isRooms ? (
                              <>
                                <label className="space-y-0.5 text-[10px] text-slate-600">
                                  <span className="block">Số phòng</span>
                                  <input
                                    type="number"
                                    min={1}
                                    max={500}
                                    step={1}
                                    value={financeOverrides.room_count ?? a.room_count ?? 1}
                                    onChange={(e) => handleFinanceInputChange('room_count', e.target.value)}
                                    className="w-full h-7 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                                  />
                                </label>
                                <label className="space-y-0.5 text-[10px] text-slate-600">
                                  <span className="block">Giá phòng/đêm (nghìn)</span>
                                  <input
                                    type="number"
                                    min={50}
                                    max={50000}
                                    step={50}
                                    value={Math.round((financeOverrides.adr_vnd ?? a.adr_vnd ?? 0) / 1000)}
                                    onChange={(e) => handleFinanceInputChange('adr_vnd', e.target.value, 1000)}
                                    className="w-full h-7 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                                  />
                                </label>
                                <label className="space-y-0.5 text-[10px] text-slate-600 col-span-2">
                                  <span className="block">Công suất cao điểm (%)</span>
                                  <input
                                    type="number"
                                    min={1}
                                    max={100}
                                    step={5}
                                    value={financeOverrides.peak_occupancy_pct ?? a.peak_occupancy_pct ?? 0}
                                    onChange={(e) => handleFinanceInputChange('peak_occupancy_pct', e.target.value)}
                                    className="w-full h-7 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                                  />
                                </label>
                              </>
                            ) : (
                              <>
                                <label className="space-y-0.5 text-[10px] text-slate-600">
                                  <span className="block">Giá đơn (nghìn)</span>
                                  <input
                                    type="number"
                                    min={5}
                                    max={50000}
                                    step={5}
                                    value={Math.round((financeOverrides.avg_ticket_vnd ?? a.avg_ticket_vnd ?? 0) / 1000)}
                                    onChange={(e) => handleFinanceInputChange('avg_ticket_vnd', e.target.value, 1000)}
                                    className="w-full h-7 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                                  />
                                </label>
                                <label className="space-y-0.5 text-[10px] text-slate-600">
                                  <span className="block">Khách cao điểm (đơn/ng)</span>
                                  <input
                                    type="number"
                                    min={1}
                                    max={10000}
                                    step={5}
                                    value={financeOverrides.peak_orders_per_day ?? a.peak_orders_per_day ?? 0}
                                    onChange={(e) => handleFinanceInputChange('peak_orders_per_day', e.target.value)}
                                    className="w-full h-7 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                                  />
                                </label>
                              </>
                            )}
                          </div>
                          <div className="flex justify-end pt-0.5">
                            <button
                              type="button"
                              onClick={() => updateFinanceOverrides({})}
                              disabled={!hasLocalFinanceOverrides}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <RotateCcw className="w-2.5 h-2.5" />
                              Mặc định
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-1.5 tabular-nums">
                        <div className="rounded-lg border border-slate-200/90 bg-slate-50/70 p-2">
                          <div className="text-[10px] text-slate-500">Hòa vốn mỗi ngày</div>
                          {isRooms ? (
                            beOccOver100 ? (
                              <>
                                <div className="text-[11px] font-bold text-rose-700 leading-tight mt-0.5">
                                  &gt;100% · Chưa hòa vốn được
                                </div>
                                <div className="text-[10px] text-rose-600">
                                  Cần ~{fmt1(be.revenue_million)} tr/tháng
                                </div>
                              </>
                            ) : (
                              <>
                                <div className="text-xs font-bold text-slate-900 mt-0.5">
                                  {be.occupancy_pct !== null ? `${fmt1(be.occupancy_pct)}% công suất` : '—'}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {beRoomsNeeded !== null ? `~${fmt1(beRoomsNeeded)}/${fmtInt(roomCount)} phòng/đêm` : `~${fmt1(be.revenue_million)} tr/tháng`}
                                </div>
                              </>
                            )
                          ) : (
                            <>
                              <div className="text-xs font-bold text-slate-900 mt-0.5">
                                {be.orders_per_day !== null ? `${fmtInt(be.orders_per_day)} đơn/ngày` : '—'}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                ~{fmt1(be.revenue_million)} tr/tháng
                              </div>
                            </>
                          )}
                        </div>

                        <div className="rounded-lg border border-slate-200/90 bg-slate-50/70 p-2">
                          <div className="text-[10px] text-slate-500">Thu hồi vốn setup</div>
                          {payback !== null && payback !== undefined ? (
                            <>
                              <div className="text-xs font-bold text-emerald-800 mt-0.5">
                                ~{fmtInt(payback)} tháng
                              </div>
                              <div className="text-[10px] text-slate-500">
                                Năm: {fmtSigned1(annualCf)} tr
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="text-xs font-bold text-rose-700 mt-0.5">Khó hoàn vốn</div>
                              <div className="text-[10px] text-rose-600">
                                {annualCf <= 0 ? 'Dòng tiền năm âm' : 'Vượt quá 10 năm'}
                              </div>
                            </>
                          )}
                        </div>

                        <div className="rounded-lg border border-slate-200/90 bg-slate-50/70 p-2">
                          <div className="text-[10px] text-slate-500">Cao điểm vs Mùa mưa</div>
                          <div className="text-[11px] font-bold mt-0.5 leading-tight">
                            <span className={peak.cashflow_million >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                              {fmtSigned1(peak.cashflow_million)}
                            </span>
                            <span className="text-slate-400"> → </span>
                            <span className={rainy.cashflow_million >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                              {fmtSigned1(rainy.cashflow_million)}
                            </span>
                            <span className="text-[10px] font-medium text-slate-500"> tr/th</span>
                          </div>
                          <div className="text-[10px] text-slate-500">
                            Mùa mưa (T9–T12) khách còn {fmtInt(rainy.retention_pct)}%
                          </div>
                        </div>

                        <div className="rounded-lg border border-slate-200/90 bg-slate-50/70 p-2">
                          <div className="text-[10px] text-slate-500">Quỹ dự phòng T9–T12</div>
                          <div className="text-xs font-bold text-slate-900 mt-0.5">
                            ~{fmtInt(cap.reserve_million)} tr
                          </div>
                          <div className="text-[10px] text-slate-500">
                            Tổng vốn mở: ~{fmtInt(cap.required_million)} tr (gồm cọc)
                          </div>
                        </div>
                      </div>

                      <div className={`rounded-lg border px-2.5 py-1.5 text-[10.5px] leading-snug ${statusTone}`}>
                        {statusText}
                      </div>
                    </div>
                  );
                })()}

                {radiusResult.is_partially_outside_province && radiusResult.coverage_note && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2 text-[10.5px] text-amber-900 font-medium flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>{radiusResult.coverage_note}</span>
                  </div>
                )}

                {radiusResult.competitors?.length > 0 && (
                  <details className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-slate-800 select-none">
                      Đối thủ gần nhất (hiện {Math.min(radiusResult.competitors.length, 20)} / {radiusResult.competitor_count})
                    </summary>
                    <div className="max-h-44 overflow-y-auto gis-scroll divide-y divide-slate-100 border-t border-slate-100">
                      {radiusResult.competitors.slice(0, 20).map((c: any) => (
                        <div key={c.id} className="px-3 py-1.5 text-[11px] flex items-center justify-between gap-2">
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
                  </details>
                )}

                {(effectiveUnitEconomics?.disclaimer || radiusResult.distance_note) && (
                  <details className="text-[10px] bg-white border border-slate-200 rounded-xl p-2.5 text-slate-600">
                    <summary className="cursor-pointer font-semibold text-slate-800 flex items-center gap-1 select-none">
                      <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                      Lưu ý phương pháp ước tính
                    </summary>
                    <div className="mt-2 pt-2 border-t border-slate-100 space-y-1.5 leading-relaxed">
                      {radiusResult.distance_note && <p>{radiusResult.distance_note}</p>}
                      {effectiveUnitEconomics?.disclaimer && <p>{effectiveUnitEconomics.disclaimer}</p>}
                    </div>
                  </details>
                )}
              </div>
            )}
          </div>
        )}

        {/* ================= MODE 5: MARKET POTENTIAL (GỢI Ý MỞ QUÁN) ================= */}
        {analysisMode === 'potential' && (
          <div className="space-y-3.5">
            {/* Business Type + Collapsible Weights Trigger */}
            <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-600 block">
                  Bạn dự định mở mô hình nào?
                </label>
                <select
                  value={businessType}
                  onChange={(e) => onChangeBusinessType(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                >
                  {BUSINESS_TYPES.map((b) => (
                    <option key={b.key} value={b.key}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-600 block">
                  Ngân sách dự kiến
                </label>
                <div className="grid grid-cols-4 gap-1">
                  {BUDGET_TIERS.map((tier) => (
                    <button
                      key={tier.key}
                      type="button"
                      onClick={() => setBudgetTier(tier.key)}
                      className={`text-[10px] whitespace-nowrap py-1.5 rounded-lg border font-medium transition-colors ${
                        budgetTier === tier.key
                          ? 'bg-emerald-700 text-white border-emerald-800'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {tier.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowWeightsEditor((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-800 hover:text-emerald-950"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Tùy chỉnh trọng số</span>
                  {showWeightsEditor ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                </button>
              </div>

              {showWeightsEditor && (() => {
                const weightItems = [
                  { key: 'w_pop_density', apiKey: 'pop_density', label: 'Mật độ dân số' },
                  { key: 'w_poi_density', apiKey: 'poi_density', label: 'Mức độ sầm uất (POI)' },
                  { key: 'w_low_competition', apiKey: 'low_competition', label: 'Ít đối thủ cạnh tranh' },
                  { key: 'w_road_access', apiKey: 'road_access', label: 'Mạng lưới đường' },
                  { key: 'w_business_activity', apiKey: 'business_activity', label: 'Hoạt động kinh doanh' },
                ] as const;
                const rawSum = weightItems.reduce(
                  (sum, item) => sum + Number((potentialWeights as any)[item.key] || 0),
                  0,
                );
                return (
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    {rawSum === 0 && (
                      <div className="rounded bg-amber-50 px-2 py-1 text-[10px] text-amber-900 border border-amber-200">
                        Tổng đang là 0%; hệ thống tự dùng trọng số mặc định của ngành.
                      </div>
                    )}
                    {weightItems.map((item) => {
                      const val = (potentialWeights as any)[item.key];
                      const effectivePct = rawSum > 0
                        ? Math.round((val / rawSum) * 100)
                        : potentialResult?.weights?.[item.apiKey] !== undefined
                          ? Math.round(Number(potentialResult.weights[item.apiKey]) * 100)
                          : null;
                      return (
                        <div key={item.key} className="space-y-0.5">
                          <div className="flex justify-between text-[11px] text-slate-700">
                            <span>{item.label}</span>
                            <span className="font-semibold tabular-nums">
                              {val}%
                              {effectivePct !== null && rawSum !== 100 && (
                                <span className="ml-1 font-normal text-slate-500">
                                  (hiệu lực {effectivePct}%)
                                </span>
                              )}
                            </span>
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
                    {onResetPotentialWeights && (
                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          onClick={onResetPotentialWeights}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <RotateCcw className="w-2.5 h-2.5" />
                          Mặc định ngành
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Distinct Loading / Error / Empty states for Market Potential */}
            {potentialLoading && !potentialResult && (
              <div className="p-4 text-xs text-center text-slate-500 bg-white rounded-xl border border-slate-200">
                Đang chấm điểm 40 xã/phường tại Huế...
              </div>
            )}

            {!potentialLoading && potentialError && !potentialResult && (
              <div className="p-3.5 text-xs text-rose-900 bg-rose-50 rounded-xl border border-rose-200 space-y-1">
                <div className="font-semibold">Không tải được điểm thị trường</div>
                <p className="text-[11px] leading-relaxed">{potentialError}</p>
              </div>
            )}

            {!potentialLoading && !potentialError && (!potentialResult || !Array.isArray(potentialResult.rankings) || potentialResult.rankings.length === 0) && (
              <div className="p-4 text-xs text-center text-slate-500 bg-white rounded-xl border border-slate-200">
                Chưa có dữ liệu xếp hạng khu vực cho mô hình này.
              </div>
            )}

            {potentialResult && Array.isArray(potentialResult.rankings) && potentialResult.rankings.length > 0 && (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-900">
                      Top 3 khu vực nên khảo sát trước
                    </h3>
                    {budgetTier !== 'all' && !budgetAllUnsupported && (
                      <span className="text-[10px] text-slate-500 tabular-nums shrink-0">
                        Hợp vốn: {comfortableBudgetCount}/{totalBudgetCount} xã/phường
                      </span>
                    )}
                  </div>

                  {budgetTier !== 'all' && budgetAllUnsupported && (
                    <div className="rounded-lg border border-slate-200 bg-slate-100/80 px-2.5 py-1.5 text-[10.5px] text-slate-600">
                      Lọc ngân sách áp dụng cho nhóm F&B & Lưu trú; giữ nguyên Top 3 theo điểm thị trường.
                    </div>
                  )}

                  {budgetTier === 'over_800' && !budgetAllUnsupported && (
                    <div className="text-[10px] text-slate-500">
                      Nhóm &gt;800 tr xét mức thoải mái tới 1,6 tỷ (sát vốn tới 2,5 tỷ).
                    </div>
                  )}

                  {budgetTier !== 'all' && !budgetAllUnsupported && budgetNoFit ? (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2 text-[11px] text-amber-950">
                      <p className="leading-relaxed">
                        Chưa có khu vực nào đủ mức vốn{' '}
                        <b>{BUDGET_TIERS.find((t) => t.key === budgetTier)?.label.toLowerCase()}</b>{' '}
                        cho mô hình này
                        {minRequiredCapital !== null ? ` (vốn tối thiểu ~${fmtInt(minRequiredCapital)} tr)` : ''}.
                        Gợi ý: nâng ngân sách hoặc thử Quán đặc sản Huế.
                      </p>
                      <button
                        type="button"
                        onClick={() => setBudgetTier('all')}
                        className="rounded-lg border border-amber-300 bg-white hover:bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-900 transition-colors"
                      >
                        Xem tất cả mức vốn
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {topThreeRankings.map((r: any) => {
                        const fit = r.budget_fit;
                        const tierStatus: BudgetFitStatus | undefined =
                          budgetTier !== 'all' ? fit?.fit_by_tier?.[budgetTier] : undefined;
                        const isCashflowNegative = fit
                          && fit.annual_cashflow_million !== null
                          && fit.annual_cashflow_million !== undefined
                          && Number(fit.annual_cashflow_million) <= 0;

                        let unifiedBadge: { label: string; className: string } | null = null;
                        if (budgetTier !== 'all' && !budgetAllUnsupported && tierStatus) {
                          if ((tierStatus === 'comfortable' || tierStatus === 'tight') && isCashflowNegative) {
                            unifiedBadge = {
                              label: 'Đủ vốn · Dòng tiền âm',
                              className: 'bg-amber-50 text-amber-900 border-amber-200',
                            };
                          } else {
                            unifiedBadge = BUDGET_FIT_BADGES[tierStatus];
                          }
                        } else if (budgetTier === 'all' && isCashflowNegative) {
                          unifiedBadge = {
                            label: 'Dòng tiền âm',
                            className: 'bg-amber-50 text-amber-900 border-amber-200',
                          };
                        }

                        return (
                          <div
                            key={`top-${r.ward_code}`}
                            className={`rounded-xl border bg-white p-2.5 space-y-1.5 transition-colors ${
                              selectedWardCode === r.ward_code
                                ? 'border-emerald-400 ring-1 ring-emerald-200'
                                : 'border-slate-200 hover:border-emerald-300'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => onSelectWardFromTable(r.ward_code)}
                              className="w-full flex items-center justify-between gap-2 text-left"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 text-[10px] font-bold text-emerald-900 shrink-0 tabular-nums">
                                  #{r.rank}
                                </span>
                                <span className="text-xs font-semibold text-slate-900 truncate">
                                  {r.ward_name}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                                <span className="text-xs font-bold text-emerald-800">
                                  {Number(r.market_potential_score).toLocaleString('vi-VN', {
                                    minimumFractionDigits: 1,
                                    maximumFractionDigits: 1,
                                  })}
                                </span>
                                {unifiedBadge && (
                                  <span className={`px-1.5 py-0.5 rounded-full border text-[10px] font-medium whitespace-nowrap ${unifiedBadge.className}`}>
                                    {unifiedBadge.label}
                                  </span>
                                )}
                              </div>
                            </button>

                            <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] text-slate-500 tabular-nums">
                              <span>{Number(r.population || 0).toLocaleString('vi-VN')} dân</span>
                              <span>{r.accommodation_count ?? 0} chỗ ở</span>
                              <span>{r.attraction_count ?? 0} di sản</span>
                              <span>{r.sector_competitors ?? 0} đối thủ</span>
                            </div>

                            {fit && (
                              <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] tabular-nums text-slate-600">
                                <span>
                                  Mặt bằng: <b className="text-slate-800">{fit.rent_range_million[0]}–{fit.rent_range_million[1]} tr/th</b>
                                </span>
                                {fit.required_capital_million !== null && fit.required_capital_million !== undefined && (
                                  <span className="font-semibold text-slate-800">
                                    Vốn ~{fmtInt(fit.required_capital_million)} tr
                                  </span>
                                )}
                              </div>
                            )}

                            {(r.strength || r.main_risk) && (
                              <div className="text-[10.5px] leading-snug space-y-0.5 pt-0.5">
                                {r.strength && (
                                  <div className="text-emerald-900">
                                    <span className="font-semibold">Điểm mạnh:</span> {r.strength}
                                  </div>
                                )}
                                {r.main_risk && (
                                  <div className="text-amber-900">
                                    <span className="font-semibold">Rủi ro chính:</span> {r.main_risk}
                                  </div>
                                )}
                              </div>
                            )}

                            <div className="flex items-center gap-1.5 pt-1">
                              {onInspectWardCompetitors && (
                                <button
                                  type="button"
                                  onClick={() => onInspectWardCompetitors(r.ward_code)}
                                  className="flex-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-2 py-1 text-[10.5px] font-medium text-slate-700 transition-colors"
                                >
                                  Xem đối thủ
                                </button>
                              )}
                              {onSurveyWardLocation && (
                                <button
                                  type="button"
                                  onClick={() => onSurveyWardLocation(r.ward_code)}
                                  className="flex-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-2 py-1 text-[10.5px] font-semibold text-emerald-900 transition-colors"
                                >
                                  Khảo sát vị trí
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <details className="rounded-xl border border-slate-200 bg-white p-3">
                  <summary className="cursor-pointer text-xs font-semibold text-slate-800 select-none">
                    Bảng xếp hạng đầy đủ 40 xã/phường &amp; 5 tiêu chí
                  </summary>
                  <div className="mt-2.5 pt-2 border-t border-slate-100 space-y-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
                      <input
                        type="text"
                        value={potentialSearch}
                        onChange={(e) => setPotentialSearch(e.target.value)}
                        placeholder="Tìm nhanh tên xã/phường..."
                        className="w-full h-7 pl-8 pr-2 text-[11px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                      />
                    </div>

                    <div className="border border-slate-200 rounded-xl bg-white overflow-hidden max-h-[300px] overflow-y-auto gis-scroll divide-y divide-slate-100">
                      {filteredPotentialRankings.map((r: any) => {
                        const isExpanded = expandedWardCode === r.ward_code;
                        return (
                          <div key={r.ward_code} className="text-[11px]">
                            <button
                              type="button"
                              onClick={() => {
                                setExpandedWardCode(isExpanded ? null : r.ward_code);
                                onSelectWardFromTable(r.ward_code);
                              }}
                              className="w-full px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-50 text-left"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-slate-400 w-5 shrink-0 tabular-nums">#{r.rank}</span>
                                <span className="font-medium text-slate-800 truncate">{r.ward_name}</span>
                                {!r.poi_data_sufficient && (
                                  <span
                                    className="rounded bg-orange-100 px-1 py-0.5 text-[9px] font-semibold text-orange-800 shrink-0"
                                    title={`Chỉ có ${r.poi_count} điểm trên bản đồ`}
                                  >
                                    Ít dữ liệu
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                                <span className="font-bold text-emerald-800">
                                  {Number(r.market_potential_score).toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                </span>
                                <span className="px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-medium">
                                  {r.potential_tier}
                                </span>
                              </div>
                            </button>

                            {isExpanded && r.components && (
                              <div className="px-3 pb-2.5 pt-1 bg-slate-50/80 space-y-1.5 border-t border-slate-100">
                                <div className="text-[10px] text-slate-500">
                                  Chi tiết 5 tiêu chí (thang 0–100):
                                </div>
                                {Object.entries(POTENTIAL_WEIGHT_LABELS).map(([k, label]) => {
                                  const score = Number(r.components[k] ?? 0);
                                  return (
                                    <div key={k} className="space-y-0.5">
                                      <div className="flex justify-between text-[10px]">
                                        <span className="text-slate-600">{label}</span>
                                        <span className="font-semibold text-slate-800 tabular-nums">
                                          {score.toFixed(0)}/100
                                        </span>
                                      </div>
                                      <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                                        <div
                                          className="h-full rounded-full bg-emerald-600"
                                          style={{ width: `${Math.min(100, Math.max(2, score))}%` }}
                                        />
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </details>

                {/* Collapsible Disclaimer & Sensitivity Check so UI stays super clean */}
                <details className="rounded-xl border border-slate-200 bg-white p-3 text-[11px] text-slate-600">
                  <summary className="cursor-pointer font-semibold text-slate-800 flex items-center gap-1.5 select-none">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    Lưu ý cách tính &amp; Kiểm tra độ ổn định Top 10
                  </summary>
                  <div className="mt-2.5 space-y-2.5 pt-2 border-t border-slate-100">
                    <p className="text-[10px] leading-relaxed text-slate-600">
                      Điểm GIS (thang 0–100) dùng để sàng lọc khu vực khảo sát thực địa, tách biệt với ước tính giá thuê và vốn mở quán tham khảo đi kèm từng khu vực. Các xã có dưới {potentialResult.methodology?.low_poi_count_threshold ?? 5} địa điểm được giữ điểm cạnh tranh trung tính 50/100.
                    </p>
                    {potentialResult.sensitivity_analysis?.scenarios?.length > 0 && (
                      <div className="max-h-44 overflow-y-auto border border-slate-100 rounded-lg">
                        <table className="w-full text-[10px]">
                          <thead className="sticky top-0 bg-slate-50 text-slate-600">
                            <tr>
                              <th className="px-1.5 py-1 text-left font-medium">Khi đổi tiêu chí</th>
                              <th className="px-1.5 py-1 text-right font-medium">Đổi</th>
                              <th className="px-1.5 py-1 text-right font-medium">Giữ Top 10</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 tabular-nums">
                            {potentialResult.sensitivity_analysis.scenarios.map((s: any, idx: number) => (
                              <tr key={`${s.weight}-${s.change_pct}-${idx}`}>
                                <td className="px-1.5 py-1 text-slate-700">
                                  {POTENTIAL_WEIGHT_LABELS[s.weight] || s.weight}
                                </td>
                                <td className="px-1.5 py-1 text-right">
                                  {s.change_pct > 0 ? '+' : ''}{s.change_pct}%
                                </td>
                                <td className="px-1.5 py-1 text-right font-medium">
                                  {s.top_10_overlap_count}/10
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </details>
              </>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
