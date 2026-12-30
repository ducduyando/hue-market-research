import React, { useCallback, useEffect, useRef } from 'react';
import wemapgl from 'wemap-gl-js';
import 'wemap-gl-js/dist/wemap-gl.css';
import type {
  AnalysisMode,
  CompetitionLevel,
  CompanyProperties,
  GeoJSONFeatureCollection,
  LayerVisibility,
  MarketPotentialRanking,
  PoiProperties,
  PopulationMetric,
  RecommendationPin,
  RadiusPlaceGroup,
  SelectedMapPlace,
  TourismLandmarkProperties,
  TourismWardItem,
  TravelMode,
  WardProperties,
} from '../types/gis';
import {
  BASEMAP_OPTIONS,
  BACKUP_MAP,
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

interface WeMapLngLat {
  lng: number;
  lat: number;
}

interface WeMapBounds {
  getWest(): number;
  getSouth(): number;
  getEast(): number;
  getNorth(): number;
}

interface WeMapPoint {
  x: number;
  y: number;
}

interface WeMapFeatureHit {
  layer: { id: string };
  properties: Record<string, unknown>;
  geometry: { type: string; coordinates?: unknown };
}

interface WeMapMouseEvent {
  lngLat: WeMapLngLat;
  point: WeMapPoint;
}

interface WeMapSource {
  setData(data: GeoJSONFeatureCollection<object>): void;
  getClusterExpansionZoom?(clusterId: number, callback: (err: unknown, zoom: number) => void): void;
}

interface WeMapPopup {
  setLngLat(lngLat: WeMapLngLat): WeMapPopup;
  setHTML(html: string): WeMapPopup;
  addTo(map: WeMapInstance): WeMapPopup;
  remove(): void;
}

interface WeMapMarker {
  setLngLat(lngLat: [number, number]): WeMapMarker;
  addTo(map: WeMapInstance): WeMapMarker;
  remove(): void;
}

interface WeMapLayerSpec {
  id: string;
  type: 'fill' | 'line' | 'circle' | 'symbol';
  source: string;
  minzoom?: number;
  maxzoom?: number;
  filter?: unknown[];
  layout?: Record<string, unknown>;
  paint?: Record<string, unknown>;
}

interface WeMapInstance {
  getSource(id: string): WeMapSource | undefined;
  addSource(id: string, spec: Record<string, unknown>): void;
  getLayer(id: string): unknown;
  addLayer(spec: WeMapLayerSpec): void;
  hasImage?(id: string): boolean;
  addImage?(id: string, image: ImageData, options?: { pixelRatio?: number }): void;
  setLayoutProperty(layerId: string, name: string, value: unknown): void;
  setPaintProperty(layerId: string, name: string, value: unknown): void;
  setFilter(layerId: string, filter: unknown[]): void;
  addControl(control: unknown, position?: string): void;
  on(event: 'error', handler: (event: { sourceId?: string }) => void): void;
  on(event: 'style.load' | 'load' | 'moveend' | 'idle', handler: () => void): void;
  on(event: 'click' | 'mousemove', handler: (event: WeMapMouseEvent) => void): void;
  once(event: 'idle', handler: () => void): void;
  getZoom(): number;
  getBounds(): WeMapBounds | null;
  isStyleLoaded(): boolean;
  queryRenderedFeatures(point: WeMapPoint, options: { layers: string[] }): WeMapFeatureHit[];
  easeTo(options: { center: [number, number]; zoom: number }): void;
  fitBounds(bounds: [[number, number], [number, number]], options: { padding: number; maxZoom?: number; duration?: number }): void;
  flyTo(options: { center: [number, number]; zoom: number; duration?: number }): void;
  setStyle(style: string | Record<string, unknown>, options?: { diff?: boolean }): void;
  getCanvas(): HTMLCanvasElement;
  resize?(): void;
  remove(): void;
}

interface WeMapOptions {
  container: HTMLElement;
  style: string | Record<string, unknown>;
  center: [number, number];
  zoom: number;
  attributionControl: boolean;
  accessToken?: string;
}

interface WeMapGLModule {
  Map: new (options: WeMapOptions) => WeMapInstance;
  NavigationControl: new (options?: { showCompass?: boolean }) => unknown;
  FullscreenControl: new () => unknown;
  ScaleControl: new (options?: { unit?: string }) => unknown;
  Popup: new (options?: { closeButton?: boolean; maxWidth?: string }) => WeMapPopup;
  Marker: new (options?: { element?: HTMLElement; anchor?: string; color?: string }) => WeMapMarker;
}

const wemapRuntime = wemapgl as unknown as WeMapGLModule;

type MapExpression = unknown[];

type PotentialMapProperties = WardProperties & Partial<MarketPotentialRanking> & {
  radar?: boolean;
  opportunity?: string;
};

interface WeMapCanvasProps {
  basemapId: string;
  onChangeBasemap?: (id: string) => void;
  onUsingBackupBasemapChange?: (usingBackup: boolean) => void;
  recommendations?: RecommendationPin[];
  onSelectRecommendation?: (code: string) => void;
  layers: LayerVisibility;
  layerOpacity: { wards: number; population: number; roads: number };
  populationMetric: PopulationMetric;
  enabledRoadClasses: string[];
  analysisMode: AnalysisMode;
  travelMode?: TravelMode;
  provinceData: GeoJSONFeatureCollection | null;
  wardsData: GeoJSONFeatureCollection<WardProperties> | GeoJSONFeatureCollection | null;
  roadsData: GeoJSONFeatureCollection<object> | null;
  poisData: GeoJSONFeatureCollection<PoiProperties> | null;
  companiesData: GeoJSONFeatureCollection<CompanyProperties> | null;
  competitorsData: GeoJSONFeatureCollection<object> | null;
  potentialData: GeoJSONFeatureCollection<PotentialMapProperties> | null;
  tourismData?: GeoJSONFeatureCollection<WardProperties & TourismWardItem> | null;
  tourismLandmarksData?: GeoJSONFeatureCollection<TourismLandmarkProperties> | null;
  radiusBufferData: GeoJSONFeatureCollection<object> | null;
  comparisonSites: GeoJSONFeatureCollection<object>;
  siteComparisonMode: boolean;
  radiusPickActive?: boolean;
  radiusPlaceGroup?: RadiusPlaceGroup | null;
  competitionLevel?: CompetitionLevel;
  radiusPlacesData?: GeoJSONFeatureCollection<object> | null;
  hideLegend?: boolean;
  radiusCenter: { lat: number; lon: number } | null;
  selectedWardCode: string;
  selectedPlace?: SelectedMapPlace | null;
  onSelectWard: (wardCode: string, lat?: number, lon?: number) => void;
  onSelectPlace?: (place: SelectedMapPlace) => void;
  sitePoint?: { lat: number; lon: number } | null;
  onPickRadiusCenter: (lat: number, lon: number) => void;
  onViewportChange: (bbox: string, zoom: number) => void;
  flyToTarget: { lon: number; lat: number; zoom?: number; ts: number } | null;
  resetExtentSignal: number;
}

const EMPTY_FC: GeoJSONFeatureCollection<object> = { type: 'FeatureCollection', features: [] };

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
  'poi-indirect': { emoji: '🏪', color: '#F97316' },
  'poi-unknown': { emoji: '?', color: '#64748B' },
};

