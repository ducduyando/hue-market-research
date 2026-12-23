import React from 'react';
import {
  Building2,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Filter,
  Map,
  MapPin,
  RotateCcw,
  Route,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import type { FilterOptions, LayerVisibility, PopulationMetric } from '../types/gis';
import { POI_CATEGORY_COLORS, ROAD_CLASSES } from '../utils/wemapStyles';

interface LeftSidebarProps {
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
  counts: {
    wards: number;
    roads: number;
    pois: number;
    companies: number;
  };
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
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
  counts,
}) => {
  const [roadsExpanded, setRoadsExpanded] = React.useState(false);

  const hasActiveFilter =
    Boolean(selectedWardCode) || selectedPoiCategories.length > 0 || Boolean(selectedIndustry);

  const layerItems: Array<{
    key: keyof LayerVisibility;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    accent: string;
  }> = [
    {
      key: 'province',
      title: '1. Địa giới hành chính tỉnh',
      subtitle: 'Thành phố Huế (2025 · 4.947 km²)',
      icon: <Map className="w-3.5 h-3.5" />,
      accent: 'text-blue-800',
    },
    {
      key: 'wards',
      title: '2. Địa giới xã / phường',
      subtitle: `${counts.wards} ĐVHC mới (21 phường, 19 xã)`,
      icon: <SlidersHorizontal className="w-3.5 h-3.5" />,
      accent: 'text-indigo-700',
    },
    {
      key: 'roads',
      title: '3. Hệ thống giao thông',
      subtitle: `${counts.roads.toLocaleString('vi-VN')} tuyến (7 cấp đường)`,
      icon: <Route className="w-3.5 h-3.5" />,
      accent: 'text-orange-600',
    },
    {
      key: 'pois',
      title: '4. Points of Interest (POI)',
      subtitle: `${counts.pois.toLocaleString('vi-VN')} địa điểm · clustering`,
      icon: <MapPin className="w-3.5 h-3.5" />,
      accent: 'text-emerald-700',
    },
    {
      key: 'population',
      title: '5. Phân bố dân số (Choropleth)',
      subtitle: 'Chính thức NQ 1675/NQ-UBTVQH15',
      icon: <Users className="w-3.5 h-3.5" />,
      accent: 'text-sky-700',
    },
    {
      key: 'companies',
      title: '6. Hệ thống doanh nghiệp',
      subtitle: `${counts.companies.toLocaleString('vi-VN')} doanh nghiệp & cơ sở`,
      icon: <Building2 className="w-3.5 h-3.5" />,
      accent: 'text-amber-700',
    },
  ];

  return (
    <aside className="flex h-full w-full shrink-0 flex-col border-r border-slate-200 bg-white lg:w-[300px]">
      <div className="px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-800">Quản lý 6 lớp dữ liệu GIS</span>
        <span className="text-[11px] text-slate-500 tabular-nums">
          {Object.values(layers).filter(Boolean).length}/6 đang bật
        </span>
      </div>

      <div className="flex-1 overflow-y-auto gis-scroll p-3 space-y-4">
        {/* 6 Layer Toggles */}
        <div className="space-y-2">
          {layerItems.map((item) => {
            const active = layers[item.key];
            return (
              <div
                key={item.key}
                className={`rounded-lg border transition-colors ${
                  active ? 'border-slate-300 bg-slate-50/70' : 'border-slate-200/80 bg-white'
                }`}
              >
                <div className="px-2.5 py-2 flex items-center justify-between gap-2">
                  <button
                    onClick={() => onToggleLayer(item.key)}
                    className="flex items-start gap-2 text-left min-w-0 flex-1"
                  >
                    <span className={`mt-0.5 ${active ? item.accent : 'text-slate-400'}`}>
                      {item.icon}
                    </span>
                    <div className="min-w-0">
                      <div className={`text-xs font-medium truncate ${active ? 'text-slate-900' : 'text-slate-500'}`}>
                        {item.title}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{item.subtitle}</div>
                    </div>
                  </button>

                  <button
                    onClick={() => onToggleLayer(item.key)}
                    aria-label={`Bật hoặc tắt ${item.title}`}
                    className={`p-1 rounded transition-colors ${
                      active ? 'text-blue-700 bg-blue-50 hover:bg-blue-100' : 'text-slate-400 hover:bg-slate-100'
                    }`}
                  >
                    {active ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                </div>

                {/* Ward opacity */}
                {item.key === 'wards' && active && (
                  <div className="px-2.5 pb-2 pt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
                    <span>Độ mờ nền</span>
                    <input
                      type="range"
                      min={0}
                      max={80}
                      value={Math.round(layerOpacity.wards * 100)}
                      onChange={(e) => onChangeOpacity('wards', Number(e.target.value) / 100)}
                      className="flex-1 accent-blue-700 h-1"
                    />
                    <span className="tabular-nums w-7 text-right">{Math.round(layerOpacity.wards * 100)}%</span>
                  </div>
                )}

                {/* Population metric + opacity */}
                {item.key === 'population' && active && (
                  <div className="px-2.5 pb-2.5 pt-1 space-y-2 border-t border-slate-200/70">
                    <div className="grid grid-cols-2 gap-1 bg-slate-200/70 p-0.5 rounded-md">
                      <button
                        onClick={() => onChangePopulationMetric('density')}
                        className={`text-[11px] py-1 rounded font-medium transition-colors ${
                          populationMetric === 'density'
                            ? 'bg-white text-blue-800 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Mật độ (ng/km²)
                      </button>
                      <button
                        onClick={() => onChangePopulationMetric('population')}
                        className={`text-[11px] py-1 rounded font-medium transition-colors ${
                          populationMetric === 'population'
                            ? 'bg-white text-blue-800 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Tổng dân số
                      </button>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                      <span>Độ đậm</span>
                      <input
                        type="range"
                        min={15}
                        max={95}
                        value={Math.round(layerOpacity.population * 100)}
                        onChange={(e) => onChangeOpacity('population', Number(e.target.value) / 100)}
                        className="flex-1 accent-blue-700 h-1"
                      />
                      <span className="tabular-nums w-7 text-right">{Math.round(layerOpacity.population * 100)}%</span>
                    </div>
                  </div>
                )}

                {/* Road sub-groups */}
                {item.key === 'roads' && active && (
                  <div className="px-2.5 pb-2 pt-1 border-t border-slate-200/70">
                    <button
                      onClick={() => setRoadsExpanded((v) => !v)}
                      className="w-full flex items-center justify-between text-[11px] font-medium text-slate-600 hover:text-slate-900 py-0.5"
                    >
                      <span>Lọc 7 nhóm cấp đường ({enabledRoadClasses.length}/7)</span>
                      {roadsExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    </button>
                    {roadsExpanded && (
                      <div className="mt-1.5 space-y-1">
                        {ROAD_CLASSES.map((rc) => {
                          const checked = enabledRoadClasses.includes(rc.key);
                          return (
                            <label
                              key={rc.key}
                              className="flex items-center justify-between gap-2 text-[11px] text-slate-700 cursor-pointer py-0.5"
                            >
                              <span className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => onToggleRoadClass(rc.key)}
                                  className="rounded accent-blue-700"
                                />
                                <span
                                  className="inline-block w-4 rounded-full"
                                  style={{ backgroundColor: rc.color, height: `${Math.max(2, rc.width)}px` }}
                                />
                                <span>{rc.label}</span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Filters Section */}
        <div className="pt-2 border-t border-slate-200 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-slate-500" />
              Bộ lọc khu vực & ngành hàng
            </span>
            {hasActiveFilter && (
              <button
                onClick={onResetFilters}
                className="text-[11px] font-medium text-blue-700 hover:text-blue-900 flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                Đặt lại
              </button>
            )}
          </div>

          {/* Ward Filter */}
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-slate-600 block">
              Xã / Phường (40 ĐVHC năm 2025)
            </label>
            <select
              value={selectedWardCode}
              onChange={(e) => onSelectWardCode(e.target.value)}
              className="w-full h-8 px-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
            >
              <option value="">Toàn Thành phố Huế (40 xã/phường)</option>
              {filterOptions?.wards.map((w) => (
                <option key={w.ward_code} value={w.ward_code}>
                  {w.name} ({w.population.toLocaleString('vi-VN')} dân)
                </option>
              ))}
            </select>
          </div>

          {/* POI Category Filter */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-slate-600 block">
              Danh mục POI {selectedPoiCategories.length > 0 ? `(đã chọn ${selectedPoiCategories.length})` : '(tất cả)'}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {(filterOptions?.poi_categories || []).map((c) => {
                const selected = selectedPoiCategories.includes(c.category);
                const meta = POI_CATEGORY_COLORS[c.category] || { color: '#64748B', short: c.category };
                return (
                  <button
                    key={c.category}
                    onClick={() => onTogglePoiCategory(c.category)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border transition-colors ${
                      selected
                        ? 'bg-blue-50 border-blue-600 text-blue-900 font-medium'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: meta.color }} />
                    <span>{meta.short}</span>
                    <span className="text-[10px] text-slate-400 tabular-nums">{c.count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Company Industry Filter */}
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-slate-600 block">
              Ngành nghề doanh nghiệp
            </label>
            <select
              value={selectedIndustry}
              onChange={(e) => onSelectIndustry(e.target.value)}
              className="w-full h-8 px-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
            >
              <option value="">Tất cả ngành nghề</option>
              {filterOptions?.company_industries.map((ind) => (
                <option key={ind.industry} value={ind.industry}>
                  {ind.industry} ({ind.count})
                </option>
              ))}
            </select>
          </div>

          <button
            onClick={onResetFilters}
            className="w-full py-1.5 px-3 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 flex items-center justify-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Đặt lại tất cả bộ lọc
          </button>
        </div>
      </div>
    </aside>
  );
};
