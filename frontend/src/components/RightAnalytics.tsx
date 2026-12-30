import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Camera,
  CheckCircle2,
  Database,
  Landmark,
  MapPin,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Store,
  Users,
} from 'lucide-react';
import type {
  AnalysisMode,
  BusinessConcentrationResponse,
  CompareOverlapResponse,
  CompetitionCounts,
  CompetitorsResponse,
  CompetitionLevel,
  DataQualityResponse,
  FinanceOverrides,
  MarketPotentialResponse,
  PopulationWardItem,
  Premises,
  ProvinceStatisticsResponse,
  RadiusAnalysisResponse,
  RadiusCompetitorItem,
  RadiusPlaceGroup,
  GeoJSONFeatureCollection,
  RoadContext,
  TourismOverviewResponse,
  TravelMode,
  WardStatisticsResponse,
} from '../types/gis';
import type { rankSuggestions } from '../utils/marketPotential';
import { AreaCard, photoFor } from './AreaCard';
import { RadarTabBar } from './OpportunityRadar';
import { SiteComparison, type ComparisonSite, type ComparisonSiteEntry } from './SiteComparison';
import { TourismPanel } from './TourismPanel';

const BAR_COLORS = [
  '#07685e', '#0d9488', '#0f766e', '#14b8a6', '#b45309',
  '#d97706', '#ea580c', '#0284c7', '#115e59', '#64748b',
];

const BUSINESS_TYPE_GROUPS = [
  'F&B (Ăn uống & Đồ uống)',
  'Lưu trú',
  'Bán lẻ & Dịch vụ',
] as const;

type BusinessTypeGroup = (typeof BUSINESS_TYPE_GROUPS)[number];

const BUSINESS_TYPES: ReadonlyArray<{
  key: string;
  label: string;
  group: BusinessTypeGroup;
  hasIndirect: boolean;
}> = [
  { key: 'cafe', label: 'Cà phê & trà sữa', group: 'F&B (Ăn uống & Đồ uống)', hasIndirect: true },
  { key: 'restaurant', label: 'Nhà hàng & quán ăn', group: 'F&B (Ăn uống & Đồ uống)', hasIndirect: false },
  { key: 'homestay', label: 'Homestay', group: 'Lưu trú', hasIndirect: true },
  { key: 'hotel', label: 'Khách sạn', group: 'Lưu trú', hasIndirect: true },
  { key: 'convenience', label: 'Siêu thị & cửa hàng tiện lợi', group: 'Bán lẻ & Dịch vụ', hasIndirect: true },
  { key: 'pharmacy', label: 'Nhà thuốc & phòng khám', group: 'Bán lẻ & Dịch vụ', hasIndirect: true },
  { key: 'bank', label: 'Ngân hàng', group: 'Bán lẻ & Dịch vụ', hasIndirect: true },
  { key: 'education', label: 'Giáo dục', group: 'Bán lẻ & Dịch vụ', hasIndirect: true },
];

