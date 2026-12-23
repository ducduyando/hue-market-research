import React, { useCallback, useEffect, useRef } from 'react';
import wemapgl from 'wemap-gl-js';
import 'wemap-gl-js/dist/wemap-gl.css';
import type {
  AnalysisMode,
  GeoJSONFeatureCollection,
  LayerVisibility,
  PopulationMetric,
} from '../types/gis';
import {
  BASEMAP_OPTIONS,
  CHOROPLETH_DENSITY_STOPS,
  CHOROPLETH_POPULATION_STOPS,
  CHOROPLETH_POTENTIAL_STOPS,
  HAS_WEMAP_KEY,
  POI_CATEGORY_COLORS,
  ROAD_CLASSES,
  WEMAP_API_KEY,
} from '../utils/wemapStyles';
import { MapLegend } from './MapLegend';

interface WeMapCanvasProps {
  basemapId: string;
  layers: LayerVisibility;
  layerOpacity: { wards: number; population: number; roads: number };
  populationMetric: PopulationMetric;
  enabledRoadClasses: string[];
  analysisMode: AnalysisMode;
  provinceData: GeoJSONFeatureCollection | null;
  wardsData: GeoJSONFeatureCollection | null;
  roadsData: GeoJSONFeatureCollection | null;
  poisData: GeoJSONFeatureCollection | null;
  companiesData: GeoJSONFeatureCollection | null;
  competitorsData: GeoJSONFeatureCollection | null;
  potentialData: GeoJSONFeatureCollection | null;
  radiusBufferData: GeoJSONFeatureCollection | null;
  comparisonSites: GeoJSONFeatureCollection;
  siteComparisonMode: boolean;
  radiusCenter: { lat: number; lon: number } | null;
  selectedWardCode: string;
  onSelectWard: (wardCode: string) => void;
  onPickRadiusCenter: (lat: number, lon: number) => void;
  onViewportChange: (bbox: string, zoom: number) => void;
  flyToTarget: { lon: number; lat: number; zoom?: number; ts: number } | null;
  resetExtentSignal: number;
}

const EMPTY_FC: GeoJSONFeatureCollection = { type: 'FeatureCollection', features: [] };

