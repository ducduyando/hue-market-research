import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { AnalysisMode, LayerVisibility, PopulationMetric } from '../types/gis';
import {
  CHOROPLETH_DENSITY_STOPS,
  CHOROPLETH_POPULATION_STOPS,
  CHOROPLETH_POTENTIAL_STOPS,
  CHOROPLETH_TOURISM_STOPS,
  ROAD_CLASSES,
} from '../utils/wemapStyles';

interface MapLegendProps {
  layers: LayerVisibility;
  populationMetric: PopulationMetric;
  analysisMode: AnalysisMode;
  hasPotentialData?: boolean;
  hasTourismData?: boolean;
  enabledRoadClasses: string[];
}

export const MapLegend: React.FC<MapLegendProps> = ({
  layers,
  populationMetric,
  analysisMode,
  hasPotentialData = true,
  hasTourismData = true,
  enabledRoadClasses,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const showPotential = analysisMode === 'potential' && hasPotentialData;
  const showTourism = analysisMode === 'tourism' && hasTourismData;
  const showPopulation = !showPotential && !showTourism && layers.population;

  const stops = showPotential
    ? CHOROPLETH_POTENTIAL_STOPS
    : showTourism
      ? CHOROPLETH_TOURISM_STOPS
      : populationMetric === 'density'
        ? CHOROPLETH_DENSITY_STOPS
        : CHOROPLETH_POPULATION_STOPS;

  const choroplethTitle = showPotential
    ? 'Điểm gợi ý mở quán (0–100)'
    : showTourism
      ? 'Chi tiêu & du lịch (0–100)'
      : populationMetric === 'density'
        ? 'Mật độ dân (người/km²)'
        : 'Tổng dân số (người)';

  return (
    <div className="bg-white/95 backdrop-blur-sm border border-slate-200/90 rounded-xl shadow-md px-3 py-2.5 text-[10px] w-[216px] pointer-events-auto">
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        className="w-full flex items-center justify-between gap-2 font-semibold text-slate-800"
      >
        <span>Chú giải</span>
        {collapsed ? <ChevronUp className="w-3.5 h-3.5 text-slate-400" /> : <ChevronDown className="w-3.5 h-3.5 text-slate-400" />}
      </button>

      {!collapsed && (
        <div className="mt-1.5 pt-1.5 border-t border-slate-100 space-y-1.5">
          {(showPotential || showTourism || showPopulation) && (
            <div className="space-y-1">
              <div className="text-slate-600 font-medium">{choroplethTitle}</div>
              <div className="flex h-2 rounded-full overflow-hidden border border-slate-200/80">
                {stops.map(([v, c]) => (
                  <div key={v} className="flex-1" style={{ backgroundColor: c }} />
                ))}
              </div>
              <div className="flex justify-between text-[9px] text-slate-500 tabular-nums">
                <span>{stops[0][0].toLocaleString('vi-VN')}</span>
                <span>{stops[Math.floor(stops.length / 2)][0].toLocaleString('vi-VN')}</span>
                <span>≥ {stops[stops.length - 1][0].toLocaleString('vi-VN')}</span>
              </div>
            </div>
          )}

          {layers.roads && enabledRoadClasses.length > 0 && (
            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 pt-0.5">
              {ROAD_CLASSES.filter((r) => enabledRoadClasses.includes(r.key)).slice(0, 4).map((rc) => (
                <div key={rc.key} className="flex items-center gap-1 text-[9px] text-slate-600">
                  <span
                    className="inline-block w-3 rounded-full shrink-0"
                    style={{ backgroundColor: rc.color, height: '2px' }}
                  />
                  <span className="truncate">{rc.label}</span>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-1 pt-0.5">
            {layers.pois && (
              <div className="space-y-1">
                <div className="font-medium text-slate-700">Địa điểm · chạm biểu tượng để xem</div>
                <div className="grid grid-cols-3 gap-x-2 gap-y-1 text-[9px] text-slate-600">
                  <span>🍜 Ăn uống</span><span>🚉 Nhà ga</span><span>🏨 Lưu trú</span><span>🎓 Giáo dục</span>
                  <span>🏥 Y tế</span><span>🏦 Ngân hàng</span><span>🏛️ Du lịch</span>
                </div>
              </div>
            )}
            {layers.companies && (
              <div className="flex items-center gap-1.5 text-slate-700">
                <span className="text-sm">🏬</span>
                <span>Doanh nghiệp</span>
              </div>
            )}
            {analysisMode === 'tourism' && (
              <div className="flex items-center gap-1.5 text-orange-800 font-medium">
                <span className="text-sm">🏛️</span>
                <span>Điểm du lịch nổi bật</span>
              </div>
            )}
            {analysisMode === 'competitors' && (
              <div className="flex items-center gap-1.5 text-rose-700 font-medium">
                <span className="text-sm">🎯</span>
                <span>Đối thủ cùng ngành</span>
              </div>
            )}
            {analysisMode === 'radius' && (
              <div className="flex items-center gap-1.5 text-amber-800 font-medium">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400/30 border border-amber-600 shrink-0" />
                <span>Vùng khảo sát bán kính</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
