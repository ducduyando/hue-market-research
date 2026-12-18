import type { RoadClassConfig } from '../types/gis';

export const WEMAP_API_KEY = (import.meta.env.VITE_WEMAP_API_KEY || '').trim();
export const HAS_WEMAP_KEY = WEMAP_API_KEY.length > 0;

export interface BasemapOption {
  id: string;
  label: string;
  isWeMapNative: boolean;
  style: string | Record<string, any>;
}

function makeRasterStyle(id: string, tiles: string[], attribution: string, maxzoom = 19) {
  return {
    version: 8,
    name: id,
    glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
    sources: {
      basemap: {
        type: 'raster',
        tiles,
        tileSize: 256,
        maxzoom,
        attribution,
      },
    },
    layers: [
      {
        id: 'basemap-layer',
        type: 'raster',
        source: 'basemap',
        minzoom: 0,
        maxzoom: 22,
      },
    ],
  };
}

export const BASEMAP_OPTIONS: BasemapOption[] = HAS_WEMAP_KEY
  ? [
      {
        id: 'wemap-bright',
        label: 'WeMap Bright',
        isWeMapNative: true,
        style: 'wemap://osm-bright/style.json',
      },
      {
        id: 'wemap-carto',
        label: 'WeMap Carto',
        isWeMapNative: true,
        style: 'wemap://carto/style.json',
      },
      {
        id: 'wemap-night',
        label: 'WeMap Tối',
        isWeMapNative: true,
        style: 'wemap://tomtom-night/style.json',
      },
      {
        id: 'satellite',
        label: 'Ảnh vệ tinh',
        isWeMapNative: false,
        style: makeRasterStyle(
          'satellite',
          ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
          'Tiles © Esri'
        ),
      },
    ]
  : [
      {
        id: 'esri-light-gray',
        label: 'Bản đồ Sáng (GIS)',
        isWeMapNative: false,
        style: makeRasterStyle(
          'esri-light-gray',
          ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
          'Tiles © Esri | Rendered via WeMap GL JS'
        ),
      },
      {
        id: 'esri-street',
        label: 'Bản đồ Đường phố',
        isWeMapNative: false,
        style: makeRasterStyle(
          'esri-street',
          ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'],
          'Tiles © Esri | Rendered via WeMap GL JS'
        ),
      },
      {
        id: 'osm-standard',
        label: 'OSM Chi tiết',
        isWeMapNative: false,
        style: makeRasterStyle(
          'osm-standard',
          ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
          '© OpenStreetMap contributors | Rendered via WeMap GL JS'
        ),
      },
      {
        id: 'satellite',
        label: 'Ảnh vệ tinh',
        isWeMapNative: false,
        style: makeRasterStyle(
          'satellite',
          ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
          'Tiles © Esri | Rendered via WeMap GL JS'
        ),
      },
    ];

export const ROAD_CLASSES: RoadClassConfig[] = [
  { key: 'expressway', label: 'Đường cao tốc', color: '#DC2626', width: 3.6 },
  { key: 'national', label: 'Quốc lộ', color: '#EA580C', width: 2.9 },
  { key: 'provincial', label: 'Tỉnh lộ', color: '#D97706', width: 2.3 },
  { key: 'main', label: 'Đường chính', color: '#2563EB', width: 1.9 },
  { key: 'residential', label: 'Đường dân sinh', color: '#64748B', width: 1.25 },
  { key: 'internal', label: 'Đường nội bộ', color: '#94A3B8', width: 0.9 },
  { key: 'alley', label: 'Ngõ, ngách / Kiệt', color: '#CBD5E1', width: 0.75 },
];

export const POI_CATEGORY_COLORS: Record<string, { label: string; color: string; short: string }> = {
  food_beverage: { label: 'Nhà hàng, quán ăn, cà phê', color: '#EA580C', short: 'F&B' },
  retail_market: { label: 'Siêu thị, chợ, tiện lợi', color: '#16A34A', short: 'Bán lẻ' },
  shopping_mall: { label: 'Trung tâm thương mại', color: '#DB2777', short: 'TTTM' },
  education: { label: 'Trường học, đại học', color: '#2563EB', short: 'Giáo dục' },
  healthcare: { label: 'Bệnh viện, nhà thuốc', color: '#DC2626', short: 'Y tế' },
  finance: { label: 'Ngân hàng, ATM', color: '#0D9488', short: 'Tài chính' },
  accommodation: { label: 'Khách sạn, lưu trú', color: '#7C3AED', short: 'Lưu trú' },
  tourism_leisure: { label: 'Du lịch, vui chơi', color: '#D97706', short: 'Du lịch' },
  government: { label: 'Cơ quan hành chính', color: '#1E3A8A', short: 'Hành chính' },
  industrial: { label: 'Khu công nghiệp', color: '#475569', short: 'KCN' },
  other: { label: 'Dịch vụ & bán lẻ khác', color: '#64748B', short: 'Khác' },
};

export const CHOROPLETH_DENSITY_STOPS: Array<[number, string]> = [
  [0, '#E0F2FE'],
  [100, '#BAE6FD'],
  [500, '#7DD3FC'],
  [1500, '#38BDF8'],
  [4000, '#0284C7'],
  [9000, '#1D4ED8'],
  [13000, '#1E3A8A'],
];

export const CHOROPLETH_POPULATION_STOPS: Array<[number, string]> = [
  [0, '#EFF6FF'],
  [15000, '#BFDBFE'],
  [28000, '#60A5FA'],
  [45000, '#2563EB'],
  [70000, '#1D4ED8'],
  [100000, '#1E3A8A'],
];

export const CHOROPLETH_POTENTIAL_STOPS: Array<[number, string]> = [
  [0, '#FEF3C7'],
  [35, '#FDE68A'],
  [50, '#6EE7B7'],
  [65, '#10B981'],
  [78, '#047857'],
];
