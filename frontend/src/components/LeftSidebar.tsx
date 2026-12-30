import React from 'react';
import {
  Building2,
  ChevronDown,
  ChevronRight,
  Filter,
  Map,
  MapPin,
  RotateCcw,
  Route,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import type { AnalysisMode, FilterOptions, LayerVisibility, PopulationMetric } from '../types/gis';
import { BASEMAP_OPTIONS, POI_CATEGORY_COLORS, ROAD_CLASSES } from '../utils/wemapStyles';

const POI_CATEGORY_EMOJI: Record<string, string> = {
  food_beverage: '🍜',
  retail_market: '🛒',
  shopping_mall: '🛍️',
  education: '🎓',
  healthcare: '🏥',
  finance: '🏦',
  accommodation: '🏨',
  tourism_leisure: '🏛️',
  government: '🏢',
  industrial: '🏭',
  other: '📍',
};

interface LeftSidebarProps {
  basemapId: string;
  onChangeBasemap: (id: string) => void;
  usingBackupBasemap?: boolean;
  analysisMode?: AnalysisMode;
  layers: LayerVisibility;
  onToggleLayer: (key: keyof LayerVisibility) => void;
  layerOpacity: { wards: number; population: number; roads: number };
  onChangeOpacity: (key: 'wards' | 'population' | 'roads', val: number) => void;
  populationMetric: PopulationMetric;
  onChangePopulationMetric: (m: PopulationMetric) => void;
  enabledRoadClasses: string[];
  onToggleRoadClass: (cls: string) => void;
  filterOptions: FilterOptions | null;
  selectedWardCode: string;
  onSelectWardCode: (code: string) => void;
  selectedPoiCategories: string[];
  onTogglePoiCategory: (cat: string) => void;
  selectedIndustry: string;
  onSelectIndustry: (ind: string) => void;
  onResetFilters: () => void;
  onClose?: () => void;
  counts: {
    wards: number;
    roads: number;
    pois: number | null;
    companies: number | null;
  };
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  basemapId, onChangeBasemap,
  usingBackupBasemap = false,
  analysisMode = 'explore',
  layers,
  onToggleLayer,
  layerOpacity,
  onChangeOpacity,
  populationMetric,
  onChangePopulationMetric,
  enabledRoadClasses,
  onToggleRoadClass,
  filterOptions,
  selectedWardCode,
  onSelectWardCode,
  selectedPoiCategories,
  onTogglePoiCategory,
  selectedIndustry,
  onSelectIndustry,
  onResetFilters,
  onClose,
  counts,
}) => {
  const [roadsExpanded, setRoadsExpanded] = React.useState(false);

  const popOverriddenByMode = analysisMode === 'tourism' || analysisMode === 'potential';
  const effectiveActiveLayers = Object.entries(layers).filter(([key, val]) => {
    if (!val) return false;
    if (key === 'population' && popOverriddenByMode) return false;
    return true;
  }).length;

  const hasActiveFilter =
    Boolean(selectedWardCode) || selectedPoiCategories.length > 0 || Boolean(selectedIndustry);

  const layerItems: Array<{
    key: keyof LayerVisibility;
    title: string;
    meta: string;
    icon: React.ReactNode;
    accent: string;
  }> = [
    {
      key: 'population',
      title: 'Màu mật độ dân số',
      meta: '40 xã/phường',
      icon: <Users className="w-3.5 h-3.5" />,
      accent: 'text-teal-700',
    },
    {
      key: 'pois',
      title: 'Địa điểm (Quán ăn, Du lịch...)',
      meta: counts.pois == null ? '—' : `${counts.pois.toLocaleString('vi-VN')} điểm`,
      icon: <MapPin className="w-3.5 h-3.5" />,
      accent: 'text-teal-700',
    },
    {
      key: 'companies',
      title: 'Doanh nghiệp & Cơ sở KD',
      meta: counts.companies == null ? '—' : `${counts.companies.toLocaleString('vi-VN')} cơ sở`,
      icon: <Building2 className="w-3.5 h-3.5" />,
      accent: 'text-amber-700',
    },
    {
      key: 'roads',
      title: 'Đường giao thông',
      meta: `${counts.roads.toLocaleString('vi-VN')} tuyến`,
      icon: <Route className="w-3.5 h-3.5" />,
      accent: 'text-orange-600',
    },
    {
      key: 'wards',
      title: 'Ranh giới 40 xã / phường',
      meta: '21 phường · 19 xã',
      icon: <SlidersHorizontal className="w-3.5 h-3.5" />,
      accent: 'text-teal-800',
    },
    {
      key: 'province',
      title: 'Đường viền TP. Huế',
      meta: '4.947 km²',
      icon: <Map className="w-3.5 h-3.5" />,
      accent: 'text-teal-900',
    },
  ];

  return (
    <aside className="flex h-full w-full shrink-0 flex-col bg-white border-r border-slate-200">
      <div className="px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-slate-900">Lớp bản đồ &amp; Bộ lọc</div>
        {onClose && (
          <button
            type="button"
            aria-label="Đóng bảng lớp bản đồ"
            onClick={onClose}
            className="p-1 rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto gis-scroll p-3 space-y-4">
        <div className="space-y-1">
          <label className="flex items-center justify-between text-xs font-medium">
            Bản đồ nền
            <select className="rounded-lg border border-slate-200 px-2 py-2" value={basemapId}
              onChange={(e) => onChangeBasemap(e.target.value)}>
              {BASEMAP_OPTIONS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
            </select>
          </label>
          {usingBackupBasemap && (
            <div role="status" className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-medium text-amber-900">
              Đang dùng nền Esri
            </div>
          )}
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-semibold text-slate-800">Lớp dữ liệu</span>
            <span className="text-[10px] text-slate-500 tabular-nums">
              {effectiveActiveLayers}/6 đang hiện
            </span>
          </div>

          {layerItems.map((item) => {
            const active = layers[item.key];
            return (
              <div
                key={item.key}
                className={`rounded-lg border transition-colors ${
                  active ? 'border-slate-200 bg-slate-50/70' : 'border-transparent hover:bg-slate-50'
                }`}
              >
                <div className="px-2 py-1.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onToggleLayer(item.key)}
                    className="flex items-center gap-2 text-left min-w-0 flex-1"
                  >
                    <span className={active ? item.accent : 'text-slate-400'}>{item.icon}</span>
                    <div className="min-w-0">
                      <div className={`text-xs font-medium truncate ${active ? 'text-slate-900' : 'text-slate-500'}`}>
                        {item.title}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">{item.meta}</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={active}
                    aria-label={`Bật hoặc tắt ${item.title}`}
                    onClick={() => onToggleLayer(item.key)}
                    className="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-end"
                  >
                    <span
                      className={`relative inline-flex h-4.5 w-8 items-center rounded-full transition-colors ${
                        active ? 'bg-teal-800' : 'bg-slate-200'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                          active ? 'translate-x-4' : 'translate-x-0.5'
                        }`}
                      />
                    </span>
                  </button>
                </div>

                {item.key === 'population' && active && popOverriddenByMode && (
                  <div className="px-2 pb-2 pt-1 border-t border-slate-200/60 text-[10px] text-amber-800">
                    Xem màu dân số ở mục Tổng quan.
                  </div>
                )}

                {item.key === 'population' && active && !popOverriddenByMode && (
                  <div className="px-2 pb-2 pt-1 space-y-1.5 border-t border-slate-200/60">
                    <div className="grid grid-cols-2 gap-1 bg-slate-200/70 p-0.5 rounded-md">
                      <button
                        type="button"
                        onClick={() => onChangePopulationMetric('density')}
                        className={`text-[10px] py-1 rounded font-medium ${
                          populationMetric === 'density' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        Mật độ dân
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangePopulationMetric('population')}
                        className={`text-[10px] py-1 rounded font-medium ${
                          populationMetric === 'population' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        Tổng dân số
                      </button>
                    </div>
                    <div className="flex items-center gap-2 text-[10px] text-slate-500">
                      <span>Độ đậm</span>
                      <input
                        type="range"
                        min={15}
                        max={90}
                        value={Math.round(layerOpacity.population * 100)}
                        onChange={(e) => onChangeOpacity('population', Number(e.target.value) / 100)}
                        className="flex-1 accent-teal-700 h-1"
                      />
                      <span className="tabular-nums w-7 text-right">{Math.round(layerOpacity.population * 100)}%</span>
                    </div>
                  </div>
                )}

                {item.key === 'roads' && active && (
                  <div className="px-2 pb-2 pt-1 border-t border-slate-200/60">
                    <button
                      type="button"
                      onClick={() => setRoadsExpanded((v) => !v)}
                      className="w-full flex items-center justify-between text-[10px] font-medium text-slate-600 hover:text-slate-900 py-0.5"
                    >
                      <span>Chọn loại đường ({enabledRoadClasses.length}/7)</span>
                      {roadsExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                    </button>
                    {roadsExpanded && (
                      <div className="mt-1 space-y-1">
                        {ROAD_CLASSES.map((rc) => (
                          <label key={rc.key} className="flex items-center gap-2 text-[10px] text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={enabledRoadClasses.includes(rc.key)}
                              onChange={() => onToggleRoadClass(rc.key)}
                              className="rounded accent-teal-700"
                            />
                            <span
                              className="inline-block w-3.5 rounded-full"
                              style={{ backgroundColor: rc.color, height: `${Math.max(2, rc.width)}px` }}
                            />
                            <span>{rc.label}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Quick Filters BELOW map layers */}
        <div className="pt-3 border-t border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-slate-500" />
              Lọc nhanh
            </span>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={onResetFilters}
                className="text-[11px] font-medium text-teal-700 hover:text-teal-900 flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                Xóa lọc
              </button>
            )}
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-slate-600 block">
              Khu vực (40 xã/phường)
            </label>
            <select
              value={selectedWardCode}
              onChange={(e) => onSelectWardCode(e.target.value)}
              className="w-full h-8 px-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            >
              <option value="">Toàn Thành phố Huế</option>
              {filterOptions?.wards.map((w) => (
                <option key={w.ward_code} value={w.ward_code}>
                  {w.name} ({w.population.toLocaleString('vi-VN')} dân)
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-slate-600 block">
              Loại địa điểm {selectedPoiCategories.length > 0 ? `(đã chọn ${selectedPoiCategories.length})` : ''}
            </label>
            <div className="flex flex-wrap gap-1">
              {(filterOptions?.poi_categories || []).map((c) => {
                const selected = selectedPoiCategories.includes(c.category);
                const meta = POI_CATEGORY_COLORS[c.category] || { color: '#64748B', short: c.category };
                return (
                  <button
                    key={c.category}
                    type="button"
                    onClick={() => onTogglePoiCategory(c.category)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border transition-colors ${
                      selected
                        ? 'bg-teal-700 border-teal-700 text-white font-medium'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="text-[12px] leading-none">{POI_CATEGORY_EMOJI[c.category] || '📍'}</span>
                    <span>{meta.short}</span>
                    <span className={`text-[10px] tabular-nums ${selected ? 'text-teal-100' : 'text-slate-400'}`}>
                      {c.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-slate-600 block">
              Ngành doanh nghiệp
            </label>
            <select
              value={selectedIndustry}
              onChange={(e) => onSelectIndustry(e.target.value)}
              className="w-full h-8 px-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            >
              <option value="">Tất cả ngành</option>
              {filterOptions?.company_industries.map((ind) => (
                <option key={ind.industry} value={ind.industry}>
                  {ind.industry} ({ind.count})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </aside>
  );
};
