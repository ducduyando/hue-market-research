import React from 'react';
import type { AnalysisMode, LayerVisibility, PopulationMetric } from '../types/gis';
import {
  CHOROPLETH_DENSITY_STOPS,
  CHOROPLETH_POPULATION_STOPS,
  CHOROPLETH_POTENTIAL_STOPS,
  ROAD_CLASSES,
} from '../utils/wemapStyles';

interface MapLegendProps {
  layers: LayerVisibility;
  populationMetric: PopulationMetric;
  analysisMode: AnalysisMode;
  enabledRoadClasses: string[];
}

export const MapLegend: React.FC<MapLegendProps> = ({
  layers,
  populationMetric,
  analysisMode,
  enabledRoadClasses,
}) => {
  const showPotential = analysisMode === 'potential';
  const showPopulation = !showPotential && layers.population;

  const stops = showPotential
    ? CHOROPLETH_POTENTIAL_STOPS
    : populationMetric === 'density'
      ? CHOROPLETH_DENSITY_STOPS
      : CHOROPLETH_POPULATION_STOPS;

  const choroplethTitle = showPotential
    ? 'Điểm tiềm năng thị trường (0–100)'
    : populationMetric === 'density'
      ? 'Mật độ dân số (người/km²)'
      : 'Tổng dân số xã/phường (người)';

  return (
    <div className="bg-white/95 backdrop-blur-xs border border-slate-200 rounded-lg shadow-md p-2.5 text-[11px] max-w-[235px] space-y-2 pointer-events-auto">
      <div className="font-semibold text-slate-800 border-b border-slate-100 pb-1">
        Chú giải bản đồ
      </div>

      {(showPotential || showPopulation) && (
        <div className="space-y-1">
          <div className="text-slate-600 font-medium">{choroplethTitle}</div>
          <div className="flex h-2.5 rounded overflow-hidden border border-slate-200">
            {stops.map(([v, c]) => (
              <div key={v} className="flex-1" style={{ backgroundColor: c }} />
            ))}
          </div>
          <div className="flex justify-between text-[10px] text-slate-500 tabular-nums">
            <span>{stops[0][0].toLocaleString('vi-VN')}</span>
            <span>{stops[Math.floor(stops.length / 2)][0].toLocaleString('vi-VN')}</span>
            <span>≥ {stops[stops.length - 1][0].toLocaleString('vi-VN')}</span>
          </div>
        </div>
      )}

      {layers.roads && enabledRoadClasses.length > 0 && (
        <div className="space-y-1">
          <div className="text-slate-600 font-medium">Hệ thống giao thông</div>
          <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
            {ROAD_CLASSES.filter((r) => enabledRoadClasses.includes(r.key)).map((rc) => (
              <div key={rc.key} className="flex items-center gap-1.5 text-[10px] text-slate-600">
                <span
                  className="inline-block w-3.5 rounded-full shrink-0"
                  style={{ backgroundColor: rc.color, height: `${Math.max(2, rc.width)}px` }}
                />
                <span className="truncate">{rc.label}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-1 pt-0.5">
        {layers.pois && (
          <div className="flex items-center gap-2 text-slate-700">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 border border-white shadow-xs shrink-0" />
            <span>POI (phân màu theo danh mục)</span>
          </div>
        )}
        {layers.companies && (
          <div className="flex items-center gap-2 text-slate-700">
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-600 border border-white shadow-xs shrink-0" />
            <span>Doanh nghiệp / Cơ sở KD</span>
          </div>
        )}
        {analysisMode === 'competitors' && (
          <div className="flex items-center gap-2 text-rose-700 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-600 ring-2 ring-rose-200 shrink-0" />
            <span>Đối thủ cạnh tranh trong ngành</span>
          </div>
        )}
        {analysisMode === 'radius' && (
          <div className="flex items-center gap-2 text-amber-800 font-medium">
            <span className="w-3 h-3 rounded-full bg-amber-400/30 border border-amber-600 shrink-0" />
            <span>Vùng bán kính đường chim bay</span>
          </div>
        )}
      </div>
    </div>
  );
};
