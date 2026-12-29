import React, { useCallback, useEffect, useRef } from 'react';
import wemapgl from 'wemap-gl-js';
import 'wemap-gl-js/dist/wemap-gl.css';
import type {
  AnalysisMode,
  GeoJSONFeatureCollection,
  LayerVisibility,
  PopulationMetric,
  SelectedMapPlace,
} from '../types/gis';
import {
  BASEMAP_OPTIONS,
  CHOROPLETH_DENSITY_STOPS,
  CHOROPLETH_POPULATION_STOPS,
  CHOROPLETH_POTENTIAL_STOPS,
  CHOROPLETH_TOURISM_STOPS,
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
  tourismData?: GeoJSONFeatureCollection | null;
  tourismLandmarksData?: GeoJSONFeatureCollection | null;
  radiusBufferData: GeoJSONFeatureCollection | null;
  comparisonSites: GeoJSONFeatureCollection;
  siteComparisonMode: boolean;
  radiusPickActive?: boolean;
  hideLegend?: boolean;
  radiusCenter: { lat: number; lon: number } | null;
  selectedWardCode: string;
  onSelectWard: (wardCode: string) => void;
  onSelectPlace?: (place: SelectedMapPlace) => void;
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

const PLACE_MARKERS: Record<string, { emoji: string; color: string }> = {
  'poi-food': { emoji: '🍜', color: '#EA580C' },
  'poi-station': { emoji: '🚉', color: '#475569' },
  'poi-bus': { emoji: '🚌', color: '#475569' },
  'poi-ferry': { emoji: '⛴️', color: '#0E7490' },
  'poi-temple': { emoji: '🛕', color: '#B45309' },
  'poi-museum': { emoji: '🏛️', color: '#A16207' },
  'poi-park': { emoji: '🌳', color: '#15803D' },
  'poi-fuel': { emoji: '⛽', color: '#64748B' },
  'poi-pharmacy': { emoji: '💊', color: '#DC2626' },
  'poi-post-office': { emoji: '📮', color: '#B91C1C' },
  'poi-retail': { emoji: '🛒', color: '#16A34A' },
  'poi-mall': { emoji: '🛍️', color: '#DB2777' },
  'poi-education': { emoji: '🎓', color: '#2563EB' },
  'poi-health': { emoji: '🏥', color: '#DC2626' },
  'poi-finance': { emoji: '🏦', color: '#0D9488' },
  'poi-hotel': { emoji: '🏨', color: '#7C3AED' },
  'poi-tourism': { emoji: '🏛️', color: '#D97706' },
  'poi-government': { emoji: '🏢', color: '#1E3A8A' },
  'poi-industry': { emoji: '🏭', color: '#475569' },
  'poi-other': { emoji: '📍', color: '#64748B' },
  'poi-company': { emoji: '🏬', color: '#B45309' },
  'poi-competitor': { emoji: '🎯', color: '#E11D48' },
};

function registerPlaceMarkerIcons(map: any): void {
  if (typeof document === 'undefined' || typeof map?.addImage !== 'function') return;
  Object.entries(PLACE_MARKERS).forEach(([id, marker]) => {
    if (typeof map.hasImage === 'function' && map.hasImage(id)) return;
    const canvas = document.createElement('canvas');
    canvas.width = 72;
    canvas.height = 84;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // A compact, map-readable pin with a category pictogram (not a generated place photo).
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.26)';
    ctx.shadowBlur = 7;
    ctx.shadowOffsetY = 3;
    ctx.beginPath();
    ctx.moveTo(36, 79);
    ctx.bezierCurveTo(30, 68, 12, 51, 12, 34);
    ctx.arc(36, 34, 24, Math.PI, 0, false);
    ctx.bezierCurveTo(60, 51, 42, 68, 36, 79);
    ctx.closePath();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(36, 32, 20, 0, Math.PI * 2);
    ctx.fillStyle = marker.color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '25px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
    ctx.fillText(marker.emoji, 36, 33);

    try {
      map.addImage(id, ctx.getImageData(0, 0, canvas.width, canvas.height), { pixelRatio: 2 });
    } catch {
      // Ignore duplicate image registrations during fast style changes.
    }
  });
}