function registerPlaceMarkerIcons(map: WeMapInstance): void {
  if (typeof document === 'undefined' || typeof map.addImage !== 'function') return;
  Object.entries(PLACE_MARKERS).forEach(([id, marker]) => {
    if (typeof map.hasImage === 'function' && map.hasImage(id)) return;
    const canvas = document.createElement('canvas');
    canvas.width = 72;
    canvas.height = 84;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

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
      map.addImage?.(id, ctx.getImageData(0, 0, canvas.width, canvas.height), { pixelRatio: 2 });
    } catch {
      // Ignore duplicate image registrations during fast style changes.
    }
  });
}

function buildPoiIconExpr(): MapExpression {
  const categoryMatch: MapExpression = ['match', ['get', 'category']];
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

  const subcategoryMatch: MapExpression = ['match', ['get', 'subcategory']];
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

function buildPoiColorExpr(): MapExpression {
  const expr: MapExpression = ['match', ['get', 'category']];
  Object.entries(POI_CATEGORY_COLORS).forEach(([k, v]) => {
    expr.push(k, v.color);
  });
  expr.push('#64748B');
  return expr;
}

function buildRoadColorExpr(): MapExpression {
  const expr: MapExpression = ['match', ['get', 'road_class']];
  ROAD_CLASSES.forEach((rc) => {
    expr.push(rc.key, rc.color);
  });
  expr.push('#94A3B8');
  return expr;
}

function buildRoadWidthExpr(): MapExpression {
  const expr: MapExpression = ['match', ['get', 'road_class']];
  ROAD_CLASSES.forEach((rc) => {
    expr.push(rc.key, rc.width);
  });
  expr.push(1.0);
  return expr;
}

function buildStepExpr(prop: string, stops: Array<[number, string]>): MapExpression {
  const expr: MapExpression = ['step', ['coalesce', ['to-number', ['get', prop]], 0], stops[0][1]];
  for (let i = 1; i < stops.length; i++) {
    expr.push(stops[i][0], stops[i][1]);
  }
  return expr;
}

export const WeMapCanvas: React.FC<WeMapCanvasProps> = ({
  basemapId, onChangeBasemap, onUsingBackupBasemapChange, recommendations, onSelectRecommendation, sitePoint,
  layers,
  layerOpacity,
  populationMetric,
  enabledRoadClasses,
  analysisMode,
  travelMode = 'radius',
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
  radiusPlaceGroup = null,
  competitionLevel = 'direct',
  radiusPlacesData = null,
  hideLegend = false,
  radiusCenter,
  selectedWardCode,
  selectedPlace = null,
  onSelectWard,
  onSelectPlace,
  onPickRadiusCenter,
  onViewportChange,
  flyToTarget,
  resetExtentSignal,
}) => {
  const selectRef = useRef(onSelectRecommendation);
  useEffect(() => { selectRef.current = onSelectRecommendation; }, [onSelectRecommendation]);
  const [usingBackup, setUsingBackup] = React.useState(false);
  useEffect(() => {
    onUsingBackupBasemapChange?.(usingBackup);
  }, [onUsingBackupBasemapChange, usingBackup]);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<WeMapInstance | null>(null);
  const popupRef = useRef<WeMapPopup | null>(null);
  const radiusMarkerRef = useRef<WeMapMarker | null>(null);
  const selectedPlaceMarkerRef = useRef<WeMapMarker | null>(null);
  const styleReadyRef = useRef(false);
  const currentBasemapRef = useRef(basemapId);
  const lastSourceDataRef = useRef<Map<string, GeoJSONFeatureCollection<object>>>(new Map());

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
    radiusPlaceGroup,
    competitionLevel,
    radiusPlacesData,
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
      radiusPlaceGroup,
      competitionLevel,
      radiusPlacesData,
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
    registerPlaceMarkerIcons(map);

    const ensureSource = (id: string, data: GeoJSONFeatureCollection<object> | null, extra: Record<string, unknown> = {}) => {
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
    const showRadiusPlaces = s.analysisMode === 'radius' && !s.siteComparisonMode && Boolean(s.radiusPlaceGroup);
    const showCitywidePlaces = !showRadiusPlaces;
    ensureSource('hue-radius-places', showRadiusPlaces ? s.radiusPlacesData : null);
    ensureSource('hue-comparison-sites', s.comparisonSites);

    const addIfMissing = (layerDef: WeMapLayerSpec) => {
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
          'Phường', '#0D9488',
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
        'fill-color': ['case',
          ['==', ['get', 'market_potential_score'], -1], '#cbd5e1',
          buildStepExpr('market_potential_score', CHOROPLETH_POTENTIAL_STOPS)],
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0.6, 12, 0.35, 15, 0.12],
      },
    });

    // 3b. Relative number of tourism POIs
    addIfMissing({
      id: 'tourism-fill',
      type: 'fill',
      source: 'hue-tourism',
      paint: {
        'fill-color': buildStepExpr('poi_index', CHOROPLETH_TOURISM_STOPS),
        'fill-opacity': 0.46,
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
        'fill-color': '#07685E',
        'fill-opacity': 0.04,
      },
    });

    addIfMissing({
      id: 'province-outline',
      type: 'line',
      source: 'hue-province',
      paint: {
        'line-color': '#07685E',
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
          'A', '#0F766E',
          'B', '#D97706',
          'C', '#7C3AED',
          '#0D9488',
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
          'A', '#0F766E',
          'B', '#D97706',
          'C', '#7C3AED',
          '#D97706',
        ],
        'line-width': 2.4,
        'line-dasharray': [3, 2],
      },
    });

    // Single-site survey places render above the survey polygon and remain visible at every zoom.
    addIfMissing({
      id: 'radius-places-points',
      type: 'circle',
      source: 'hue-radius-places',
      paint: {
        'circle-color': s.radiusPlaceGroup === 'competitors' ? (s.competitionLevel === 'indirect' ? '#f97316' : s.competitionLevel === 'unknown' ? '#64748b' : '#e11d48')
          : s.radiusPlaceGroup === 'accommodation' ? '#2563eb' : '#9333ea',
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 3, 14, 5.5, 17, 8],
        'circle-stroke-width': 2,
        'circle-stroke-color': '#FFFFFF',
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
        'circle-color': ['match', ['get', 'competition_level'], 'indirect', '#f97316', 'unknown', '#64748b', '#e11d48'],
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
        'icon-image': ['match', ['get', 'competition_level'],
          'indirect', 'poi-indirect', 'unknown', 'poi-unknown', 'poi-competitor'],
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
          'A', '#0F766E',
          'B', '#D97706',
          'C', '#7C3AED',
          '#0F766E',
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
        'text-halo-color': '#073E3C',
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
    setVis('wards-outline', s.layers.wards);
    setVis('wards-selected-outline', Boolean(s.selectedWardCode));
    setVis('population-fill', showPop);
    setVis('potential-fill', showPotential);
    setVis('tourism-fill', showTourism);
    setVis('tourism-landmarks-points', showTourism && Boolean(s.tourismLandmarksData?.features?.length));
    setVis('tourism-landmarks-icons', showTourism && Boolean(s.tourismLandmarksData?.features?.length));
    setVis('roads-line', s.layers.roads && s.enabledRoadClasses.length > 0);
    setVis('pois-clusters', s.layers.pois && showCitywidePlaces);
    setVis('pois-cluster-count', s.layers.pois && showCitywidePlaces);
    setVis('pois-unclustered', s.layers.pois && showCitywidePlaces);
    setVis('pois-icons', s.layers.pois && showCitywidePlaces);
    setVis('companies-clusters', s.layers.companies && showCitywidePlaces);
    setVis('companies-cluster-count', s.layers.companies && showCitywidePlaces);
    setVis('companies-unclustered', s.layers.companies && showCitywidePlaces);
    setVis('companies-icons', s.layers.companies && showCitywidePlaces);
    setVis('competitors-points', s.analysisMode === 'competitors');
    setVis('competitors-icons', s.analysisMode === 'competitors');
    setVis('comparison-sites-circles', s.siteComparisonMode);
    setVis('comparison-sites-labels', s.siteComparisonMode);
    setVis('radius-buffer-fill', s.analysisMode === 'radius' && Boolean(s.radiusBufferData?.features?.length));
    setVis('radius-buffer-outline', s.analysisMode === 'radius' && Boolean(s.radiusBufferData?.features?.length));
    setVis('radius-places-points', showRadiusPlaces && Boolean(s.radiusPlacesData?.features?.length));
    if (map.getLayer('radius-places-points')) {
      map.setPaintProperty('radius-places-points', 'circle-color', s.radiusPlaceGroup === 'competitors' ? (s.competitionLevel === 'indirect' ? '#f97316' : s.competitionLevel === 'unknown' ? '#64748b' : '#e11d48')
        : s.radiusPlaceGroup === 'accommodation' ? '#2563eb' : '#9333ea');
    }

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
    const mapOptions: WeMapOptions = {
      container: containerRef.current,
      style: initialBasemap.style,
      center: [107.5905, 16.4637], // Thành phố Huế
      zoom: containerRef.current.clientWidth < 550 ? 11.9 : 12.3,
      attributionControl: true,
    };
    if (HAS_WEMAP_KEY) {
      mapOptions.accessToken = WEMAP_API_KEY;
    }

    const map = new wemapRuntime.Map(mapOptions);
    mapRef.current = map;

    map.addControl(new wemapRuntime.NavigationControl({ showCompass: false }), 'bottom-right');
    map.addControl(new wemapRuntime.FullscreenControl(), 'bottom-right');
    map.addControl(new wemapRuntime.ScaleControl({ unit: 'metric' }), 'bottom-left');

    // A blocked WeMap style request leaves the canvas empty, including local data.
    const recoverStyle = () => {
      const native = BASEMAP_OPTIONS.find((b) => b.id === currentBasemapRef.current)?.isWeMapNative;
      if (native && !styleReadyRef.current && map === mapRef.current && onChangeBasemap) {
        setUsingBackup(true);
        onChangeBasemap(BACKUP_MAP.id);
      }
    };
    map.on('error', (event: { sourceId?: string }) => {
      if (!event.sourceId) recoverStyle();
    });
    const emitViewport = () => {
      containerRef.current?.classList.toggle('compact-pins', map.getZoom() < 11.5);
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
    map.on('click', (e: WeMapMouseEvent) => {
      const s = latestRef.current;

      const showPopup = (lngLat: WeMapLngLat, html: string) => {
        if (popupRef.current) popupRef.current.remove();
        popupRef.current = new wemapRuntime.Popup({ closeButton: true, maxWidth: '310px' })
          .setLngLat(lngLat)
          .setHTML(html)
          .addTo(map);
      };

      const selectPlace = (
        kind: SelectedMapPlace['kind'],
        p: Record<string, unknown>,
        fallbackCategory?: string,
        geometryCoords?: unknown,
      ) => {
        if (popupRef.current) {
          popupRef.current.remove();
          popupRef.current = null;
        }
        const rawCoords = Array.isArray(geometryCoords) ? geometryCoords : null;
        const geomLon = rawCoords && rawCoords.length >= 2 ? Number(rawCoords[0]) : NaN;
        const geomLat = rawCoords && rawCoords.length >= 2 ? Number(rawCoords[1]) : NaN;
        const parsedLat = Number(p.lat);
        const parsedLon = Number(p.lon);
        const resolvedLat = Number.isFinite(geomLat)
          ? geomLat
          : Number.isFinite(parsedLat)
            ? parsedLat
            : e.lngLat.lat;
        const resolvedLon = Number.isFinite(geomLon)
          ? geomLon
          : Number.isFinite(parsedLon)
            ? parsedLon
            : e.lngLat.lng;
        s.onSelectPlace?.({
          id: String(p.id || p.osm_id || `${kind}-${p.name || 'place'}`),
          kind,
          name: String(p.name || 'Địa điểm chưa có tên'),
          category: p.category ? String(p.category) : undefined,
          categoryLabel: String(p.category_vi || p.category || p.type || fallbackCategory || ''),
          competitionLevel: p.competition_level === 'direct' || p.competition_level === 'indirect' || p.competition_level === 'unknown' ? p.competition_level : undefined,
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
          sourceRef: p.source_ref ? String(p.source_ref) : undefined,
          lat: resolvedLat,
          lon: resolvedLon,
          note: p.note ? String(p.note) : undefined,
        });
      };

      // In an active single-site survey, matching visible radius points take priority over
      // center picking. Other clicks preserve the usual radius-pick behavior.
      if (s.radiusPickActive) {
        const radiusPointLayer = map.getLayer('radius-places-points') ? ['radius-places-points'] : [];
        const radiusHits = radiusPointLayer.length ? map.queryRenderedFeatures(e.point, { layers: radiusPointLayer }) : [];
        if (radiusHits.length && s.radiusPlaceGroup) {
          selectPlace(s.radiusPlaceGroup === 'competitors' ? 'competitor' : 'poi', radiusHits[0].properties, s.radiusPlaceGroup, radiusHits[0].geometry.coordinates);
          return;
        }
        s.onPickRadiusCenter(e.lngLat.lat, e.lngLat.lng);
        return;
      }

      // 1. Check Competitor points
      if ((map.getLayer('competitors-points') || map.getLayer('competitors-icons')) && s.analysisMode === 'competitors') {
        const compLayers = ['competitors-icons', 'competitors-points'].filter((id) => map.getLayer(id));
        const compHits = map.queryRenderedFeatures(e.point, { layers: compLayers });
        if (compHits.length > 0) {
          selectPlace('competitor', compHits[0].properties, 'Đối thủ cạnh tranh', compHits[0].geometry.coordinates);
          return;
        }
      }

      // 1b. Check Hue Key Tourism Landmarks
      if ((map.getLayer('tourism-landmarks-points') || map.getLayer('tourism-landmarks-icons')) && s.analysisMode === 'tourism') {
        const landmarkLayers = ['tourism-landmarks-icons', 'tourism-landmarks-points'].filter((id) => map.getLayer(id));
        const lmHits = map.queryRenderedFeatures(e.point, { layers: landmarkLayers });
        if (lmHits.length > 0) {
          selectPlace('tourism', lmHits[0].properties, 'Điểm du lịch', lmHits[0].geometry.coordinates);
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
          const clusterId = Number(f.properties.cluster_id);
          const coords = Array.isArray(f.geometry.coordinates) ? f.geometry.coordinates : null;
          if (src?.getClusterExpansionZoom && Number.isFinite(clusterId) && coords && coords.length >= 2) {
            src.getClusterExpansionZoom(clusterId, (err: unknown, zoom: number) => {
              if (!err) {
                map.easeTo({ center: [Number(coords[0]), Number(coords[1])], zoom: Math.min(zoom + 0.8, 17) });
              }
            });
          }
          return;
        }
      }

      // 3. Check POI unclustered point
      if (map.getLayer('pois-unclustered') || map.getLayer('pois-icons')) {
        const poiLayers = ['pois-icons', 'pois-unclustered'].filter((id) => map.getLayer(id));
        const pHits = map.queryRenderedFeatures(e.point, { layers: poiLayers });
        if (pHits.length > 0) {
          selectPlace('poi', pHits[0].properties, undefined, pHits[0].geometry.coordinates);
          return;
        }
      }

      // 4. Check Company unclustered point
      if (map.getLayer('companies-unclustered') || map.getLayer('companies-icons')) {
        const companyLayers = ['companies-icons', 'companies-unclustered'].filter((id) => map.getLayer(id));
        const bHits = map.queryRenderedFeatures(e.point, { layers: companyLayers });
        if (bHits.length > 0) {
          selectPlace('company', bHits[0].properties, undefined, bHits[0].geometry.coordinates);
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
          s.onSelectWard(wardCode, e.lngLat.lat, e.lngLat.lng);
          if (p.radar) {
            popupRef.current?.remove();
            return;
          }
          const wardFeat = s.wardsData?.features.find((f) => String(f.properties.ward_code) === wardCode);
          const wp: Record<string, unknown> = wardFeat ? { ...wardFeat.properties } : p;
          const potentialLine =
            p.market_potential_score !== undefined
              ? `<div class="mt-1 px-2 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium">Điểm tiềm năng: ${Number(p.market_potential_score).toFixed(1)}/100 (${escHtml(p.potential_tier)})</div>`
              : '';
          const tourismLine = p.tourism_poi_count == null ? '' :
            `<div class="mt-1 text-teal-900">${Number(p.food_count)} điểm ăn uống · ${Number(p.accommodation_count)} lưu trú · ${Number(p.attraction_count)} tham quan</div>`;
          showPopup(
            e.lngLat,
            `<div class="text-xs space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <span class="font-semibold text-slate-900 text-sm">${escHtml(wp.name)}</span>
                <span class="px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 text-[10px] font-medium border border-teal-200">Mã ${escHtml(wardCode)}</span>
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
    map.on('mousemove', (e: WeMapMouseEvent) => {
      if (latestRef.current.radiusPickActive) {
        const radiusPointLayer = map.getLayer('radius-places-points') ? ['radius-places-points'] : [];
        const radiusHits = radiusPointLayer.length ? map.queryRenderedFeatures(e.point, { layers: radiusPointLayer }) : [];
        map.getCanvas().style.cursor = radiusHits.length ? 'pointer' : 'crosshair';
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
      if (selectedPlaceMarkerRef.current) {
        selectedPlaceMarkerRef.current.remove();
        selectedPlaceMarkerRef.current = null;
      }
      lastSourceDataRef.current.clear();
      map.remove();
      mapRef.current = null;
      styleReadyRef.current = false;
    };
  }, [syncAllLayersAndData, onChangeBasemap]);

  // Dismiss stale popups whenever mode, analytical datasets, filters, or point layer visibility change
  useEffect(() => {
    if (popupRef.current) {
      popupRef.current.remove();
      popupRef.current = null;
    }
  }, [analysisMode, tourismData, potentialData, competitorsData, poisData, companiesData, layers.pois, layers.companies]);

  // Only reframe when the set of displayed Radar locations changes, never
  // when opening a card, scrolling, or panning the map.
  const pinCodes = analysisMode === 'potential' && !selectedWardCode && recommendations?.[0]?.business
    ? recommendations.map(r => r.ward_code).join(',') : '';
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pinCodes || !wardsData) return;
    const codes = new Set(pinCodes.split(','));
    const points = wardsData.features.flatMap((f) => {
      const p = f.properties;
      return codes.has(String(p.ward_code))
        && typeof p.centroid_lon === 'number' && Number.isFinite(p.centroid_lon)
        && typeof p.centroid_lat === 'number' && Number.isFinite(p.centroid_lat)
        ? [{ lon: p.centroid_lon, lat: p.centroid_lat }]
        : [];
    });
    if (!points.length) return;
    const lons = points.map((p) => p.lon);
    const lats = points.map((p) => p.lat);
    const width = containerRef.current?.clientWidth ?? 400;
    const height = containerRef.current?.clientHeight ?? 300;
    const padding = Math.min(90, width / 4, height / 4);
    map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
      { padding, maxZoom: 12.4, duration: 450 });
  }, [pinCodes, wardsData]);

  // The marker number is the position after filtering, not the citywide rank.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || analysisMode !== 'potential' || !recommendations?.length || !wardsData) return;
    const markers = recommendations.map((row, index) => {
      const ward = wardsData.features.find((f) => String(f.properties.ward_code) === String(row.ward_code))?.properties;
      const wardLon = ward?.centroid_lon;
      const wardLat = ward?.centroid_lat;
      if (!ward || typeof wardLon !== 'number' || !Number.isFinite(wardLon) || typeof wardLat !== 'number' || !Number.isFinite(wardLat)) return;
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'area-pin';
      el.setAttribute('aria-label', 'Xem ' + row.ward_name);
      el.setAttribute('aria-pressed', String(row.ward_code === selectedWardCode));
      const number = document.createElement('b');
      number.textContent = String(index + 1);
      const label = document.createElement('span');
      const rowLabel = typeof row.label === 'string' && row.label ? row.label : '';
      const wardShortName = typeof ward.short_name === 'string' ? ward.short_name : '';
      label.textContent = rowLabel || wardShortName || row.ward_name;
      if (rowLabel) el.classList.add('radar-pin');
      el.title = rowLabel ? rowLabel + ' · ' + row.ward_name : row.ward_name;
      el.append(number, label);
      el.addEventListener('click', (event) => {
        event.stopPropagation();
        selectRef.current?.(row.ward_code);
      });
      return new wemapRuntime.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([wardLon, wardLat]).addTo(map);
    });
    return () => markers.forEach((m) => m?.remove());
  }, [analysisMode, recommendations, wardsData, selectedWardCode]);

  // Switch basemap style
  useEffect(() => {
    const map = mapRef.current;
    if (!map || currentBasemapRef.current === basemapId) return;
    const opt = BASEMAP_OPTIONS.find((b) => b.id === basemapId);
    if (!opt) return;
    if (basemapId !== BACKUP_MAP.id) setUsingBackup(false);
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
    radiusPlaceGroup,
    competitionLevel,
    radiusPlacesData,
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
    const point = analysisMode === 'radius' ? radiusCenter : sitePoint;
    if (point) {
      radiusMarkerRef.current = new wemapRuntime.Marker({ color: '#D97706' })
        .setLngLat([point.lon, point.lat])
        .addTo(map);
    }
  }, [analysisMode, radiusCenter, sitePoint]);

  // Highlight marker for selected non-survey place (e.g. from search or competitor list)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (selectedPlaceMarkerRef.current) {
      selectedPlaceMarkerRef.current.remove();
      selectedPlaceMarkerRef.current = null;
    }
    if (
      selectedPlace
      && !selectedPlace.id.startsWith('survey-')
      && Number.isFinite(selectedPlace.lat)
      && Number.isFinite(selectedPlace.lon)
    ) {
      selectedPlaceMarkerRef.current = new wemapRuntime.Marker({ color: '#0F766E' })
        .setLngLat([selectedPlace.lon, selectedPlace.lat])
        .addTo(map);
    }
    return () => {
      if (selectedPlaceMarkerRef.current) {
        selectedPlaceMarkerRef.current.remove();
        selectedPlaceMarkerRef.current = null;
      }
    };
  }, [selectedPlace]);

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
    <div className="relative flex-1 min-h-0 min-w-0 bg-slate-100 overflow-hidden">
      <div ref={containerRef} className="w-full h-full" />

      {usingBackup && !hideLegend && !effectiveRadiusPickActive && (
        <div role="status" className="absolute left-3 top-3 rounded-md bg-white/95 px-2 py-1 text-[10px] text-slate-600 shadow-sm">
          Đang dùng nền Esri thay WeMap
        </div>
      )}
      {/* Radius and comparison mode prompt */}
      {effectiveRadiusPickActive && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 bg-amber-50/95 border border-amber-300 text-amber-900 text-xs font-medium px-3 py-1.5 rounded-xl shadow-sm flex items-center gap-2 z-10 pointer-events-none max-w-[90%]">
          <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
          <span className="truncate">
            {siteComparisonMode
              ? `So sánh: bấm bản đồ để thêm điểm (${comparisonSites.features.length}/3)`
              : radiusPlaceGroup && radiusPlacesData?.features.length
                ? 'Bấm chấm màu để xem địa điểm'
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
            travelMode={travelMode}
            radar={Boolean(potentialData?.features[0]?.properties.radar)}
            hasPotentialData={Boolean(potentialData?.features?.length)}
            hasTourismData={Boolean(tourismData?.features?.length)}
            enabledRoadClasses={enabledRoadClasses}
            radiusPlaceGroup={analysisMode === 'radius' && !siteComparisonMode ? radiusPlaceGroup : null}
            competitionLevel={competitionLevel}
          />
        </div>
      )}
    </div>
  );
};