function BusinessTypeOptions() {
  return (
    <>
      {BUSINESS_TYPE_GROUPS.map((group) => (
        <optgroup key={group} label={group}>
          {BUSINESS_TYPES.filter((b) => b.group === group).map((b) => (
            <option key={b.key} value={b.key}>
              {b.label}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}

const COMPETITION_LEVEL_STYLES: Record<CompetitionLevel, string> = {
  direct: 'bg-rose-50 border-rose-400 text-rose-900',
  indirect: 'bg-orange-50 border-orange-400 text-orange-900',
  unknown: 'bg-slate-100 border-slate-400 text-slate-900',
};

function CompetitionLevelPicker({
  counts,
  value,
  onChange,
  label,
  showIndirect = true,
}: {
  counts?: CompetitionCounts;
  value: CompetitionLevel;
  onChange: (level: CompetitionLevel) => void;
  label: string;
  showIndirect?: boolean;
}) {
  const levels = showIndirect
    ? ([
        ['direct', 'Trực tiếp'],
        ['indirect', 'Gián tiếp'],
        ['unknown', 'Chưa rõ'],
      ] as const)
    : ([
        ['direct', 'Trực tiếp'],
        ['unknown', 'Chưa rõ'],
      ] as const);
  return (
    <div className={`grid ${showIndirect ? 'grid-cols-3' : 'grid-cols-2'} gap-1`} aria-label={label}>
      {levels.map(([level, title]) => (
        <button key={level} type="button" aria-pressed={value === level}
          aria-label={counts ? `${title} ${counts[level].toLocaleString('vi-VN')}` : title}
          onClick={() => onChange(level)}
          className={`rounded-lg border px-1.5 py-1.5 text-[10px] leading-tight transition-colors ${value === level ? `${COMPETITION_LEVEL_STYLES[level]} shadow-sm` : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
          <span className="block font-medium">{title}</span>
          <span className="tabular-nums">{counts?.[level]?.toLocaleString('vi-VN') ?? '…'}</span>
        </button>
      ))}
    </div>
  );
}

const RADIUS_PRESETS = [500, 1000, 2000, 5000];
const TRAVEL_MINUTE_PRESETS = [5, 10, 15] as const;
const formatEstimatedPopulation = (value: number) => {
  const rounded = value >= 10000 ? Math.round(value / 1000) * 1000 : Math.round(value / 100) * 100;
  return `~${rounded.toLocaleString('vi-VN')}`;
};
const populationMethodLabel = (method?: string) => {
  const value = method?.trim() || '';
  if (/worldpop/i.test(value)) return 'WorldPop 100 m';
  if (/diện tích|area[-_ ]based|area-weight/i.test(value)) return 'Theo diện tích';
  return value || 'Chưa rõ phương pháp';
};
const TRAVEL_MODE_OPTIONS: ReadonlyArray<{ key: TravelMode; label: string }> = [
  { key: 'radius', label: 'Bán kính' },
  { key: 'walk', label: 'Đi bộ' },
  { key: 'motorbike', label: 'Xe máy' },
];
const POTENTIAL_WEIGHT_LABELS: Record<string, string> = {
  pop_density: 'Mật độ dân số',
  poi_density: 'Mức độ sầm uất',
  low_competition: 'Ít đối thủ',
  road_access: 'Đường giao thông',
  business_activity: 'Hoạt động kinh doanh',
};
const ROAD_CLASS_DNA_LABELS: Record<string, string> = {
  national: 'Gần Quốc lộ',
  provincial: 'Gần Tỉnh lộ',
  main: 'Gần đường chính',
  residential: 'Gần đường dân sinh',
  internal: 'Gần đường nội bộ',
  alley: 'Gần kiệt / hẻm',
};

function hasSparseCoverage(ward: CompetitorsResponse['by_ward'][number]) {
  return ward.poi_data_sufficient === false || ward.competition_level === 'Thiếu dữ liệu'
    || (ward.poi_count != null && ward.poi_count < 5);
}

function formatRoadContextChip(
  rc: Partial<Pick<RoadContext, 'nearest_road_name' | 'road_class_vi' | 'distance_m'>>,
): string {
  const displayName = (rc.nearest_road_name ?? '')
    .replace(/\(\s*không tên\s*\)/gi, 'không tên')
    .replace(/\s+/g, ' ')
    .trim();
  const roadClassVi = (rc.road_class_vi ?? '').trim();

  if (displayName) {
    const distanceSuffix =
      rc.distance_m != null && Number.isFinite(rc.distance_m)
        ? ` (~${Math.round(rc.distance_m)} m)`
        : '';
    const baseLabel = `Gần ${displayName}${distanceSuffix}`;
    const shouldAppendClass =
      roadClassVi.length > 0
      && !displayName.toLowerCase().includes(roadClassVi.toLowerCase());
    return shouldAppendClass ? `${baseLabel} · ${roadClassVi}` : baseLabel;
  }

  return roadClassVi;
}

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
}> = ({ title, items, emptyText = 'Chưa có dữ liệu', defaultColor = '#07685e' }) => {
  const maxVal = Math.max(...items.map((item) => item.value), 1);

  return (
    <div className="rounded-xl border border-slate-200/90 bg-white p-3 space-y-2.5">
      <h3 className="text-xs font-semibold text-teal-950">{title}</h3>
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
                  <span className="font-semibold text-teal-950 tabular-nums shrink-0">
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
                  className="w-full text-left space-y-1 rounded-md px-1 -mx-1 py-0.5 hover:bg-teal-50/60 transition-colors"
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
  premises: Premises;
  onChangePremises: (note: Premises) => void;
  atCentroid: boolean;
  radarPanel: React.ReactNode;
  onToggleRadar: () => void;
  onSelectRadarTab?: (tab: 'all' | 'site' | 'sector') => void;
  suggestions: ReturnType<typeof rankSuggestions>;
  activeTab: 'tourism' | 'stats' | 'analysis' | 'rankings';
  onChangeTab: (t: 'tourism' | 'stats' | 'analysis' | 'rankings') => void;
  analysisMode: AnalysisMode;
  onChangeAnalysisMode: (m: AnalysisMode) => void;
  // Tourism intelligence
  tourismData?: TourismOverviewResponse | null;
  tourismLoading?: boolean;
  provinceStats: ProvinceStatisticsResponse | null;
  wardStats: WardStatisticsResponse | null;
  selectedWardCode: string;
  selectedWardName?: string;
  onClearSelectedWard: () => void;
  onSelectWardFromTable: (wardCode: string, lon?: number, lat?: number) => void;
  onInspectWardCompetitors?: (wardCode: string) => void;
  onSurveyWardLocation?: (wardCode: string) => void;
  // Competitor analysis
  businessType: string;
  onChangeBusinessType: (bt: string) => void;
  competitorData: CompetitorsResponse | null;
  competitionLevel?: CompetitionLevel;
  onChangeCompetitionLevel?: (level: CompetitionLevel) => void;
  // Radius analysis
  radiusM: number;
  onChangeRadiusM: (r: number) => void;
  travelMode?: TravelMode;
  travelMinutes?: 5 | 10 | 15;
  onChangeTravelMode?: (mode: TravelMode) => void;
  onChangeTravelMinutes?: (minutes: 5 | 10 | 15) => void;
  radiusCenter?: { lat: number; lon: number } | null;
  radiusResult: RadiusAnalysisResponse | null;
  radiusLoading: boolean;
  radiusPlaceGroup?: RadiusPlaceGroup | null;
  radiusPlacesData?: GeoJSONFeatureCollection<object> | null;
  radiusPlacesLoading?: boolean;
  radiusPlacesError?: string | null;
  onToggleRadiusPlaceGroup?: (group: RadiusPlaceGroup) => void;
  financeOverrides?: FinanceOverrides;
  onChangeFinanceOverrides?: React.Dispatch<React.SetStateAction<FinanceOverrides>>;
  siteComparisonMode: boolean;
  comparisonSites: ComparisonSite[];
  comparisonData: Record<string, ComparisonSiteEntry>;
  comparisonNotice?: string | null;
  overlapData?: CompareOverlapResponse | null;
  overlapLoading?: boolean;
  overlapError?: string | null;
  onRetryOverlap?: () => void;
  onOpenSurveyStreetView?: () => void;
  onSelectCompetitorPlace?: (item: RadiusCompetitorItem) => void;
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
  potentialResult: MarketPotentialResponse | null;
  potentialLoading?: boolean;
  potentialError?: string;
  // Tables & Quality
  populationList: PopulationWardItem[];
  businessConcentration: BusinessConcentrationResponse | null;
  dataQuality: DataQualityResponse | null;
}

export const RightAnalytics: React.FC<RightAnalyticsProps> = ({
  premises,
  onChangePremises,
  atCentroid,
  radarPanel,
  onToggleRadar,
  onSelectRadarTab,
  suggestions,
  activeTab,
  onChangeTab,
  analysisMode,
  onChangeAnalysisMode,
  tourismData = null,
  tourismLoading = false,
  provinceStats,
  wardStats,
  selectedWardCode,
  selectedWardName = '',
  onClearSelectedWard,
  onSelectWardFromTable,
  onInspectWardCompetitors,
  onSurveyWardLocation,
  businessType,
  onChangeBusinessType,
  competitorData,
  competitionLevel = 'direct',
  onChangeCompetitionLevel = () => undefined,
  radiusM,
  onChangeRadiusM,
  travelMode = 'radius',
  travelMinutes = 10,
  onChangeTravelMode,
  onChangeTravelMinutes,
  radiusCenter = null,
  radiusResult,
  radiusLoading,
  radiusPlaceGroup = null,
  radiusPlacesData = null,
  radiusPlacesLoading = false,
  radiusPlacesError = null,
  onToggleRadiusPlaceGroup,
  financeOverrides: financeOverridesProp,
  onChangeFinanceOverrides,
  siteComparisonMode,
  comparisonSites,
  comparisonData,
  comparisonNotice = null,
  overlapData = null,
  overlapLoading = false,
  overlapError = null,
  onRetryOverlap,
  onOpenSurveyStreetView,
  onSelectCompetitorPlace,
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
  const [uncontrolledOverrides, setUncontrolledOverrides] = useState<FinanceOverrides>({});
  const [expandedWardCode, setExpandedWardCode] = useState<string | null>(null);
  const [potentialSearch, setPotentialSearch] = useState('');
  const [competitorSearch, setCompetitorSearch] = useState('');
  const [competitorView, setCompetitorView] = useState<'crowded' | 'whitespaces'>('crowded');

  const financeOverrides = financeOverridesProp ?? uncontrolledOverrides;
  const updateFinanceOverrides = onChangeFinanceOverrides ?? setUncontrolledOverrides;
  const hasIndirect = BUSINESS_TYPES.find((b) => b.key === businessType)?.hasIndirect ?? true;

  void radiusCenter;

  const radiusLabel = radiusM >= 1000 ? `${radiusM / 1000} km` : `${radiusM} m`;
  const catchmentLabel = travelMode === 'walk'
    ? `Đi bộ ${travelMinutes} phút`
    : travelMode === 'motorbike'
      ? `Xe máy ${travelMinutes} phút`
      : `Bán kính ${radiusLabel}`;

  const isWardScope = Boolean(selectedWardCode && wardStats);
  const kpis = isWardScope ? wardStats?.kpis : provinceStats?.kpis;

  const sortedWards = useMemo(() => {
    const merged = (businessConcentration?.wards || populationList || []).slice() as Array<{
      ward_code: string;
      name: string;
      population: number;
      density: number;
      company_count: number;
      companies_per_km2?: number;
      centroid_lon?: number;
      centroid_lat?: number;
    }>;
    merged.sort((a, b) => ((b[tableSort] ?? 0) as number) - ((a[tableSort] ?? 0) as number));
    return merged;
  }, [businessConcentration, populationList, tableSort]);

  const topPopItems: BarListItem[] = useMemo(
    () =>
      (provinceStats?.top_10_population_wards || []).map((w) => ({
        key: String(w.ward_code),
        label: String(w.name).replace(/^Phường |^Xã /, ''),
        value: Number(w.population) || 0,
        displayValue: `${Number(w.population).toLocaleString('vi-VN')} dân`,
        color: '#07685e',
        onClick: () => onSelectWardFromTable(String(w.ward_code)),
      })),
    [onSelectWardFromTable, provinceStats?.top_10_population_wards],
  );

  const poiBarItems: BarListItem[] = useMemo(
    () =>
      (isWardScope ? wardStats?.poi_by_category : provinceStats?.poi_by_category || [])
        ?.slice(0, 8)
        .map((c, idx) => ({
          key: String(c.category),
          label: String(c.category_vi),
          value: Number(c.count) || 0,
          displayValue: `${Number(c.count).toLocaleString('vi-VN')} điểm`,
          color: BAR_COLORS[idx % BAR_COLORS.length],
        })) ?? [],
    [isWardScope, provinceStats?.poi_by_category, wardStats?.poi_by_category],
  );

  const compIndustryItems: BarListItem[] = useMemo(
    () =>
      (isWardScope ? wardStats?.companies_by_industry : provinceStats?.companies_by_industry || [])
        ?.slice(0, 8)
        .map((c) => ({
          key: String(c.industry),
          label: String(c.industry),
          value: Number(c.count) || 0,
          displayValue: `${Number(c.count).toLocaleString('vi-VN')} cơ sở`,
          color: '#b45309',
        })) ?? [],
    [isWardScope, provinceStats?.companies_by_industry, wardStats?.companies_by_industry],
  );

  const filteredCompetitorWards = useMemo(() => {
    const rows = (competitorData?.by_ward || []).slice();
    const q = competitorSearch.trim().toLowerCase();
    const filtered = q
      ? rows.filter((r) => String(r.ward_name).toLowerCase().includes(q))
      : rows;
    if (competitionLevel !== 'direct' || competitorView === 'crowded') return filtered;
    const rankBucket = (item: typeof filtered[number]) => {
      if (hasSparseCoverage(item)) return 3;
      if (item.competitor_count === 0 && item.population >= 10000) return 0;
      if (item.competitor_count > 0) return 1;
      return 2;
    };
    const rpcScore = (item: typeof filtered[number]) => (
      item.residents_per_competitor != null
        ? item.residents_per_competitor
        : item.competitor_count > 0
          ? item.population / item.competitor_count
          : 0
    );
    return filtered.sort((a, b) => {
      const bucketDiff = rankBucket(a) - rankBucket(b);
      if (bucketDiff !== 0) return bucketDiff;
      if (rankBucket(a) === 1) {
        const diff = rpcScore(b) - rpcScore(a);
        if (diff !== 0) return diff;
      }
      return (b.population || 0) - (a.population || 0);
    });
  }, [competitorData?.by_ward, competitorSearch, competitorView, competitionLevel]);

  const maxCompetitorCount = useMemo(
    () => Math.max(...(competitorData?.by_ward || []).map((r) => r.competitor_count), 1),
    [competitorData?.by_ward],
  );

  const filteredPotentialRankings = useMemo(() => {
    const rows = potentialResult?.rankings || [];
    const q = potentialSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => String(r.ward_name).toLowerCase().includes(q));
  }, [potentialResult?.rankings, potentialSearch]);

  const { topThreeRankings } = suggestions;

  const changeRent = (raw: string) => {
    const rent = Number(raw);
    if (raw === '') updateFinanceOverrides({});
    else if (Number.isFinite(rent) && rent >= 0) updateFinanceOverrides({ monthly_rent_million: rent });
  };

  const liveRentPerSqm = useMemo(() => {
    const rent = financeOverrides.monthly_rent_million;
    const areaNum = Number(premises.area);
    if (rent == null || !Number.isFinite(rent) || rent < 0) return null;
    if (!premises.area?.trim() || !Number.isFinite(areaNum) || areaNum <= 0) return null;
    return Math.round((rent * 1_000_000) / areaNum);
  }, [financeOverrides.monthly_rent_million, premises.area]);

  const isRadar = Boolean(radarPanel);
  const panelRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    setCompetitorSearch('');
  }, [businessType]);
  React.useEffect(() => {
    if (panelRef.current) panelRef.current.scrollTop = 0;
  }, [analysisMode, siteComparisonMode, activeTab, isRadar]);
  React.useEffect(() => {
    if (!selectedWardCode || analysisMode !== 'potential') return;
    panelRef.current?.querySelector<HTMLElement>('.area-card[data-selected="true"]')
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [analysisMode, selectedWardCode]);

  const isOverviewMode = analysisMode === 'explore';

  return (
    <aside className="analytics flex h-full min-h-0 w-full shrink-0 flex-col border-l border-slate-200 lg:w-[410px] xl:w-[438px]">
      {isOverviewMode && (
        <div className="px-3.5 py-2.5 border-b border-slate-200 bg-white flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-teal-950">Tổng quan Huế</span>
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
            <button
              type="button"
              onClick={() => onChangeTab('stats')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                activeTab !== 'rankings' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Biểu đồ
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('rankings')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                activeTab === 'rankings' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Bảng 40 xã
            </button>
          </div>
        </div>
      )}

      {analysisMode === 'radius' && (
        <div className="px-3.5 py-2.5 border-b border-slate-200 bg-white flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-teal-950">Khảo sát vị trí</span>
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
            <button
              type="button"
              onClick={() => onChangeAnalysisMode('radius')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                !siteComparisonMode ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Đo 1 điểm
            </button>
            <button
              type="button"
              onClick={onStartSiteComparison}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                siteComparisonMode ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              So sánh 2–3 điểm
            </button>
          </div>
        </div>
      )}

      {/* Scrollable Body */}
      <div ref={panelRef} className="min-h-0 flex-1 overflow-y-auto gis-scroll p-3.5 lg:p-4 space-y-3.5">
        {/* ================= MODE 1: TOURISM ================= */}
        {analysisMode === 'tourism' && (
          <TourismPanel
            data={tourismData}
            loading={tourismLoading}
            selectedWardCode={selectedWardCode}
            onSelectWard={onSelectWardFromTable}
          />
        )}

        {/* ================= MODE 2A: OVERVIEW CHARTS ================= */}
        {isOverviewMode && activeTab !== 'rankings' && (
          <>
            <div className="panel-art">
              <img src={isWardScope && wardStats ? photoFor(wardStats.ward_name) : '/hue/citadel.jpg'} alt="" />
              <div className="hero-content">
                <span className="hero-kicker">
                  {isWardScope && wardStats
                    ? `Hạng #${wardStats.rankings.population_rank}/40 dân số · #${wardStats.rankings.density_rank}/40 mật độ`
                    : 'Nghị quyết 1675/NQ-UBTVQH15 · 2025'}
                </span>
                <div className="flex items-end justify-between gap-2">
                  <h1>{isWardScope && wardStats ? wardStats.ward_name : 'Toàn Thành phố Huế'}</h1>
                  {isWardScope && (
                    <button
                      type="button"
                      onClick={onClearSelectedWard}
                      className="text-[11px] px-2.5 py-1 rounded-full bg-white/90 hover:bg-white text-teal-900 font-semibold flex items-center gap-1 shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Toàn Huế
                    </button>
                  )}
                </div>
              </div>
            </div>

            {isWardScope && wardStats?.merged_from && (
              <div className="text-[11px] bg-teal-50/80 border border-teal-200/80 rounded-xl p-2.5 text-slate-700">
                <span className="font-semibold text-teal-900">Sáp nhập từ: </span>
                {wardStats.merged_from}
              </div>
            )}

            {kpis && (
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-xl bg-white border border-slate-200/90">
                  <div className="text-[11px] text-slate-500 flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 text-teal-700" />
                    Dân số ước tính (2025)
                  </div>
                  <div className="text-base font-bold text-teal-950 tabular-nums mt-0.5">
                    {Number(kpis.total_population).toLocaleString('vi-VN')}
                  </div>
                  <div className="text-[10px] text-slate-500 tabular-nums">
                    {Number(kpis.population_density).toLocaleString('vi-VN')} ng/km²
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-white border border-slate-200/90">
                  <div className="text-[11px] text-slate-500 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-teal-600" />
                    Địa điểm ghi nhận (POI)
                  </div>
                  <div className="text-base font-bold text-teal-950 tabular-nums mt-0.5">
                    {Number(kpis.total_pois).toLocaleString('vi-VN')}
                  </div>
                  <div className="text-[10px] text-slate-500 tabular-nums">
                    {Number(kpis.pois_per_1k_pop).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} điểm / 1.000 dân
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-white border border-slate-200/90">
                  <div className="text-[11px] text-slate-500 flex items-center gap-1">
                    <Building2 className="w-3.5 h-3.5 text-amber-600" />
                    Doanh nghiệp ghi nhận
                  </div>
                  <div className="text-base font-bold text-teal-950 tabular-nums mt-0.5">
                    {Number(kpis.total_companies).toLocaleString('vi-VN')}
                  </div>
                  <div className="text-[10px] text-slate-500 tabular-nums">
                    {Number(kpis.companies_per_km2).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} doanh nghiệp/km²
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-white border border-slate-200/90">
                  <div className="text-[11px] text-slate-500">Diện tích</div>
                  <div className="text-base font-bold text-teal-950 tabular-nums mt-0.5">
                    {Number(kpis.total_area_km2).toLocaleString('vi-VN')}
                    <span className="text-[10px] font-normal text-slate-500"> km²</span>
                  </div>
                  <div className="text-[10px] text-slate-500 font-medium tabular-nums">
                    {isWardScope && wardStats ? `Mã ${wardStats.ward_code}` : '21 phường · 19 xã'}
                  </div>
                </div>
              </div>
            )}

            {!isWardScope && (
              <HorizontalBarList
                title="10 khu vực đông dân nhất"
                items={topPopItems}
                defaultColor="#07685e"
              />
            )}

            <HorizontalBarList
              title={`Địa điểm theo nhóm ${isWardScope && wardStats ? `(${wardStats.ward_name})` : ''}`}
              items={poiBarItems}
              emptyText="Chưa có dữ liệu địa điểm trong khu vực này"
            />

            <HorizontalBarList
              title={`Doanh nghiệp theo ngành ${isWardScope && wardStats ? `(${wardStats.ward_name})` : ''}`}
              items={compIndustryItems}
              emptyText="Chưa ghi nhận doanh nghiệp trong khu vực này"
              defaultColor="#b45309"
            />
          </>
        )}

        {/* ================= MODE 2B: 40-WARD TABLE & QUALITY ================= */}
        {isOverviewMode && activeTab === 'rankings' && (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-teal-950">40 xã/phường của Huế</h3>
              <select
                value={tableSort}
                onChange={(e) => setTableSort(e.target.value as 'population' | 'density' | 'companies_per_km2')}
                className="h-7 px-2 text-[11px] bg-white border border-slate-200 rounded-lg"
              >
                <option value="population">Xếp theo dân số</option>
                <option value="density">Xếp theo mật độ dân</option>
                <option value="companies_per_km2">Xếp theo doanh nghiệp / km²</option>
              </select>
            </div>

            <div className="border border-slate-200 rounded-xl bg-white overflow-hidden max-h-[380px] overflow-y-auto gis-scroll">
              <table className="w-full text-[11px]">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="py-2 px-2 text-left font-medium">#</th>
                    <th className="py-2 px-2 text-left font-medium">Xã / Phường</th>
                    <th className="py-2 px-2 text-right font-medium">Dân số ước tính</th>
                    <th className="py-2 px-2 text-right font-medium">Mật độ</th>
                    <th className="py-2 px-2 text-right font-medium">Doanh nghiệp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {sortedWards.map((w, idx) => (
                    <tr
                      key={w.ward_code}
                      onClick={() => onSelectWardFromTable(w.ward_code, w.centroid_lon, w.centroid_lat)}
                      className={`cursor-pointer hover:bg-teal-50/60 ${
                        selectedWardCode === w.ward_code ? 'bg-amber-50' : ''
                      }`}
                    >
                      <td className="py-1.5 px-2 text-slate-400">{idx + 1}</td>
                      <td className="py-1.5 px-2 font-medium text-teal-950">{w.name}</td>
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
                  <span className="text-xs font-semibold text-teal-950 flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-teal-700" />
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
                  <div>• Đường & Doanh nghiệp: <b>OpenStreetMap</b> · Địa điểm (POI): <b>OpenStreetMap, Overture Maps và Tripmap</b></div>
                  <div>• Ảnh thực tế: <b>Wikimedia Commons</b> (CC BY / CC BY-SA / Public Domain)</div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= MODE 3: COMPETITORS ================= */}
        {analysisMode === 'competitors' && (
          <div className="space-y-3.5">
            <div className="panel-art">
              <img src={selectedWardName ? photoFor(selectedWardName) : '/hue/town.jpg'} alt="" />
              <div className="hero-content">
                <span className="hero-kicker">Phân tích POI & Doanh nghiệp đã khử trùng</span>
                <h1>Đối thủ cạnh tranh</h1>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-600 block">
                Đối thủ cùng ngành
              </label>
              <select
                value={businessType}
                onChange={(e) => onChangeBusinessType(e.target.value)}
                className="w-full h-10 px-2.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
              >
                <BusinessTypeOptions />
              </select>
            </div>

            <CompetitionLevelPicker counts={competitorData?.competition_counts} value={competitionLevel} onChange={onChangeCompetitionLevel} label="Mức độ cạnh tranh" showIndirect={hasIndirect} />

            {competitorData && (
              <>
                {selectedWardCode && (
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-rose-50/80 border border-rose-200 px-3 py-1.5 text-[11px]">
                    <span className="text-rose-900 truncate">
                      Đang lọc: <b>{selectedWardName || `Mã ${selectedWardCode}`}</b>
                    </span>
                    <button
                      type="button"
                      onClick={onClearSelectedWard}
                      className="text-[10.5px] font-semibold text-rose-800 hover:underline shrink-0"
                    >
                      Xem toàn Huế
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 tabular-nums">
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200">
                    <div className="text-[11px] text-rose-700 truncate">
                      {selectedWardCode ? `Tại ${selectedWardName || 'khu vực chọn'}` : competitionLevel === 'direct' ? 'Đối thủ trực tiếp' : competitionLevel === 'indirect' ? 'Đối thủ gián tiếp' : 'Điểm chưa rõ'}
                    </div>
                    <div className="text-lg font-bold text-rose-900">
                      {selectedWardCode && competitorData.filtered_competitors !== undefined
                        ? competitorData.filtered_competitors || 'Chưa ghi nhận'
                        : competitorData.total_competitors || 'Chưa ghi nhận'}
                    </div>
                    {selectedWardCode && competitorData.filtered_competitors !== undefined && (
                      <div className="text-[10px] text-rose-700/80">
                        Toàn Huế: {competitorData.total_competitors}
                      </div>
                    )}
                  </div>
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200">
                    <div className="text-[11px] text-slate-600">Ghi nhận tại</div>
                    <div className="text-lg font-bold text-teal-950">
                      {competitorData.wards_with_competitors}/40{' '}
                      <span className="text-xs font-normal text-slate-500">xã/phường</span>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-[10px] text-slate-500">
                    {competitionLevel === 'direct'
                      ? 'Cùng phân khúc, được tính vào điểm Radar.'
                      : competitionLevel === 'indirect'
                        ? 'Loại hình liên quan, không tính vào điểm cạnh tranh.'
                        : 'Thiếu thông tin phân loại. Cần kiểm tra thêm.'}
                  </p>
                  {competitionLevel === 'direct' && <div className="inline-flex w-full rounded-lg bg-slate-100 p-0.5 border border-slate-200">
                    <button
                      type="button"
                      aria-pressed={competitorView === 'crowded'}
                      onClick={() => setCompetitorView('crowded')}
                      className={`flex-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                        competitorView === 'crowded'
                          ? 'bg-white text-teal-800 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Đông đối thủ
                    </button>
                    <button
                      type="button"
                      aria-pressed={competitorView === 'whitespaces'}
                      onClick={() => setCompetitorView('whitespaces')}
                      className={`flex-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                        competitorView === 'whitespaces'
                          ? 'bg-white text-teal-800 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Vùng ít đối thủ
                    </button>
                  </div>}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
                    <input
                      type="text"
                      value={competitorSearch}
                      onChange={(e) => setCompetitorSearch(e.target.value)}
                      placeholder="Tìm nhanh tên xã/phường..."
                      className="w-full h-8 pl-8 pr-2 text-[11px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                    />
                  </div>
                  <div className="border border-slate-200 rounded-xl bg-white overflow-hidden max-h-[420px] overflow-y-auto gis-scroll">
                    <table className="w-full text-[11px]">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="py-2 px-2 text-left font-medium">Xã / Phường</th>
                          <th className="py-2 px-2 text-right font-medium">Số ghi nhận</th>
                          <th className="py-2 px-2 text-right font-medium">/km²</th>
                          <th className="py-2 px-2 text-right font-medium">Mức độ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 tabular-nums">
                        {filteredCompetitorWards.map((r) => {
                          const sharePct = Math.round((r.competitor_count / maxCompetitorCount) * 100);
                          const isInsufficient = hasSparseCoverage(r);
                          const unrecorded = !isInsufficient && r.competitor_count === 0;
                          const effectiveRpc = r.residents_per_competitor != null
                            ? r.residents_per_competitor
                            : r.competitor_count > 0 && r.population > 0
                              ? Math.round(r.population / r.competitor_count)
                              : null;
                          return (
                            <tr
                              key={r.ward_code}
                              onClick={() => onSelectWardFromTable(r.ward_code)}
                              className={`hover:bg-teal-50/40 cursor-pointer ${
                                selectedWardCode === r.ward_code ? 'bg-rose-50/70' : ''
                              }`}
                            >
                              <td className="py-1.5 px-2 font-medium text-teal-950">
                                <div>{r.ward_name}</div>
                                {competitionLevel === 'direct' && competitorView === 'whitespaces' && !isInsufficient && effectiveRpc != null && (
                                  <div className="text-[10px] font-normal text-teal-800">
                                    ~{effectiveRpc.toLocaleString('vi-VN')} dân / đối thủ
                                  </div>
                                )}
                                <div className="mt-1 h-1 w-full max-w-[110px] rounded-full bg-slate-100 overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-rose-500/80"
                                    style={{ width: `${r.competitor_count > 0 ? Math.max(4, sharePct) : 0}%` }}
                                  />
                                </div>
                              </td>
                              <td className="py-1.5 px-2 text-right font-semibold">{r.competitor_count}</td>
                              <td className="py-1.5 px-2 text-right text-slate-600">
                                {Number(r.competitors_per_km2).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}
                              </td>
                              <td className="py-1.5 px-2 text-right">
                                <span
                                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-medium ${
                                    isInsufficient || unrecorded
                                      ? 'bg-slate-100 text-slate-600'
                                      : r.competition_level === 'Cao'
                                        ? 'bg-rose-100 text-rose-800'
                                        : r.competition_level === 'Trung bình'
                                          ? 'bg-amber-100 text-amber-800'
                                          : 'bg-emerald-100 text-emerald-800'
                                  }`}
                                >
                                  {isInsufficient ? 'Thiếu dữ liệu' : unrecorded ? 'Chưa ghi nhận' : r.competition_level}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
                <p className="text-[10px] leading-relaxed text-slate-500 px-0.5">
                  OSM, Overture Maps và Tripmap · Nhãn trên nền bản đồ có thể khác.
                </p>
              </>
            )}
          </div>
        )}

        {/* ================= MODE 4: RADIUS & SITE COMPARISON ================= */}
        {analysisMode === 'radius' && (
          <div className="space-y-3.5">
            <div className="space-y-2">
              <label className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-700">
                <Store size={15} className="shrink-0 text-teal-700" />
                <select
                  aria-label="Loại hình kinh doanh"
                  value={businessType}
                  onChange={(e) => onChangeBusinessType(e.target.value)}
                  className="min-w-0 flex-1 bg-transparent font-medium text-teal-950 focus:outline-none"
                >
                  <BusinessTypeOptions />
                </select>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label="Chế độ vùng khảo sát"
                  className="inline-flex min-w-[204px] flex-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5"
                >
                  {TRAVEL_MODE_OPTIONS.map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      aria-pressed={travelMode === opt.key}
                      onClick={() => onChangeTravelMode?.(opt.key)}
                      className={`flex-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        travelMode === opt.key
                          ? 'bg-white text-teal-800 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {travelMode === 'radius' ? (
                  <select
                    aria-label="Bán kính"
                    value={radiusM}
                    onChange={(e) => onChangeRadiusM(Number(e.target.value))}
                    className="h-9 shrink-0 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium text-teal-950 focus:outline-none focus:border-teal-600"
                  >
                    {RADIUS_PRESETS.map((r) => <option value={r} key={r}>{r >= 1000 ? r / 1000 + ' km' : r + ' m'}</option>)}
                  </select>
                ) : (
                  <div
                    role="group"
                    aria-label="Thời gian di chuyển"
                    className="inline-flex shrink-0 rounded-xl border border-slate-200 bg-slate-100 p-0.5"
                  >
                    {TRAVEL_MINUTE_PRESETS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={travelMinutes === m}
                        onClick={() => onChangeTravelMinutes?.(m)}
                        className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors tabular-nums ${
                          travelMinutes === m
                            ? 'bg-teal-800 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {m}p
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {siteComparisonMode && (
              <SiteComparison
                sites={comparisonSites}
                data={comparisonData}
                radiusM={radiusM}
                travelMode={travelMode}
                travelMinutes={travelMinutes}
                overlapData={overlapData}
                overlapLoading={overlapLoading}
                overlapError={overlapError}
                onRetryOverlap={onRetryOverlap}
                businessLabel={BUSINESS_TYPES.find((item) => item.key === businessType)?.label || businessType}
                duplicateNotice={comparisonNotice}
                onRemoveSite={onRemoveComparisonSite}
                onRetrySite={onRetryComparisonSite}
                onClear={onClearComparisonSites}
                onExportPdf={onExportComparisonPdf}
              />
            )}

            {!siteComparisonMode && radiusLoading && (
              <div className="p-4 text-xs text-center text-slate-500 bg-white rounded-xl border border-slate-200">
                Đang tính dữ liệu trong {catchmentLabel.toLowerCase()}...
              </div>
            )}

            {!siteComparisonMode && !radiusLoading && !radiusResult && (
              <div className="space-y-3 text-center">
                <div className="panel-art">
                  <img src="/hue/town.jpg" alt="" />
                  <div className="hero-content">
                    <span className="hero-kicker">
                      {travelMode === 'radius' ? 'Khảo sát bán kính' : `Khảo sát ${catchmentLabel.toLowerCase()}`}
                    </span>
                    <h1>Chọn điểm trên bản đồ</h1>
                  </div>
                </div>
                <p className="text-xs text-slate-600 px-2">
                  Bấm vào bất kỳ vị trí nào trong địa giới TP. Huế để xem dân số ước tính, đối thủ, điểm du lịch và ghi chú mặt bằng thực địa.
                </p>
              </div>
            )}

            {!siteComparisonMode && !radiusLoading && radiusResult && (
              <div className="space-y-3">
                {/* Compact visual ward header card with photo + Street View + Add to comparison CTA */}
                <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-white p-2.5">
                  <img
                    src={photoFor(radiusResult.center_ward_name || 'Huế')}
                    alt=""
                    className="h-14 w-16 rounded-xl object-cover shrink-0 bg-slate-100"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-xs font-bold text-teal-950 truncate">
                      {radiusResult.center_ward_name || 'Thành phố Huế'}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="rounded-full bg-teal-50 border border-teal-200 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                        {catchmentLabel}
                      </span>
                      <span className="text-[10.5px] text-slate-500 tabular-nums">
                        {Number(radiusResult.area_km2).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km²
                      </span>
                      {onOpenSurveyStreetView && (
                        <button
                          type="button"
                          onClick={onOpenSurveyStreetView}
                          className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 hover:bg-teal-50 hover:border-teal-200 px-2 py-0.5 text-[10px] font-semibold text-teal-900 transition-colors"
                        >
                          <Camera className="h-2.5 w-2.5" />
                          Street View
                        </button>
                      )}
                    </div>
                  </div>
                  {onAddCurrentRadiusToComparison && (
                    <button
                      type="button"
                      onClick={onAddCurrentRadiusToComparison}
                      className="shrink-0 rounded-xl bg-teal-800 hover:bg-teal-900 px-2.5 py-2 text-[10.5px] font-semibold text-white transition-colors"
                    >
                      {comparisonSites.length >= 3
                        ? 'Thay C'
                        : `+ So sánh (${comparisonSites.length}/3)`}
                    </button>
                  )}
                </div>

                {radiusResult.isochrone_fallback && radiusResult.distance_note && (
                  <div
                    role="alert"
                    data-testid="isochrone-fallback-banner"
                    className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-950 flex items-start gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>{radiusResult.distance_note}</span>
                  </div>
                )}

                {(radiusResult.road_context || (radiusResult.location_dna?.length ?? 0) > 0) && (
                  <div className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-1.5">
                    <div className="text-[11px] font-semibold text-teal-950">Chân dung vị trí</div>
                    <div className="flex flex-wrap gap-1.5">
                      {radiusResult.road_context && formatRoadContextChip(radiusResult.road_context) && (
                        <span className="rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-800">
                          {formatRoadContextChip(radiusResult.road_context)}
                        </span>
                      )}
                      {radiusResult.road_context?.oneway && (
                        <span className="rounded-full bg-amber-100 border border-amber-300 px-2 py-0.5 text-[10.5px] font-semibold text-amber-900">
                          1 chiều
                        </span>
                      )}
                      {radiusResult.location_dna
                        ?.filter((tag) => {
                          if (radiusResult.road_context?.oneway && tag === 'Đường 1 chiều') return false;
                          const roadClassVi = radiusResult.road_context?.road_class_vi?.trim().toLowerCase();
                          if (roadClassVi) {
                            const normalizedTag = tag.trim().toLowerCase();
                            if (normalizedTag === `gần ${roadClassVi}`) return false;
                            const roadClass = radiusResult.road_context?.road_class;
                            const explicitLabel = roadClass ? ROAD_CLASS_DNA_LABELS[roadClass]?.toLowerCase() : undefined;
                            if (explicitLabel && normalizedTag === explicitLabel) return false;
                          }
                          return true;
                        })
                        .map((tag) => (
                          <span
                            key={tag}
                            className="rounded-full bg-teal-50 border border-teal-200 px-2 py-0.5 text-[10.5px] font-medium text-teal-900"
                          >
                            {tag}
                          </span>
                        ))}
                    </div>
                  </div>
                )}

                {/* Uniform 2x2 Icon KPI Grid */}
                <div className="grid grid-cols-2 gap-2 tabular-nums">
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200/90">
                    <div className="text-[10.5px] text-slate-500 flex items-center gap-1">
                      <Users className="w-3 h-3 text-teal-700" /> Dân số ước tính
                    </div>
                    <div className="text-base font-bold text-teal-950 mt-0.5">
                      {formatEstimatedPopulation(Number(radiusResult.estimated_population))}
                    </div>
                    <div className="text-[10px] text-slate-500" title={radiusResult.population_estimation_method}>
                      {populationMethodLabel(radiusResult.population_estimation_method)}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-pressed={radiusPlaceGroup === 'competitors'}
                    disabled={radiusResult.competitor_count === 0 && (!hasIndirect || (radiusResult.competition_counts?.indirect ?? 0) === 0) && (radiusResult.competition_counts?.unknown ?? 0) === 0 && radiusPlaceGroup !== 'competitors'}
                    onClick={() => onToggleRadiusPlaceGroup?.('competitors')}
                    className={`p-2.5 rounded-xl text-left transition-colors hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 ${radiusPlaceGroup === 'competitors' ? 'bg-rose-100 border-2 border-rose-500 shadow-sm' : 'bg-rose-50/70 border border-rose-200/90'}`}
                  >
                    <div className="text-[10.5px] text-rose-700 flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-[#e11d48]" />
                      <Store className="w-3 h-3 text-rose-600" /> Đối thủ trong vùng <span className="font-semibold">· Trực tiếp</span>
                    </div>
                    <div className="text-sm font-bold text-rose-900 mt-0.5">
                      {radiusResult.competitor_count || 'Chưa ghi nhận'}
                    </div>
                    {radiusResult.competitor_count > 0 && radiusResult.poi_count >= 5 && radiusResult.residents_per_competitor != null && (
                      <div className="text-[10px] font-semibold text-rose-800">
                        ~{radiusResult.residents_per_competitor.toLocaleString('vi-VN')} dân / đối thủ
                      </div>
                    )}
                    <div className="text-[10px] text-rose-700/80">
                      POI: {radiusResult.poi_count} · Doanh nghiệp: {radiusResult.company_count}
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-pressed={radiusPlaceGroup === 'accommodation'}
                    disabled={(radiusResult.tourism_context?.nearby_accommodations ?? 0) === 0 && radiusPlaceGroup !== 'accommodation'}
                    onClick={() => onToggleRadiusPlaceGroup?.('accommodation')}
                    className={`p-2.5 rounded-xl text-left transition-colors hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 ${radiusPlaceGroup === 'accommodation' ? 'bg-blue-50 border-2 border-blue-500 shadow-sm' : 'bg-white border border-slate-200/90'}`}
                  >
                    <div className="text-[10.5px] text-slate-500 flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-[#2563eb]" />
                      <Landmark className="w-3 h-3 text-blue-600" /> Lưu trú gần đó
                    </div>
                    <div className="text-base font-bold text-blue-900 mt-0.5">
                      {radiusPlaceGroup === 'accommodation'
                        ? radiusPlacesLoading ? 'Đang tải…' : radiusPlacesError ? 'Lỗi tải' : radiusPlacesData?.features.length ?? radiusResult.tourism_context?.nearby_accommodations ?? '—'
                        : radiusResult.tourism_context?.nearby_accommodations ?? '—'}
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-pressed={radiusPlaceGroup === 'food_beverage'}
                    disabled={(radiusResult.tourism_context?.nearby_fb_count ?? 0) === 0 && radiusPlaceGroup !== 'food_beverage'}
                    onClick={() => onToggleRadiusPlaceGroup?.('food_beverage')}
                    className={`p-2.5 rounded-xl text-left transition-colors hover:bg-violet-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 ${radiusPlaceGroup === 'food_beverage' ? 'bg-violet-50 border-2 border-violet-500 shadow-sm' : 'bg-white border border-slate-200/90'}`}
                  >
                    <div className="text-[10.5px] text-slate-500 flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-[#9333ea]" />
                      <MapPin className="w-3 h-3 text-violet-600" /> Ăn uống gần đó
                    </div>
                    <div className="text-base font-bold text-violet-900 mt-0.5">
                      {radiusPlaceGroup === 'food_beverage'
                        ? radiusPlacesLoading ? 'Đang tải…' : radiusPlacesError ? 'Lỗi tải' : radiusPlacesData?.features.length ?? radiusResult.tourism_context?.nearby_fb_count ?? '—'
                        : radiusResult.tourism_context?.nearby_fb_count ?? '—'}
                    </div>
                  </button>
                </div>
                {radiusPlaceGroup === 'competitors' && <CompetitionLevelPicker counts={radiusResult.competition_counts} value={competitionLevel} onChange={onChangeCompetitionLevel} label="Mức độ cạnh tranh trong vùng" showIndirect={hasIndirect} />}
                {radiusPlaceGroup && radiusPlacesError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-[11px] text-rose-800">Không thể tải địa điểm trong vùng khảo sát: {radiusPlacesError}</p>}

                {(radiusResult.competitor_count === 0 || (radiusResult.poi_count ?? 0) < 5) && (
                  <div
                    role="note"
                    data-testid="basemap-poi-notice"
                    className="rounded-xl border border-amber-200 bg-amber-50/80 px-2.5 py-2 text-[10.5px] leading-relaxed text-amber-950 flex items-start gap-1.5"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      {(radiusResult.poi_count ?? 0) < 5 ? 'Dữ liệu thưa. ' : ''}
                      Có thể còn cơ sở chưa được thống kê. Hãy kiểm tra thực địa.
                    </span>
                  </div>
                )}

                <p className="text-[10px] leading-relaxed text-slate-500 px-0.5">
                  OSM, Overture Maps và Tripmap · Nhãn trên nền bản đồ có thể khác.
                </p>

                {(radiusResult.synergy_anchors?.length ?? 0) > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-2">
                    <div className="text-[11px] font-semibold text-teal-950">Nguồn kéo khách quanh đây</div>
                    <div className="grid grid-cols-2 gap-1.5 tabular-nums">
                      {radiusResult.synergy_anchors?.map((anchor) => (
                        <div
                          key={anchor.key}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-2 py-1.5"
                        >
                          <span className="text-[10.5px] text-slate-600 truncate" title={anchor.label}>
                            {anchor.label}
                          </span>
                          <span className="text-xs font-bold text-teal-950 shrink-0">
                            {anchor.count.toLocaleString('vi-VN')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Nearest 3 Hue landmarks chips */}
                {radiusResult.tourism_context?.nearest_landmarks?.length > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-1.5">
                    <div className="text-[11px] font-semibold text-teal-950">3 mốc du lịch gần nhất</div>
                    <div className="flex flex-wrap gap-1.5">
                      {radiusResult.tourism_context.nearest_landmarks.slice(0, 3).map((lm) => (
                        <span
                          key={lm.id}
                          className="rounded-full bg-amber-50/80 px-2.5 py-0.5 border border-amber-200 text-[10.5px] font-medium text-amber-950"
                        >
                          {lm.name} · {Number(lm.distance_km).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Inline Premises Notes card (replaces deleted PremisesSurvey.tsx) */}
                <section className="premises rounded-2xl border border-teal-200/80 bg-white p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-teal-950">Ghi chú mặt bằng</h3>
                    {liveRentPerSqm != null && (
                      <span className="rounded-full bg-teal-50 border border-teal-200 px-2 py-0.5 text-[10.5px] font-bold text-teal-800 tabular-nums">
                        {liveRentPerSqm.toLocaleString('vi-VN')} đ/m²/tháng
                      </span>
                    )}
                  </div>
                  {atCentroid && (
                    <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[10.5px] text-amber-900">
                      Đang chọn tâm xã/phường. Chạm bản đồ để ghim đúng địa chỉ mặt bằng thực tế.
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="col-span-2">
                      Địa chỉ / tên đường
                      <input
                        type="text"
                        placeholder="VD: 12 Hùng Vương"
                        value={premises.address ?? ''}
                        onChange={(e) => onChangePremises({ ...premises, address: e.target.value })}
                      />
                    </label>
                    <label>
                      Diện tích (m²)
                      <input
                        type="number"
                        min="0"
                        step="any"
                        placeholder="VD: 80"
                        value={premises.area ?? ''}
                        onChange={(e) => onChangePremises({ ...premises, area: e.target.value })}
                      />
                    </label>
                    <label>
                      Mặt tiền (m)
                      <input
                        type="number"
                        min="0"
                        step="any"
                        placeholder="VD: 5"
                        value={premises.frontage ?? ''}
                        onChange={(e) => onChangePremises({ ...premises, frontage: e.target.value })}
                      />
                    </label>
                    <label className="col-span-2">
                      Giá thuê chủ nhà báo (triệu/tháng — nhập 0 nếu miễn thuê)
                      <input
                        type="number"
                        min="0"
                        step="any"
                        placeholder="Để trống nếu chưa hỏi giá"
                        value={financeOverrides.monthly_rent_million ?? ''}
                        onChange={(e) => changeRent(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-medium text-slate-600">Đỗ xe:</span>
                      {(['Có', 'Không'] as const).map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          className="premises-pill"
                          aria-pressed={premises.parking === opt}
                          onClick={() => onChangePremises({ ...premises, parking: premises.parking === opt ? '' : opt })}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-medium text-slate-600">Ngập lụt:</span>
                      {(['Chưa ghi nhận', 'Đã từng'] as const).map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          className={`premises-pill ${opt === 'Đã từng' ? 'premises-pill--warn' : ''}`}
                          aria-pressed={premises.flood === opt}
                          onClick={() => onChangePremises({ ...premises, flood: premises.flood === opt ? '' : opt })}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>
                </section>

                {radiusResult.is_partially_outside_province && radiusResult.coverage_note && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2 text-[10.5px] text-amber-900 font-medium flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>{radiusResult.coverage_note}</span>
                  </div>
                )}

                {radiusResult.competitors?.length > 0 && (
                  <details className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <summary className="disclosure-summary px-3 py-2 text-xs font-semibold text-teal-950">
                      Đối thủ trực tiếp gần nhất ({Math.min(radiusResult.competitors.length, 20)} / {radiusResult.competitor_count})
                    </summary>
                    <div className="max-h-44 overflow-y-auto gis-scroll divide-y divide-slate-100 border-t border-slate-100">
                      {radiusResult.competitors.slice(0, 20).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => onSelectCompetitorPlace?.(c)}
                          className="w-full text-left px-3 py-1.5 text-[11px] flex items-center justify-between gap-2 hover:bg-teal-50/50 transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-800 truncate">{c.name}</div>
                            <div className="text-[10px] text-slate-500 truncate">{c.address || c.ward_name}</div>
                          </div>
                          <span className="text-[10px] font-semibold text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded shrink-0 tabular-nums">
                            {Math.round(c.distance_m)} m
                          </span>
                        </button>
                      ))}
                    </div>
                  </details>
                )}

                {radiusResult.distance_note && (
                  <details className="text-[10.5px] bg-white border border-slate-200 rounded-xl p-2.5 text-slate-600">
                    <summary className="disclosure-summary font-semibold text-teal-950">
                      <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                      Lưu ý phương pháp ước tính
                    </summary>
                    <div className="mt-2 pt-2 border-t border-slate-100 space-y-1.5 leading-relaxed">
                      <p>{radiusResult.distance_note}</p>
                    </div>
                  </details>
                )}
              </div>
            )}
          </div>
        )}

        {/* ================= MODE 5: RADAR / MARKET POTENTIAL ================= */}
        {radarPanel}
        {analysisMode === 'potential' && !isRadar && (
          <div className="space-y-3.5">
            <RadarTabBar
              active="sector"
              onSelect={(tab) => {
                if (tab === 'sector') return;
                if (onSelectRadarTab) onSelectRadarTab(tab);
                else onToggleRadar();
              }}
            />

            <div className="panel-art">
              <img src="/hue/pagoda.jpg" alt="" />
              <div className="hero-content">
                <span className="hero-kicker">Xếp hạng 40 xã/phường</span>
                <h1>Gợi ý theo ngành</h1>
              </div>
            </div>

            <div className="space-y-3">
              <div className="area-filters">
                <label>
                  <Store size={16} />
                  <select
                    aria-label="Loại hình kinh doanh"
                    value={businessType}
                    onChange={(e) => onChangeBusinessType(e.target.value)}
                  >
                    <BusinessTypeOptions />
                  </select>
                </label>
                <button
                  type="button"
                  aria-label="Tùy chỉnh trọng số"
                  title="Tùy chỉnh trọng số"
                  aria-expanded={showWeightsEditor}
                  onClick={() => setShowWeightsEditor((v) => !v)}
                >
                  <SlidersHorizontal size={17} />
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
                  (sum, item) => sum + Number(potentialWeights[item.key] || 0),
                  0,
                );
                return (
                  <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                    {rawSum === 0 && (
                      <div className="rounded bg-amber-50 px-2 py-1 text-[10px] text-amber-900 border border-amber-200">
                        Tổng đang là 0%; hệ thống tự dùng trọng số mặc định của ngành.
                      </div>
                    )}
                    {weightItems.map((item) => {
                      const val = potentialWeights[item.key];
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
                            className="w-full accent-teal-700 h-1"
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
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <h3 className="text-sm font-semibold text-teal-950">Khu vực nổi bật</h3>
                    <span className="text-[11px] text-slate-500">
                      {potentialLoading ? 'Đang cập nhật…' : 'Điểm GIS / 100'}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {topThreeRankings.map((r, index) => (
                      <AreaCard
                        key={r.ward_code}
                        row={r}
                        position={index + 1}
                        selected={selectedWardCode === r.ward_code}
                        onSelect={() => (selectedWardCode === r.ward_code
                          ? onClearSelectedWard()
                          : onSelectWardFromTable(r.ward_code))}
                        onSurvey={onSurveyWardLocation}
                        onCompetitors={onInspectWardCompetitors}
                      />
                    ))}
                  </div>
                </div>

                <details className="rounded-xl border border-slate-200 bg-white p-3">
                  <summary className="disclosure-summary text-xs font-semibold text-teal-950">
                    Xếp hạng {potentialResult.rankings.length} xã, phường
                  </summary>
                  <div className="mt-2.5 pt-2 border-t border-slate-100 space-y-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
                      <input
                        type="text"
                        value={potentialSearch}
                        onChange={(e) => setPotentialSearch(e.target.value)}
                        placeholder="Tìm nhanh tên xã/phường..."
                        className="w-full h-7 pl-8 pr-2 text-[11px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                      />
                    </div>

                    <div className="border border-slate-200 rounded-xl bg-white overflow-hidden max-h-[300px] overflow-y-auto gis-scroll divide-y divide-slate-100">
                      {filteredPotentialRankings.map((r) => {
                        const isExpanded = expandedWardCode === r.ward_code;
                        return (
                          <div key={r.ward_code} className="text-[11px]">
                            <button
                              type="button"
                              onClick={() => {
                                setExpandedWardCode(isExpanded ? null : r.ward_code);
                                onSelectWardFromTable(r.ward_code);
                              }}
                              className="w-full px-3 py-2 flex items-center justify-between gap-2 hover:bg-teal-50/40 text-left"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-slate-400 w-5 shrink-0 tabular-nums">#{r.rank}</span>
                                <span className="font-medium text-teal-950 truncate">{r.ward_name}</span>
                                {!r.poi_data_sufficient && (
                                  <span
                                    className="rounded bg-amber-100 px-1 py-0.5 text-[9px] font-semibold text-amber-800 shrink-0"
                                    title={`Chỉ có ${r.poi_count} điểm trên bản đồ`}
                                  >
                                    Ít dữ liệu
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                                <span className="font-bold text-teal-800">
                                  {Number(r.market_potential_score).toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                </span>
                                <span className="px-1.5 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 text-[10px] font-medium">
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
                                  const score = Number(r.components?.[k as keyof typeof r.components] ?? 0);
                                  const roundedScore = Math.round(score);
                                  return (
                                    <div key={k} className="space-y-0.5">
                                      <div className="flex justify-between text-[10px]">
                                        <span className="text-slate-600">{label}</span>
                                        <span className="font-semibold text-teal-950 tabular-nums">
                                          {roundedScore}/100
                                        </span>
                                      </div>
                                      <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                                        <div
                                          className="h-full rounded-full bg-teal-600"
                                          style={{ width: roundedScore <= 0 ? '0%' : `${Math.min(100, Math.max(2, roundedScore))}%` }}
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

                <details className="rounded-xl border border-slate-200 bg-white p-3 text-[11px] text-slate-600">
                  <summary className="disclosure-summary font-semibold text-teal-950">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    Cách tính điểm
                  </summary>
                  <div className="mt-2.5 space-y-2.5 pt-2 border-t border-slate-100">
                    <p className="text-[10.5px] leading-relaxed text-slate-600">
                      Điểm GIS (0–100) dùng để sàng lọc khu vực khảo sát thực địa. Các xã dưới {potentialResult.methodology?.low_poi_count_threshold ?? 5} địa điểm được giữ điểm cạnh tranh trung tính 50/100. Ảnh thực tế TP. Huế từ Wikimedia Commons (CC BY / CC BY-SA / Public Domain).
                    </p>
                    {potentialResult.sensitivity_analysis?.scenarios && potentialResult.sensitivity_analysis.scenarios.length > 0 && (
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
                            {potentialResult.sensitivity_analysis.scenarios.map((s, idx) => (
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