function buildPoiIconExpr(): any {
  const categoryMatch: any[] = ['match', ['get', 'category']];
  const categoryIcons: Record<string, string> = {
    food_beverage: 'poi-food',
    retail_market: 'poi-retail',
    shopping_mall: 'poi-mall',
    education: 'poi-education',
    healthcare: 'poi-health',
    finance: 'poi-finance',
    accommodation: 'poi-hotel',
    tourism_leisure: 'poi-tourism',
    government: 'poi-government',
    industrial: 'poi-industry',
  };
  Object.entries(categoryIcons).forEach(([category, icon]) => categoryMatch.push(category, icon));
  categoryMatch.push('poi-other');

  // More specific subcategories override broad OSM categories, so stations,
  // temples, parks and pharmacies remain recognizable even if tagged as "other".
  const subcategoryMatch: any[] = ['match', ['get', 'subcategory']];
  const subcategoryIcons: Record<string, string> = {
    station: 'poi-station',
    bus_station: 'poi-bus',
    ferry_terminal: 'poi-ferry',
    place_of_worship: 'poi-temple',
    museum: 'poi-museum',
    park: 'poi-park',
    fuel: 'poi-fuel',
    pharmacy: 'poi-pharmacy',
    post_office: 'poi-post-office',
    hospital: 'poi-health',
    school: 'poi-education',
    university: 'poi-education',
    college: 'poi-education',
    supermarket: 'poi-retail',
    marketplace: 'poi-retail',
    convenience: 'poi-retail',
    restaurant: 'poi-food',
    cafe: 'poi-food',
    fast_food: 'poi-food',
    hotel: 'poi-hotel',
    guest_house: 'poi-hotel',
    hostel: 'poi-hotel',
  };
  Object.entries(subcategoryIcons).forEach(([subcategory, icon]) => subcategoryMatch.push(subcategory, icon));
  subcategoryMatch.push(categoryMatch);
  return subcategoryMatch;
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
  tourismData = null,
  tourismLandmarksData = null,
  radiusBufferData,
  comparisonSites,
  siteComparisonMode,
  radiusPickActive,
  hideLegend = false,
  radiusCenter,
  selectedWardCode,
  onSelectWard,
  onSelectPlace,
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
  const lastSourceDataRef = useRef<Map<string, GeoJSONFeatureCollection>>(new Map());

  const effectiveRadiusPickActive = radiusPickActive ?? (analysisMode === 'radius');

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
    tourismData,
    tourismLandmarksData,
    radiusBufferData,
    comparisonSites,
    siteComparisonMode,
    radiusPickActive: effectiveRadiusPickActive,
    selectedWardCode,
    onSelectWard,
    onSelectPlace,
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
      tourismData,
      tourismLandmarksData,
      radiusBufferData,
      comparisonSites,
      siteComparisonMode,
      radiusPickActive: effectiveRadiusPickActive,
      selectedWardCode,
      onSelectWard,
      onSelectPlace,
      onPickRadiusCenter,
      onViewportChange,
    };
  });

  const syncAllLayersAndData = useCallback(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const s = latestRef.current;

    const ensureSource = (id: string, data: GeoJSONFeatureCollection | null, extra: Record<string, any> = {}) => {
      const nextData = data || EMPTY_FC;
      const src = map.getSource(id);
      if (src) {
        if (lastSourceDataRef.current.get(id) !== nextData) {
          src.setData(nextData);
          lastSourceDataRef.current.set(id, nextData);
        }
      } else {
        map.addSource(id, { type: 'geojson', data: nextData, ...extra });
        lastSourceDataRef.current.set(id, nextData);
      }
    };

    ensureSource('hue-province', s.provinceData);
    ensureSource('hue-wards', s.wardsData);
    ensureSource('hue-potential', s.potentialData);
    ensureSource('hue-tourism', s.tourismData);
    ensureSource('hue-tourism-landmarks', s.tourismLandmarksData);
    ensureSource('hue-roads', s.roadsData);
    ensureSource('hue-pois', s.poisData, {
      cluster: true,
      clusterMaxZoom: 14,
      clusterRadius: 56,
    });
    ensureSource('hue-companies', s.companiesData, {
      cluster: true,
      clusterMaxZoom: 14,
      clusterRadius: 56,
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

    // 3b. Hue Tourism Spending & Footfall Choropleth fill
    addIfMissing({
      id: 'tourism-fill',
      type: 'fill',
      source: 'hue-tourism',
      paint: {
        'fill-color': buildStepExpr('tourism_spending_score', CHOROPLETH_TOURISM_STOPS),
        'fill-opacity': 0.76,
      },
    });

    // 4. Ward outline & selected ward highlight
    addIfMissing({
      id: 'wards-outline',
      type: 'line',
      source: 'hue-wards',
      paint: {
        'line-color': '#334155',
        'line-width': 1,
        'line-opacity': 0.55,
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

    // 7. Radius Buffer overlay (Section 6.4 & Site Comparison)
    addIfMissing({
      id: 'radius-buffer-fill',
      type: 'fill',
      source: 'hue-radius-buffer',
      paint: {
        'fill-color': [
          'match',
          ['get', 'site_label'],
          'A', '#1D4ED8',
          'B', '#059669',
          'C', '#7C3AED',
          '#F59E0B',
        ],
        'fill-opacity': 0.16,
      },
    });

    addIfMissing({
      id: 'radius-buffer-outline',
      type: 'line',
      source: 'hue-radius-buffer',
      paint: {
        'line-color': [
          'match',
          ['get', 'site_label'],
          'A', '#1D4ED8',
          'B', '#059669',
          'C', '#7C3AED',
          '#D97706',
        ],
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
          '#0D9488',
          25, '#0F766E',
          100, '#115E59',
        ],
        'circle-radius': ['step', ['get', 'point_count'], 11, 25, 14, 100, 18],
        'circle-stroke-width': 1.5,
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
        'text-size': 10,
        'text-allow-overlap': true,
      },
      paint: { 'text-color': '#FFFFFF', 'text-halo-color': '#134E4A', 'text-halo-width': 0.6 },
    });

    addIfMissing({
      id: 'pois-unclustered',
      type: 'circle',
      maxzoom: 12.5,
      source: 'hue-pois',
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-color': buildPoiColorExpr(),
        'circle-radius': 5,
        'circle-stroke-width': 1.4,
        'circle-stroke-color': '#FFFFFF',
      },
    });

    addIfMissing({
      id: 'pois-icons',
      type: 'symbol',
      source: 'hue-pois',
      minzoom: 12.5,
      filter: ['!', ['has', 'point_count']],
      layout: {
        'icon-image': buildPoiIconExpr(),
        'icon-size': 0.74,
        'icon-anchor': 'bottom',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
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
          20, '#D97706',
          80, '#B45309',
        ],
        'circle-radius': ['step', ['get', 'point_count'], 10, 20, 13, 80, 17],
        'circle-stroke-width': 1.5,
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
        'text-size': 10,
        'text-allow-overlap': true,
      },
      paint: { 'text-color': '#FFFFFF', 'text-halo-color': '#78350F', 'text-halo-width': 0.6 },
    });

    addIfMissing({
      id: 'companies-unclustered',
      type: 'circle',
      maxzoom: 12.5,
      source: 'hue-companies',
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-color': '#D97706',
        'circle-radius': 5,
        'circle-stroke-width': 1.5,
        'circle-stroke-color': '#1E293B',
      },
    });

    addIfMissing({
      id: 'companies-icons',
      type: 'symbol',
      source: 'hue-companies',
      minzoom: 12.5,
      filter: ['!', ['has', 'point_count']],
      layout: {
        'icon-image': 'poi-company',
        'icon-size': 0.76,
        'icon-anchor': 'bottom',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    });

    // 10. Competitor Overlay (Section 6.3)
    addIfMissing({
      id: 'competitors-points',
      type: 'circle',
      maxzoom: 12.5,
      source: 'hue-competitors',
      paint: {
        'circle-color': '#E11D48',
        'circle-radius': 7,
        'circle-stroke-width': 2,
        'circle-stroke-color': '#FFFFFF',
      },
    });

    addIfMissing({
      id: 'competitors-icons',
      type: 'symbol',
      minzoom: 12.5,
      source: 'hue-competitors',
      layout: {
        'icon-image': 'poi-competitor',
        'icon-size': 0.82,
        'icon-anchor': 'bottom',
        'icon-allow-overlap': true,
      },
    });

    addIfMissing({
      id: 'comparison-sites-circles',
      type: 'circle',
      source: 'hue-comparison-sites',
      paint: {
        'circle-color': [
          'match',
          ['get', 'label'],
          'A', '#1D4ED8',
          'B', '#059669',
          'C', '#7C3AED',
          '#1D4ED8',
        ],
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

    // 11. Hue Key Tourism Landmarks overlay
    addIfMissing({
      id: 'tourism-landmarks-points',
      type: 'circle',
      maxzoom: 12.5,
      source: 'hue-tourism-landmarks',
      paint: {
        'circle-color': '#EA580C',
        'circle-radius': 8,
        'circle-stroke-width': 2.5,
        'circle-stroke-color': '#FFFFFF',
      },
    });

    addIfMissing({
      id: 'tourism-landmarks-icons',
      type: 'symbol',
      minzoom: 12.5,
      source: 'hue-tourism-landmarks',
      layout: {
        'icon-image': 'poi-tourism',
        'icon-size': 0.9,
        'icon-anchor': 'bottom',
        'icon-allow-overlap': true,
      },
    });

    // Apply visibility & dynamic paint states
    const setVis = (id: string, visible: boolean) => {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
      }
    };

    const showPotential = s.analysisMode === 'potential' && Boolean(s.potentialData?.features?.length);
    const showTourism = s.analysisMode === 'tourism' && Boolean(s.tourismData?.features?.length);
    const showPop = !showPotential && !showTourism && s.layers.population;

    setVis('province-fill', s.layers.province);
    setVis('province-outline', s.layers.province);
    setVis('wards-fill', s.layers.wards && !showPop && !showPotential && !showTourism);
    setVis('wards-outline', s.layers.wards || showPop || showPotential || showTourism);
    setVis('wards-selected-outline', Boolean(s.selectedWardCode));
    setVis('population-fill', showPop);
    setVis('potential-fill', showPotential);
    setVis('tourism-fill', showTourism);
    setVis('tourism-landmarks-points', showTourism && Boolean(s.tourismLandmarksData?.features?.length));
    setVis('tourism-landmarks-icons', showTourism && Boolean(s.tourismLandmarksData?.features?.length));
    setVis('roads-line', s.layers.roads && s.enabledRoadClasses.length > 0);
    setVis('pois-clusters', s.layers.pois);
    setVis('pois-cluster-count', s.layers.pois);
    setVis('pois-unclustered', s.layers.pois);
    setVis('pois-icons', s.layers.pois);
    setVis('companies-clusters', s.layers.companies);
    setVis('companies-cluster-count', s.layers.companies);
    setVis('companies-unclustered', s.layers.companies);
    setVis('companies-icons', s.layers.companies);
    setVis('competitors-points', s.analysisMode === 'competitors');
    setVis('competitors-icons', s.analysisMode === 'competitors');
    setVis('comparison-sites-circles', s.siteComparisonMode);
    setVis('comparison-sites-labels', s.siteComparisonMode);
    setVis('radius-buffer-fill', s.analysisMode === 'radius' && Boolean(s.radiusBufferData?.features?.length));
    setVis('radius-buffer-outline', s.analysisMode === 'radius' && Boolean(s.radiusBufferData?.features?.length));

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
      registerPlaceMarkerIcons(map);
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

      // Radius survey / comparison mode: clicking anywhere picks center
      if (s.radiusPickActive) {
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

      const selectPlace = (kind: SelectedMapPlace['kind'], p: any, fallbackCategory?: string) => {
        if (popupRef.current) {
          popupRef.current.remove();
          popupRef.current = null;
        }
        s.onSelectPlace?.({
          id: String(p.id || p.osm_id || `${kind}-${p.name || 'place'}`),
          kind,
          name: String(p.name || 'Địa điểm chưa có tên'),
          category: p.category ? String(p.category) : undefined,
          categoryLabel: String(p.category_vi || fallbackCategory || p.type || ''),
          subcategory: p.subcategory ? String(p.subcategory) : undefined,
          industry: p.industry ? String(p.industry) : undefined,
          address: p.address ? String(p.address) : undefined,
          phone: p.phone ? String(p.phone) : undefined,
          website: p.website ? String(p.website) : undefined,
          openingHours: p.opening_hours ? String(p.opening_hours) : (p.active_time ? String(p.active_time) : undefined),
          wardName: p.ward_name ? String(p.ward_name) : undefined,
          status: p.status ? String(p.status) : undefined,
          taxCode: p.tax_code ? String(p.tax_code) : undefined,
          source: p.source ? String(p.source) : undefined,
          lat: Number(p.lat ?? e.lngLat.lat),
          lon: Number(p.lon ?? e.lngLat.lng),
          note: p.note ? String(p.note) : undefined,
        });
      };

      // 1. Check Competitor points
      if (map.getLayer('competitors-points') && s.analysisMode === 'competitors') {
        const compLayers = ['competitors-icons', 'competitors-points'].filter((id) => map.getLayer(id));
        const compHits = map.queryRenderedFeatures(e.point, { layers: compLayers });
        if (compHits.length > 0) {
          const p = compHits[0].properties;
          selectPlace('competitor', p, 'Đối thủ cạnh tranh');
          return;
        }
      }

      // 1b. Check Hue Key Tourism Landmarks
      if (map.getLayer('tourism-landmarks-points') && s.analysisMode === 'tourism') {
        const landmarkLayers = ['tourism-landmarks-icons', 'tourism-landmarks-points'].filter((id) => map.getLayer(id));
        const lmHits = map.queryRenderedFeatures(e.point, { layers: landmarkLayers });
        if (lmHits.length > 0) {
          const p = lmHits[0].properties;
          selectPlace('tourism', p, 'Điểm du lịch');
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
        const poiLayers = ['pois-icons', 'pois-unclustered'].filter((id) => map.getLayer(id));
        const pHits = map.queryRenderedFeatures(e.point, { layers: poiLayers });
        if (pHits.length > 0) {
          const p = pHits[0].properties;
          selectPlace('poi', p);
          return;
        }
      }

      // 4. Check Company unclustered point
      if (map.getLayer('companies-unclustered')) {
        const companyLayers = ['companies-icons', 'companies-unclustered'].filter((id) => map.getLayer(id));
        const bHits = map.queryRenderedFeatures(e.point, { layers: companyLayers });
        if (bHits.length > 0) {
          const p = bHits[0].properties;
          selectPlace('company', p);
          return;
        }
      }

      // 5. Check Ward polygon click -> Select Ward + Popup
      const wardLayers = ['tourism-fill', 'potential-fill', 'population-fill', 'wards-fill'].filter((id) => map.getLayer(id));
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
          const isSeasonalTourism = Boolean(p.tourism_season && p.tourism_season !== 'all');
          const popupSpendBn = isSeasonalTourism
            ? Number(p.estimated_tourist_spending_bn) / 12
            : Number(p.estimated_tourist_spending_bn);
          const popupVisitors = isSeasonalTourism
            ? Number(p.estimated_visitors_month ?? Math.round(Number(p.estimated_visitors_year) / 12))
            : Number(p.estimated_visitors_year);
          const popupUnit = isSeasonalTourism ? 'tháng' : 'năm';
          const tourismLine =
            p.estimated_tourist_spending_bn !== undefined
              ? `<div class="mt-1 px-2 py-1.5 rounded bg-orange-50 border border-orange-200 text-orange-900 space-y-0.5">
                  <div class="font-semibold">Chi tiêu du lịch ước tính: ~${popupSpendBn.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tỷ/${popupUnit}</div>
                  <div class="text-[10px] text-orange-800">~${popupVisitors.toLocaleString('vi-VN')} lượt khách/${popupUnit} · ${escHtml(p.service_gap_label)}</div>
                </div>`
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
              ${tourismLine}
              ${potentialLine}
              ${wp.merged_from ? `<div class="text-[11px] text-slate-500"><b>Sáp nhập từ:</b> ${escHtml(wp.merged_from)}</div>` : ''}
              <div class="text-[10px] text-slate-400">Dữ liệu địa giới & dân số chính thức 2025</div>
            </div>`
          );
        }
      }
    });

    // Cursor hover feedback
    map.on('mousemove', (e: any) => {
      if (latestRef.current.radiusPickActive) {
        map.getCanvas().style.cursor = 'crosshair';
        return;
      }
      const interactiveLayers = [
        'tourism-landmarks-icons',
        'tourism-landmarks-points',
        'competitors-icons',
        'competitors-points',
        'pois-clusters',
        'pois-icons',
        'pois-unclustered',
        'companies-clusters',
        'companies-icons',
        'companies-unclustered',
        'tourism-fill',
        'potential-fill',
        'population-fill',
        'wards-fill',
      ].filter((id) => map.getLayer(id));
      const hits = interactiveLayers.length ? map.queryRenderedFeatures(e.point, { layers: interactiveLayers }) : [];
      map.getCanvas().style.cursor = hits.length > 0 ? 'pointer' : '';
    });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        if (mapRef.current && typeof mapRef.current.resize === 'function') {
          mapRef.current.resize();
        }
      });
      resizeObserver.observe(containerRef.current);
    }

    return () => {
      resizeObserver?.disconnect();
      if (popupRef.current) popupRef.current.remove();
      if (radiusMarkerRef.current) radiusMarkerRef.current.remove();
      lastSourceDataRef.current.clear();
      map.remove();
      mapRef.current = null;
      styleReadyRef.current = false;
    };
  }, [syncAllLayersAndData]);

  // Dismiss stale popups whenever mode, analytical datasets, filters, or point layer visibility change
  useEffect(() => {
    if (popupRef.current) {
      popupRef.current.remove();
      popupRef.current = null;
    }
  }, [analysisMode, tourismData, potentialData, competitorsData, poisData, companiesData, layers.pois, layers.companies]);

  // Switch basemap style
  useEffect(() => {
    const map = mapRef.current;
    if (!map || currentBasemapRef.current === basemapId) return;
    const opt = BASEMAP_OPTIONS.find((b) => b.id === basemapId);
    if (!opt) return;
    currentBasemapRef.current = basemapId;
    styleReadyRef.current = false;
    lastSourceDataRef.current.clear();
    map.once('idle', () => {
      if (!map.isStyleLoaded() || styleReadyRef.current) return;
      styleReadyRef.current = true;
      registerPlaceMarkerIcons(map);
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
    tourismData,
    tourismLandmarksData,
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
      {effectiveRadiusPickActive && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 bg-amber-50/95 border border-amber-300 text-amber-900 text-xs font-medium px-3 py-1.5 rounded-xl shadow-sm flex items-center gap-2 z-10 pointer-events-none max-w-[90%]">
          <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
          <span className="truncate">
            {siteComparisonMode
              ? `So sánh: bấm bản đồ để thêm điểm (${comparisonSites.features.length}/3)`
              : 'Bấm lên bản đồ để khảo sát vị trí'}
          </span>
        </div>
      )}

      {/* Floating Legend — positioned cleanly above the bottom-left WeMap ScaleControl */}
      {!hideLegend && (
        <div className="absolute left-3 bottom-16 z-10 pointer-events-none">
          <MapLegend
            layers={layers}
            populationMetric={populationMetric}
            analysisMode={analysisMode}
            hasPotentialData={Boolean(potentialData?.features?.length)}
            hasTourismData={Boolean(tourismData?.features?.length)}
            enabledRoadClasses={enabledRoadClasses}
          />
        </div>
      )}
    </div>
  );
};
