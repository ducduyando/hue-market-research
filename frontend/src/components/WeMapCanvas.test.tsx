import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WeMapCanvas } from './WeMapCanvas';
import type { GeoJSONFeatureCollection, LayerVisibility } from '../types/gis';

const mapState = vi.hoisted(() => ({ layerIds: [] as string[] }));

vi.mock('wemap-gl-js', () => {
  class MockMap {
    private sources = new Map<string, { setData: () => void }>();
    private layers = new Map<string, { id: string }>();

    constructor() {}

    addControl() {}
    on() {}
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
    setLayoutProperty() {}
    setPaintProperty() {}
    setFilter() {}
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
});