function escHtml(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildPoiColorExpr(): any {
  const expr: any[] = ['match', ['get', 'category']];
  Object.entries(POI_CATEGORY_COLORS).forEach(([k, v]) => {
    expr.push(k, v.color);
  });
  expr.push('#64748B');
  return expr;
}

function buildRoadColorExpr(): any {
  const expr: any[] = ['match', ['get', 'road_class']];
  ROAD_CLASSES.forEach((rc) => {
    expr.push(rc.key, rc.color);
  });
  expr.push('#94A3B8');
  return expr;
}

function buildRoadWidthExpr(): any {
  const expr: any[] = ['match', ['get', 'road_class']];
  ROAD_CLASSES.forEach((rc) => {
    expr.push(rc.key, rc.width);
  });
  expr.push(1.0);
  return expr;
}

function buildStepExpr(prop: string, stops: Array<[number, string]>): any {
  const expr: any[] = ['step', ['coalesce', ['to-number', ['get', prop]], 0], stops[0][1]];
  for (let i = 1; i < stops.length; i++) {
    expr.push(stops[i][0], stops[i][1]);
  }
  return expr;
}

export const WeMapCanvas: React.FC<WeMapCanvasProps> = ({
  basemapId,
  layers,
  layerOpacity,
  populationMetric,
  enabledRoadClasses,
  analysisMode,
  provinceData,
  wardsData,
  roadsData,
  poisData,
  companiesData,
  competitorsData,
  potentialData,
  radiusBufferData,
  comparisonSites,
  siteComparisonMode,
  radiusCenter,
  selectedWardCode,
  onSelectWard,
  onPickRadiusCenter,
  onViewportChange,
  flyToTarget,
  resetExtentSignal,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const popupRef = useRef<any>(null);
  const radiusMarkerRef = useRef<any>(null);
  const styleReadyRef = useRef(false);
  const currentBasemapRef = useRef(basemapId);

  // Keep latest props in ref for event handlers
  const latestRef = useRef({
    layers,
    layerOpacity,
    populationMetric,
    enabledRoadClasses,
    analysisMode,
    provinceData,
    wardsData,
    roadsData,
    poisData,
    companiesData,
    competitorsData,
    potentialData,
    radiusBufferData,
    comparisonSites,
    siteComparisonMode,
    selectedWardCode,
    onSelectWard,
    onPickRadiusCenter,
    onViewportChange,
  });

  useEffect(() => {
    latestRef.current = {
      layers,
      layerOpacity,
      populationMetric,
      enabledRoadClasses,
      analysisMode,
      provinceData,
      wardsData,
      roadsData,
      poisData,
      companiesData,
      competitorsData,
      potentialData,
      radiusBufferData,
      comparisonSites,
      siteComparisonMode,
      selectedWardCode,
      onSelectWard,
      onPickRadiusCenter,
      onViewportChange,
    };
  });

  const syncAllLayersAndData = useCallback(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const s = latestRef.current;

    const ensureSource = (id: string, data: GeoJSONFeatureCollection | null, extra: Record<string, any> = {}) => {
      const src = map.getSource(id);
      if (src) {
        src.setData(data || EMPTY_FC);
      } else {
        map.addSource(id, { type: 'geojson', data: data || EMPTY_FC, ...extra });
      }
    };

    ensureSource('hue-province', s.provinceData);
    ensureSource('hue-wards', s.wardsData);
    ensureSource('hue-potential', s.potentialData);
    ensureSource('hue-roads', s.roadsData);
    ensureSource('hue-pois', s.poisData, {
      cluster: true,
      clusterMaxZoom: 14,
      clusterRadius: 48,
    });
    ensureSource('hue-companies', s.companiesData, {
      cluster: true,
      clusterMaxZoom: 14,
      clusterRadius: 44,
    });
    ensureSource('hue-competitors', s.competitorsData);
    ensureSource('hue-radius-buffer', s.radiusBufferData);
    ensureSource('hue-comparison-sites', s.comparisonSites);

    const addIfMissing = (layerDef: any) => {
      if (!map.getLayer(layerDef.id)) {
        map.addLayer(layerDef);
      }
    };

    // 1. Ward base fill (Layer 2)
    addIfMissing({
      id: 'wards-fill',
      type: 'fill',
      source: 'hue-wards',
      paint: {
        'fill-color': [
          'match',
          ['get', 'unit_type'],
          'Phường', '#3B82F6',
          '#10B981',
        ],
        'fill-opacity': s.layerOpacity.wards,
      },
    });

    // 2. Population Choropleth fill (Layer 5)
    addIfMissing({
      id: 'population-fill',
      type: 'fill',
      source: 'hue-wards',
      paint: {
        'fill-color': buildStepExpr(
          s.populationMetric,
          s.populationMetric === 'density' ? CHOROPLETH_DENSITY_STOPS : CHOROPLETH_POPULATION_STOPS
        ),
        'fill-opacity': s.layerOpacity.population,
      },
    });

    // 3. Market Potential Choropleth fill (Section 6.5)
    addIfMissing({
      id: 'potential-fill',
      type: 'fill',
      source: 'hue-potential',
      paint: {
        'fill-color': buildStepExpr('market_potential_score', CHOROPLETH_POTENTIAL_STOPS),
        'fill-opacity': 0.72,
      },
    });

    // 4. Ward outline & selected ward highlight
    addIfMissing({
      id: 'wards-outline',
      type: 'line',
      source: 'hue-wards',
      paint: {
        'line-color': '#1E3A8A',
        'line-width': 1.3,
        'line-opacity': 0.9,
      },
    });

    addIfMissing({
      id: 'wards-selected-outline',
      type: 'line',
      source: 'hue-wards',
      filter: ['==', ['get', 'ward_code'], s.selectedWardCode || '__none__'],
      paint: {
        'line-color': '#D97706',
        'line-width': 3.2,
      },
    });

    // 5. Province boundary outline (Layer 1)
    addIfMissing({
      id: 'province-fill',
      type: 'fill',
      source: 'hue-province',
      paint: {
        'fill-color': '#1E3A8A',
        'fill-opacity': 0.04,
      },
    });

    addIfMissing({
      id: 'province-outline',
      type: 'line',
      source: 'hue-province',
      paint: {
        'line-color': '#1E3A8A',
        'line-width': 2.6,
      },
    });

    // 6. Road Network (Layer 3)
    addIfMissing({
      id: 'roads-line',
      type: 'line',
      source: 'hue-roads',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': buildRoadColorExpr(),
        'line-width': buildRoadWidthExpr(),
        'line-opacity': s.layerOpacity.roads,
      },
    });

    // 7. Radius Buffer overlay (Section 6.4)
    addIfMissing({
      id: 'radius-buffer-fill',
      type: 'fill',
      source: 'hue-radius-buffer',
      paint: {
        'fill-color': '#F59E0B',
        'fill-opacity': 0.18,
      },
    });

    addIfMissing({
      id: 'radius-buffer-outline',
      type: 'line',
      source: 'hue-radius-buffer',
      paint: {
        'line-color': '#D97706',
        'line-width': 2.4,
        'line-dasharray': [3, 2],
      },
    });

    // 8. POI Clusters & Points (Layer 4)
    addIfMissing({
      id: 'pois-clusters',
      type: 'circle',
      source: 'hue-pois',
      filter: ['has', 'point_count'],
      paint: {
        'circle-color': [
          'step',
          ['get', 'point_count'],
          '#10B981',
          20, '#059669',
          80, '#047857',
        ],
        'circle-radius': ['step', ['get', 'point_count'], 15, 20, 20, 80, 26],
        'circle-stroke-width': 2,
        'circle-stroke-color': '#FFFFFF',
      },
    });

    addIfMissing({
      id: 'pois-cluster-count',
      type: 'symbol',
      source: 'hue-pois',
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 11,
        'text-allow-overlap': true,
      },
      paint: { 'text-color': '#FFFFFF', 'text-halo-color': '#064E3B', 'text-halo-width': 0.8 },
    });

    addIfMissing({
      id: 'pois-unclustered',
      type: 'circle',
      source: 'hue-pois',
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-color': buildPoiColorExpr(),
        'circle-radius': 6,
        'circle-stroke-width': 1.6,
        'circle-stroke-color': '#FFFFFF',
      },
    });

    // 9. Companies Clusters & Points (Layer 6)
    addIfMissing({
      id: 'companies-clusters',
      type: 'circle',
      source: 'hue-companies',
      filter: ['has', 'point_count'],
      paint: {
        'circle-color': [
          'step',
          ['get', 'point_count'],
          '#F59E0B',
          15, '#D97706',
          60, '#B45309',
        ],
        'circle-radius': ['step', ['get', 'point_count'], 14, 15, 19, 60, 24],
        'circle-stroke-width': 2,
        'circle-stroke-color': '#FFFFFF',
      },
    });

    addIfMissing({
      id: 'companies-cluster-count',
      type: 'symbol',
      source: 'hue-companies',
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 11,
        'text-allow-overlap': true,
      },
      paint: { 'text-color': '#FFFFFF', 'text-halo-color': '#064E3B', 'text-halo-width': 0.8 },
    });

    addIfMissing({
      id: 'companies-unclustered',
      type: 'circle',
      source: 'hue-companies',
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-color': '#D97706',
        'circle-radius': 5.8,
        'circle-stroke-width': 1.8,
        'circle-stroke-color': '#1E293B',
      },
    });

    // 10. Competitor Overlay (Section 6.3)
    addIfMissing({
      id: 'competitors-points',
      type: 'circle',
      source: 'hue-competitors',
      paint: {
        'circle-color': '#E11D48',
        'circle-radius': 7,
        'circle-stroke-width': 2,
        'circle-stroke-color': '#FFFFFF',
      },
    });

    addIfMissing({
      id: 'comparison-sites-circles',
      type: 'circle',
      source: 'hue-comparison-sites',
      paint: {
        'circle-color': '#1D4ED8',
        'circle-radius': 10,
        'circle-stroke-width': 2.5,
        'circle-stroke-color': '#FFFFFF',
      },
    });

    addIfMissing({
      id: 'comparison-sites-labels',
      type: 'symbol',
      source: 'hue-comparison-sites',
      layout: {
        'text-field': ['get', 'label'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 11,
        'text-allow-overlap': true,
      },
      paint: {
        'text-color': '#FFFFFF',
        'text-halo-color': '#1E3A8A',
        'text-halo-width': 1,
      },
    });

    // Apply visibility & dynamic paint states
    const setVis = (id: string, visible: boolean) => {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
      }
    };

    const showPotential = s.analysisMode === 'potential';
    const showPop = !showPotential && s.layers.population;

    setVis('province-fill', s.layers.province);
    setVis('province-outline', s.layers.province);
    setVis('wards-fill', s.layers.wards && !showPop && !showPotential);
    setVis('wards-outline', s.layers.wards || showPop || showPotential);
    setVis('wards-selected-outline', Boolean(s.selectedWardCode));
    setVis('population-fill', showPop);
    setVis('potential-fill', showPotential);
    setVis('roads-line', s.layers.roads && s.enabledRoadClasses.length > 0);
    setVis('pois-clusters', s.layers.pois);
    setVis('pois-cluster-count', s.layers.pois);
    setVis('pois-unclustered', s.layers.pois);
    setVis('companies-clusters', s.layers.companies);
    setVis('companies-cluster-count', s.layers.companies);
    setVis('companies-unclustered', s.layers.companies);
    setVis('competitors-points', s.analysisMode === 'competitors');
    setVis('comparison-sites-circles', s.siteComparisonMode);
    setVis('comparison-sites-labels', s.siteComparisonMode);
    setVis('radius-buffer-fill', s.analysisMode === 'radius' && Boolean(s.radiusBufferData));
    setVis('radius-buffer-outline', s.analysisMode === 'radius' && Boolean(s.radiusBufferData));

    if (map.getLayer('wards-fill')) {
      map.setPaintProperty('wards-fill', 'fill-opacity', s.layerOpacity.wards);
    }
    if (map.getLayer('population-fill')) {
      map.setPaintProperty(
        'population-fill',
        'fill-color',
        buildStepExpr(
          s.populationMetric,
          s.populationMetric === 'density' ? CHOROPLETH_DENSITY_STOPS : CHOROPLETH_POPULATION_STOPS
        )
      );
      map.setPaintProperty('population-fill', 'fill-opacity', s.layerOpacity.population);
    }
    if (map.getLayer('wards-selected-outline')) {
      map.setFilter('wards-selected-outline', ['==', ['get', 'ward_code'], s.selectedWardCode || '__none__']);
    }
    if (map.getLayer('roads-line')) {
      map.setFilter('roads-line', ['in', ['get', 'road_class'], ['literal', s.enabledRoadClasses]]);
    }
  }, []);

  // Initialize WeMap GL JS instance once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialBasemap = BASEMAP_OPTIONS.find((b) => b.id === basemapId) || BASEMAP_OPTIONS[0];
    const mapOptions: Record<string, any> = {
      container: containerRef.current,
      style: initialBasemap.style,
      center: [107.5905, 16.4637], // Thành phố Huế
      zoom: 10.6,
      attributionControl: true,
    };
    if (HAS_WEMAP_KEY) {
      mapOptions.accessToken = WEMAP_API_KEY;
    }

    const map = new (wemapgl as any).Map(mapOptions);
    mapRef.current = map;

    map.addControl(new (wemapgl as any).NavigationControl({ showCompass: true }), 'bottom-right');
    map.addControl(new (wemapgl as any).FullscreenControl(), 'bottom-right');
    map.addControl(new (wemapgl as any).ScaleControl({ unit: 'metric' }), 'bottom-left');

    const emitViewport = () => {
      const b = map.getBounds();
      if (!b) return;
      const bbox = `${b.getWest().toFixed(5)},${b.getSouth().toFixed(5)},${b.getEast().toFixed(5)},${b.getNorth().toFixed(5)}`;
      latestRef.current.onViewportChange(bbox, map.getZoom());
    };

    const syncLoadedStyle = () => {
      if (!map.isStyleLoaded() || styleReadyRef.current) return;
      styleReadyRef.current = true;
      syncAllLayersAndData();
      emitViewport();
    };

    map.on('style.load', syncLoadedStyle);
    map.on('load', syncLoadedStyle);
    if (map.isStyleLoaded()) {
      syncLoadedStyle();
    }

    map.on('moveend', emitViewport);

    // Unified click handler prioritizing Points -> Clusters -> Wards -> Radius Pick
    map.on('click', (e: any) => {
      const s = latestRef.current;

      // Radius survey mode: clicking anywhere picks center
      if (s.analysisMode === 'radius') {
        s.onPickRadiusCenter(e.lngLat.lat, e.lngLat.lng);
        return;
      }

      const showPopup = (lngLat: any, html: string) => {
        if (popupRef.current) popupRef.current.remove();
        popupRef.current = new (wemapgl as any).Popup({ closeButton: true, maxWidth: '310px' })
          .setLngLat(lngLat)
          .setHTML(html)
          .addTo(map);
      };

      // 1. Check Competitor points
      if (map.getLayer('competitors-points') && s.analysisMode === 'competitors') {
        const compHits = map.queryRenderedFeatures(e.point, { layers: ['competitors-points'] });
        if (compHits.length > 0) {
          const p = compHits[0].properties;
          showPopup(
            e.lngLat,
            `<div class="text-xs space-y-1">
              <div class="inline-block px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 font-semibold text-[10px] border border-rose-200">Đối thủ cạnh tranh</div>
              <div class="font-semibold text-slate-900 text-sm">${escHtml(p.name)}</div>
              <div class="text-slate-600">${escHtml(p.category)} · ${escHtml(p.ward_name)}</div>
              ${p.address ? `<div class="text-slate-500">${escHtml(p.address)}</div>` : ''}
            </div>`
          );
          return;
        }
      }

      // 2. Check POI / Company clusters -> zoom into cluster
      const clusterLayers = ['pois-clusters', 'companies-clusters'].filter((id) => map.getLayer(id));
      if (clusterLayers.length > 0) {
        const cHits = map.queryRenderedFeatures(e.point, { layers: clusterLayers });
        if (cHits.length > 0) {
          const f = cHits[0];
          const srcId = f.layer.id === 'pois-clusters' ? 'hue-pois' : 'hue-companies';
          const src = map.getSource(srcId);
          src.getClusterExpansionZoom(f.properties.cluster_id, (err: any, zoom: number) => {
            if (!err) {
              map.easeTo({ center: f.geometry.coordinates, zoom: Math.min(zoom + 0.8, 17) });
            }
          });
          return;
        }
      }

      // 3. Check POI unclustered point
      if (map.getLayer('pois-unclustered')) {
        const pHits = map.queryRenderedFeatures(e.point, { layers: ['pois-unclustered'] });
        if (pHits.length > 0) {
          const p = pHits[0].properties;
          showPopup(
            e.lngLat,
            `<div class="text-xs space-y-1">
              <div class="inline-block px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold text-[10px] border border-emerald-200">${escHtml(p.category_vi)}</div>
              <div class="font-semibold text-slate-900 text-sm">${escHtml(p.name)}</div>
              <div class="text-slate-600">Khu vực: <b>${escHtml(p.ward_name)}</b></div>
              ${p.address ? `<div class="text-slate-500">Địa chỉ: ${escHtml(p.address)}</div>` : ''}
              ${p.opening_hours ? `<div class="text-slate-500">Giờ mở cửa: ${escHtml(p.opening_hours)}</div>` : ''}
              <div class="text-[10px] text-slate-400 pt-1 border-t border-slate-100">Nguồn: ${escHtml(p.source)}</div>
            </div>`
          );
          return;
        }
      }

      // 4. Check Company unclustered point
      if (map.getLayer('companies-unclustered')) {
        const bHits = map.queryRenderedFeatures(e.point, { layers: ['companies-unclustered'] });
        if (bHits.length > 0) {
          const p = bHits[0].properties;
          showPopup(
            e.lngLat,
            `<div class="text-xs space-y-1">
              <div class="inline-block px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 font-semibold text-[10px] border border-amber-200">Doanh nghiệp · ${escHtml(p.industry)}</div>
              <div class="font-semibold text-slate-900 text-sm">${escHtml(p.name)}</div>
              <div class="text-slate-600">Khu vực: <b>${escHtml(p.ward_name)}</b></div>
              ${p.tax_code ? `<div class="text-slate-600">MST: ${escHtml(p.tax_code)}</div>` : ''}
              ${p.address ? `<div class="text-slate-500">Địa chỉ: ${escHtml(p.address)}</div>` : ''}
              <div class="text-slate-500">Trạng thái: ${escHtml(p.status)} · Độ chính xác tọa độ: ${escHtml(p.geocode_accuracy)}</div>
              <div class="text-[10px] text-slate-400 pt-1 border-t border-slate-100">Nguồn: ${escHtml(p.source)}</div>
            </div>`
          );
          return;
        }
      }

      // 5. Check Ward polygon click -> Select Ward + Popup
      const wardLayers = ['potential-fill', 'population-fill', 'wards-fill'].filter((id) => map.getLayer(id));
      if (wardLayers.length > 0) {
        const wHits = map.queryRenderedFeatures(e.point, { layers: wardLayers });
        if (wHits.length > 0) {
          const p = wHits[0].properties;
          const wardCode = String(p.ward_code);
          s.onSelectWard(wardCode);
          const wardFeat = s.wardsData?.features.find((f) => String(f.properties.ward_code) === wardCode);
          const wp = wardFeat ? wardFeat.properties : p;
          const potentialLine =
            p.market_potential_score !== undefined
              ? `<div class="mt-1 px-2 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium">Điểm tiềm năng: ${Number(p.market_potential_score).toFixed(1)}/100 (${escHtml(p.potential_tier)})</div>`
              : '';
          showPopup(
            e.lngLat,
            `<div class="text-xs space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <span class="font-semibold text-slate-900 text-sm">${escHtml(wp.name)}</span>
                <span class="px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 text-[10px] font-medium border border-blue-200">Mã ${escHtml(wardCode)}</span>
              </div>
              <div class="grid grid-cols-2 gap-1.5 bg-slate-50 p-2 rounded border border-slate-100 tabular-nums">
                <div><div class="text-[10px] text-slate-500">Dân số (2025)</div><div class="font-semibold text-slate-900">${Number(wp.population).toLocaleString('vi-VN')}</div></div>
                <div><div class="text-[10px] text-slate-500">Mật độ</div><div class="font-semibold text-slate-900">${Number(wp.density).toLocaleString('vi-VN')} ng/km²</div></div>
                <div><div class="text-[10px] text-slate-500">Diện tích</div><div class="font-semibold text-slate-900">${Number(wp.area_km2).toLocaleString('vi-VN')} km²</div></div>
                <div><div class="text-[10px] text-slate-500">POI / Doanh nghiệp</div><div class="font-semibold text-slate-900">${wp.poi_count} / ${wp.company_count}</div></div>
              </div>
              ${potentialLine}
              ${wp.merged_from ? `<div class="text-[11px] text-slate-500"><b>Sáp nhập từ:</b> ${escHtml(wp.merged_from)}</div>` : ''}
              <div class="text-[10px] text-slate-400">Dữ liệu chính thức · NQ 1675/NQ-UBTVQH15</div>
            </div>`
          );
        }
      }
    });

    // Cursor hover feedback
    map.on('mousemove', (e: any) => {
      if (latestRef.current.analysisMode === 'radius') {
        map.getCanvas().style.cursor = 'crosshair';
        return;
      }
      const interactiveLayers = [
        'competitors-points',
        'pois-clusters',
        'pois-unclustered',
        'companies-clusters',
        'companies-unclustered',
        'potential-fill',
        'population-fill',
        'wards-fill',
      ].filter((id) => map.getLayer(id));
      const hits = interactiveLayers.length ? map.queryRenderedFeatures(e.point, { layers: interactiveLayers }) : [];
      map.getCanvas().style.cursor = hits.length > 0 ? 'pointer' : '';
    });

    return () => {
      if (popupRef.current) popupRef.current.remove();
      if (radiusMarkerRef.current) radiusMarkerRef.current.remove();
      map.remove();
      mapRef.current = null;
      styleReadyRef.current = false;
    };
  }, [syncAllLayersAndData]);

  // Switch basemap style
  useEffect(() => {
    const map = mapRef.current;
    if (!map || currentBasemapRef.current === basemapId) return;
    const opt = BASEMAP_OPTIONS.find((b) => b.id === basemapId);
    if (!opt) return;
    currentBasemapRef.current = basemapId;
    styleReadyRef.current = false;
    map.once('idle', () => {
      if (!map.isStyleLoaded() || styleReadyRef.current) return;
      styleReadyRef.current = true;
      syncAllLayersAndData();
    });
    map.setStyle(opt.style, { diff: false });
  }, [basemapId, syncAllLayersAndData]);

  // Sync layers & GeoJSON data whenever state changes
  useEffect(() => {
    syncAllLayersAndData();
  }, [
    layers,
    layerOpacity,
    populationMetric,
    enabledRoadClasses,
    analysisMode,
    provinceData,
    wardsData,
    roadsData,
    poisData,
    companiesData,
    competitorsData,
    potentialData,
    radiusBufferData,
    comparisonSites,
    siteComparisonMode,
    selectedWardCode,
    syncAllLayersAndData,
  ]);

  // Radius center pin marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (radiusMarkerRef.current) {
      radiusMarkerRef.current.remove();
      radiusMarkerRef.current = null;
    }
    if (analysisMode === 'radius' && radiusCenter) {
      radiusMarkerRef.current = new (wemapgl as any).Marker({ color: '#D97706' })
        .setLngLat([radiusCenter.lon, radiusCenter.lat])
        .addTo(map);
    }
  }, [analysisMode, radiusCenter]);

  // Auto-fit bounds to Hue City 2025 boundary on first province load or resetExtentSignal
  const fitHueBounds = useCallback(() => {
    const map = mapRef.current;
    const prov = provinceData?.features?.[0];
    if (!map || !prov) return;
    const bbox = prov.properties?.bbox;
    if (Array.isArray(bbox) && bbox.length === 4) {
      map.fitBounds(
        [
          [bbox[0], bbox[1]],
          [bbox[2], bbox[3]],
        ],
        { padding: 36, duration: 750 }
      );
    }
  }, [provinceData]);

  useEffect(() => {
    if (resetExtentSignal > 0) {
      fitHueBounds();
    }
  }, [resetExtentSignal, fitHueBounds]);

  // Fly to target from search or table click
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToTarget) return;
    map.flyTo({
      center: [flyToTarget.lon, flyToTarget.lat],
      zoom: flyToTarget.zoom ?? 13.8,
      duration: 850,
    });
  }, [flyToTarget]);

  return (
    <div className="relative flex-1 h-full bg-slate-100 overflow-hidden">
      <div ref={containerRef} className="w-full h-full" />

      {/* Radius and comparison mode prompt */}
      {analysisMode === 'radius' && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 bg-amber-50/95 border border-amber-300 text-amber-900 text-xs font-medium px-3.5 py-2 rounded-full shadow-md flex items-center gap-2 z-10 pointer-events-none">
          <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
          {siteComparisonMode
            ? `So sánh vị trí: nhấp bản đồ để thêm điểm (${comparisonSites.features.length}/3)`
            : 'Chế độ khảo sát bán kính: Nhấp vào bất kỳ vị trí nào trên bản đồ Thành phố Huế'}
        </div>
      )}

      {/* Floating Legend — positioned cleanly above the bottom-left WeMap ScaleControl */}
      <div className="absolute left-3 bottom-20 z-10 pointer-events-none">
        <MapLegend
          layers={layers}
          populationMetric={populationMetric}
          analysisMode={analysisMode}
          enabledRoadClasses={enabledRoadClasses}
        />
      </div>
    </div>
  );
};
