import type { RoadClassConfig } from '../types/gis';

export const WEMAP_API_KEY = (import.meta.env.VITE_WEMAP_API_KEY || '').trim();
export const HAS_WEMAP_KEY = WEMAP_API_KEY.length > 0;

export interface BasemapOption {
  id: string;
  label: string;
  isWeMapNative: boolean;
  style: string | Record<string, unknown>;
}

function makeRasterStyle(id: string, tiles: string[], attribution: string, maxzoom = 19) {
  return {
    version: 8,
    name: id,
    glyphs: `${window.location.origin}/fonts/{fontstack}/{range}.pbf`,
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
        maxzoom: Math.max(22, maxzoom),
      },
    ],
  };
}

export const BACKUP_MAP: BasemapOption = {
  id: 'esri-street',
  label: 'Bản đồ Đường phố',
  isWeMapNative: false,
  style: makeRasterStyle(
    'esri-street',
    ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'],
    'Tiles © Esri | Rendered via WeMap GL JS'
  ),
};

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
      BACKUP_MAP,
      {
        id: 'satellite',
        label: 'Ảnh vệ tinh',
        isWeMapNative: false,
        style: makeRasterStyle(
          'satellite',
          ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
          'Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community',
          23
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
          'Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community | Rendered via WeMap GL JS',
          23
        ),
      },
      BACKUP_MAP,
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
          'Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community | Rendered via WeMap GL JS',
          23
        ),
      },
    ];

export const ROAD_CLASSES: RoadClassConfig[] = [
  { key: 'expressway', label: 'Đường cao tốc', color: '#DC2626', width: 3.6 },
  { key: 'national', label: 'Quốc lộ', color: '#EA580C', width: 2.9 },
  { key: 'provincial', label: 'Tỉnh lộ', color: '#D97706', width: 2.3 },
  { key: 'main', label: 'Đường chính', color: '#0F766E', width: 1.9 },
  { key: 'residential', label: 'Đường dân sinh', color: '#64748B', width: 1.25 },
  { key: 'internal', label: 'Đường nội bộ', color: '#94A3B8', width: 0.9 },
  { key: 'alley', label: 'Ngõ, ngách / Kiệt', color: '#CBD5E1', width: 0.75 },
];

export const POI_CATEGORY_COLORS: Record<string, { label: string; color: string; short: string }> = {
  food_beverage: { label: 'Nhà hàng, quán ăn, cà phê', color: '#EA580C', short: 'F&B' },
  retail_market: { label: 'Siêu thị, chợ, tiện lợi', color: '#059669', short: 'Bán lẻ' },
  shopping_mall: { label: 'Trung tâm thương mại', color: '#DB2777', short: 'TTTM' },
  education: { label: 'Trường học, đại học', color: '#0284C7', short: 'Giáo dục' },
  healthcare: { label: 'Bệnh viện, nhà thuốc', color: '#DC2626', short: 'Y tế' },
  finance: { label: 'Ngân hàng, ATM', color: '#0D9488', short: 'Tài chính' },
  accommodation: { label: 'Khách sạn, lưu trú', color: '#7C3AED', short: 'Lưu trú' },
  tourism_leisure: { label: 'Du lịch, vui chơi', color: '#D97706', short: 'Du lịch' },
  government: { label: 'Cơ quan hành chính', color: '#115E59', short: 'Hành chính' },
  industrial: { label: 'Khu công nghiệp', color: '#475569', short: 'KCN' },
  other: { label: 'Dịch vụ & bán lẻ khác', color: '#64748B', short: 'Khác' },
};

export const CHOROPLETH_DENSITY_STOPS: Array<[number, string]> = [
  [0, '#E6F4F1'],
  [100, '#BFE4DC'],
  [500, '#8AD0C2'],
  [1500, '#4FB5A5'],
  [4000, '#1D9484'],
  [9000, '#07685E'],
  [13000, '#05443E'],
];

export const CHOROPLETH_POPULATION_STOPS: Array<[number, string]> = [
  [0, '#F0FDFA'],
  [15000, '#CCFBF1'],
  [28000, '#5EEAD4'],
  [45000, '#14B8A6'],
  [70000, '#0F766E'],
  [100000, '#134E4A'],
];

export const CHOROPLETH_POTENTIAL_STOPS: Array<[number, string]> = [
  [0, '#fff3c5'],
  [35, '#facb78'],
  [50, '#93e2c8'],
  [65, '#39bba9'],
  [78, '#047469'],
];

export const CHOROPLETH_TOURISM_STOPS: Array<[number, string]> = [
  [0, '#FFF7ED'],
  [20, '#FED7AA'],
  [40, '#FDBA74'],
  [60, '#FB923C'],
  [78, '#EA580C'],
  [90, '#B91C1C'],
];
