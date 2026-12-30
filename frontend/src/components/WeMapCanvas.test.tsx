import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WeMapCanvas } from './WeMapCanvas';
import type { GeoJSONFeatureCollection, LayerVisibility } from '../types/gis';

const mapState = vi.hoisted(() => ({
  layerIds: [] as string[],
  handlers: {} as Record<string, (event: any) => void>,
  hits: [] as any[],
  layoutVisibility: {} as Record<string, string>,
}));

vi.mock('wemap-gl-js', () => {
  class MockMap {
    private sources = new Map<string, { setData: () => void }>();
    private layers = new Map<string, { id: string }>();

    constructor() {}

    addControl() {}
    on(event: string, handler: (event: any) => void) {
      mapState.handlers[event] = handler;
    }
    once() {}
    isStyleLoaded() {
      return true;
    }
    getBounds() {
      return {
        getWest: () => 107.3,
        getSouth: () => 16.2,
        getEast: () => 107.9,
        getNorth: () => 16.8,
      };
    }
    getZoom() {
      return 10.6;
    }
    addSource(id: string) {
      this.sources.set(id, { setData: () => undefined });
    }
    getSource(id: string) {
      return this.sources.get(id);
    }
    addLayer(layer: { id: string }) {
      this.layers.set(layer.id, layer);
      mapState.layerIds.push(layer.id);
    }
    getLayer(id: string) {
      return this.layers.get(id);
    }
    setLayoutProperty(layerId: string, name: string, value: string) {
      if (name === 'visibility') mapState.layoutVisibility[layerId] = value;
    }
    setPaintProperty() {}
    setFilter() {}
    queryRenderedFeatures() {
      return mapState.hits;
    }
    getCanvas() {
      return { style: { cursor: '' } } as HTMLCanvasElement;
    }
    remove() {}
  }

  class MockControl {}

  return {
    default: {
      Map: MockMap,
      NavigationControl: MockControl,
      FullscreenControl: MockControl,
      ScaleControl: MockControl,
      Marker: MockControl,
      Popup: MockControl,
    },
  };
});

vi.mock('wemap-gl-js/dist/wemap-gl.css', () => ({}));

describe('WeMapCanvas style initialization', () => {
  beforeEach(() => {
    mapState.layerIds = [];
    mapState.handlers = {};
    mapState.hits = [];
    mapState.layoutVisibility = {};
  });

  it('adds data layers when the map style is already loaded before style.load fires', () => {
    const emptyCollection: GeoJSONFeatureCollection = { type: 'FeatureCollection', features: [] };
    const layers: LayerVisibility = {
      province: true,
      wards: true,
      roads: false,
      pois: true,
      population: true,
      companies: true,
    };

    render(
      <WeMapCanvas
        basemapId="esri-light-gray"
        layers={layers}
        layerOpacity={{ wards: 0.22, population: 0.72, roads: 0.85 }}
        populationMetric="density"
        enabledRoadClasses={[]}
        analysisMode="explore"
        provinceData={emptyCollection}
        wardsData={emptyCollection}
        roadsData={null}
        poisData={null}
        companiesData={null}
        competitorsData={null}
        potentialData={null}
        radiusBufferData={null}
        comparisonSites={emptyCollection}
        siteComparisonMode={false}
        radiusCenter={null}
        selectedWardCode=""
        onSelectWard={vi.fn()}
        onPickRadiusCenter={vi.fn()}
        onViewportChange={vi.fn()}
        flyToTarget={null}
        resetExtentSignal={0}
      />,
    );

    expect(mapState.layerIds).toContain('population-fill');
    expect(mapState.layerIds).toContain('wards-outline');
    expect(mapState.layerIds).toContain('pois-clusters');
  });

  it('selects a survey marker before radius picking and still picks center on empty clicks', () => {
    const emptyCollection: GeoJSONFeatureCollection = { type: 'FeatureCollection', features: [] };
    const onPickRadiusCenter = vi.fn();
    const onSelectPlace = vi.fn();
    render(
      <WeMapCanvas
        basemapId="esri-light-gray"
        layers={{ province: true, wards: true, roads: false, pois: true, population: true, companies: true }}
        layerOpacity={{ wards: 0.22, population: 0.72, roads: 0.85 }}
        populationMetric="density"
        enabledRoadClasses={[]}
        analysisMode="radius"
        provinceData={emptyCollection}
        wardsData={emptyCollection}
        roadsData={null}
        poisData={null}
        companiesData={null}
        competitorsData={null}
        potentialData={null}
        radiusBufferData={null}
        radiusPlaceGroup="accommodation"
        radiusPlacesData={emptyCollection}
        comparisonSites={emptyCollection}
        siteComparisonMode={false}
        radiusPickActive
        radiusCenter={null}
        selectedWardCode=""
        onSelectWard={vi.fn()}
        onSelectPlace={onSelectPlace}
        onPickRadiusCenter={onPickRadiusCenter}
        onViewportChange={vi.fn()}
        flyToTarget={null}
        resetExtentSignal={0}
      />,
    );

    const click = mapState.handlers.click!;
    expect(click).toBeTypeOf('function');
    mapState.hits = [{
      layer: { id: 'radius-places-points' },
      properties: { id: 'stay-1', name: 'Test stay', category: 'accommodation' },
      geometry: { type: 'Point', coordinates: [107.6, 16.45] },
    }];
    click({ lngLat: { lng: 107.6, lat: 16.45 }, point: { x: 12, y: 16 } });
    expect(onSelectPlace).toHaveBeenCalledWith(expect.objectContaining({ id: 'stay-1', kind: 'poi', name: 'Test stay' }));
    expect(onPickRadiusCenter).not.toHaveBeenCalled();

    mapState.hits = [];
    click({ lngLat: { lng: 107.7, lat: 16.5 }, point: { x: 22, y: 26 } });
    expect(onPickRadiusCenter).toHaveBeenCalledWith(16.5, 107.7);
    expect(mapState.layoutVisibility['pois-clusters']).toBe('none');
    expect(mapState.layoutVisibility['companies-clusters']).toBe('none');
  });
});
