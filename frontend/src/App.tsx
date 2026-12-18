import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Header } from './components/Header';
import { LeftSidebar } from './components/LeftSidebar';
import { RightAnalytics } from './components/RightAnalytics';
import { WeMapCanvas } from './components/WeMapCanvas';
import { api } from './services/api';
import type {
  AnalysisMode,
  FilterOptions,
  GeoJSONFeatureCollection,
  LayerVisibility,
  PopulationMetric,
  SearchResultItem,
} from './types/gis';
import { BASEMAP_OPTIONS, ROAD_CLASSES } from './utils/wemapStyles';

export function App() {
  const [leftOpen, setLeftOpen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : true));
  const [rightOpen, setRightOpen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1180 : true));
  const [rightTab, setRightTab] = useState<'stats' | 'analysis' | 'rankings'>('stats');
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>('explore');
  const [basemapId, setBasemapId] = useState(BASEMAP_OPTIONS[0].id);

  // 6 mandatory layers toggle state
  const [layers, setLayers] = useState<LayerVisibility>({
    province: true,
    wards: true,
    roads: false,
    pois: true,
    population: true,
    companies: true,
  });

  const [layerOpacity, setLayerOpacity] = useState({
    wards: 0.22,
    population: 0.58,
    roads: 0.85,
  });

  const [populationMetric, setPopulationMetric] = useState<PopulationMetric>('density');
  const [enabledRoadClasses, setEnabledRoadClasses] = useState<string[]>(
    ROAD_CLASSES.map((r) => r.key)
  );

  // Filters
  const [filterOptions, setFilterOptions] = useState<FilterOptions | null>(null);
  const [selectedWardCode, setSelectedWardCode] = useState('');
  const [selectedPoiCategories, setSelectedPoiCategories] = useState<string[]>([]);
  const [selectedIndustry, setSelectedIndustry] = useState('');

  // Core GeoJSON datasets
  const [provinceData, setProvinceData] = useState<GeoJSONFeatureCollection | null>(null);
  const [wardsData, setWardsData] = useState<GeoJSONFeatureCollection | null>(null);
  const [roadsData, setRoadsData] = useState<GeoJSONFeatureCollection | null>(null);
  const [poisData, setPoisData] = useState<GeoJSONFeatureCollection | null>(null);
  const [companiesData, setCompaniesData] = useState<GeoJSONFeatureCollection | null>(null);

  // Statistics & Rankings
  const [provinceStats, setProvinceStats] = useState<any>(null);
  const [wardStats, setWardStats] = useState<any>(null);
  const [populationList, setPopulationList] = useState<any[]>([]);
  const [businessConcentration, setBusinessConcentration] = useState<any>(null);
  const [dataQuality, setDataQuality] = useState<any>(null);

  // Market Analysis state
  const [businessType, setBusinessType] = useState('cafe');
  const [competitorData, setCompetitorData] = useState<any>(null);
  const [radiusM, setRadiusM] = useState(1000);
  const [radiusCenter, setRadiusCenter] = useState<{ lat: number; lon: number } | null>(null);
  const [radiusResult, setRadiusResult] = useState<any>(null);
  const [radiusLoading, setRadiusLoading] = useState(false);

  const [potentialWeights, setPotentialWeights] = useState({
    w_pop_density: 30,
    w_poi_density: 25,
    w_low_competition: 20,
    w_road_access: 15,
    w_business_activity: 10,
  });
  const [potentialResult, setPotentialResult] = useState<any>(null);

  // Map navigation state
  const [flyToTarget, setFlyToTarget] = useState<{ lon: number; lat: number; zoom?: number; ts: number } | null>(null);
  const [resetExtentSignal, setResetExtentSignal] = useState(0);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const viewportRef = useRef<{ bbox: string; zoom: number }>({
    bbox: '107.0,16.0,108.2,16.75',
    zoom: 10.2,
  });

  // 1. Initial load of core layers & analytics
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [prov, wards, filters, stats, pop, conc, dq] = await Promise.all([
          api.getProvince(),
          api.getWards(),
          api.getFilterOptions(),
          api.getStatistics(),
          api.getPopulation(),
          api.getBusinessConcentration(),
          api.getDataQuality(),
        ]);
        if (!active) return;
        setProvinceData(prov);
        setWardsData(wards);
        setFilterOptions(filters);
        setProvinceStats(stats);
        setPopulationList(pop.items || []);
        setBusinessConcentration(conc);
        setDataQuality(dq);
      } catch (err: any) {
        if (active) setErrorBanner(`Không thể kết nối Backend API: ${err?.message || err}`);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // 2. Fetch filtered POIs
  useEffect(() => {
    let active = true;
    api
      .getPois({
        ward_code: selectedWardCode || undefined,
        category: selectedPoiCategories.length ? selectedPoiCategories.join(',') : undefined,
        page_size: 10000,
      })
      .then((res) => {
        if (active) setPoisData(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedWardCode, selectedPoiCategories]);

  // 3. Fetch filtered Companies
  useEffect(() => {
    let active = true;
    api
      .getCompanies({
        ward_code: selectedWardCode || undefined,
        industry: selectedIndustry || undefined,
        page_size: 10000,
      })
      .then((res) => {
        if (active) setCompaniesData(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedWardCode, selectedIndustry]);

  // 4. Fetch viewport-scoped Roads when road layer is enabled
  const fetchRoadsForViewport = useCallback(
    async (bbox: string, zoom: number) => {
      if (!layers.roads || enabledRoadClasses.length === 0) return;
      try {
        const res = await api.getRoads({
          bbox,
          zoom,
          road_class: enabledRoadClasses.join(','),
          page_size: 6000,
        });
        setRoadsData(res);
      } catch {
        // ignore transient viewport cancellations
      }
    },
    [layers.roads, enabledRoadClasses]
  );

  useEffect(() => {
    if (layers.roads) {
      fetchRoadsForViewport(viewportRef.current.bbox, viewportRef.current.zoom);
    }
  }, [layers.roads, enabledRoadClasses, fetchRoadsForViewport]);

  const handleViewportChange = useCallback(
    (bbox: string, zoom: number) => {
      viewportRef.current = { bbox, zoom };
      if (layers.roads) {
        fetchRoadsForViewport(bbox, zoom);
      }
    },
    [layers.roads, fetchRoadsForViewport]
  );

  // 5. Fetch ward-specific statistics when a ward is selected
  useEffect(() => {
    if (!selectedWardCode) {
      setWardStats(null);
      return;
    }
    let active = true;
    api
      .getWardStatistics(selectedWardCode)
      .then((res) => {
        if (active) setWardStats(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedWardCode]);

  // 6. Competitor analysis
  useEffect(() => {
    let active = true;
    api
      .getCompetitors(businessType, selectedWardCode || undefined)
      .then((res) => {
        if (active) setCompetitorData(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [businessType, selectedWardCode]);

  // 7. Radius analysis when center or radius changes
  useEffect(() => {
    if (!radiusCenter) return;
    let active = true;
    setRadiusLoading(true);
    api
      .getRadiusAnalysis(radiusCenter.lat, radiusCenter.lon, radiusM, businessType)
      .then((res) => {
        if (active) setRadiusResult(res);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setRadiusLoading(false);
      });
    return () => {
      active = false;
    };
  }, [radiusCenter, radiusM, businessType]);

  // 8. Market Potential Score when weights or businessType changes
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      api
        .getMarketPotential({ business_type: businessType, ...potentialWeights })
        .then((res) => {
          if (active) setPotentialResult(res);
        })
        .catch(() => {});
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [businessType, potentialWeights]);

  // UI Handlers
  const handleToggleLayer = (key: keyof LayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleChangeOpacity = (key: 'wards' | 'population' | 'roads', val: number) => {
    setLayerOpacity((prev) => ({ ...prev, [key]: val }));
  };

  const handleToggleRoadClass = (cls: string) => {
    setEnabledRoadClasses((prev) =>
      prev.includes(cls) ? prev.filter((c) => c !== cls) : [...prev, cls]
    );
  };

  const handleTogglePoiCategory = (cat: string) => {
    setSelectedPoiCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const handleResetFilters = () => {
    setSelectedWardCode('');
    setSelectedPoiCategories([]);
    setSelectedIndustry('');
    setRadiusCenter(null);
    setRadiusResult(null);
    setAnalysisMode('explore');
  };

  const handleChangeMode = (mode: AnalysisMode) => {
    setAnalysisMode(mode);
    if (mode !== 'explore') {
      setRightOpen(true);
      setRightTab('analysis');
    }
  };

  const handleSelectSearchResult = (item: SearchResultItem) => {
    setFlyToTarget({ lon: item.lon, lat: item.lat, zoom: item.type === 'ward' ? 12.5 : 15.5, ts: Date.now() });
    if (item.ward_code) {
      setSelectedWardCode(item.ward_code);
    }
  };

  const handleSelectWard = (wardCode: string, lon?: number, lat?: number) => {
    setSelectedWardCode(wardCode);
    if (lon !== undefined && lat !== undefined) {
      setFlyToTarget({ lon, lat, zoom: 12.4, ts: Date.now() });
    } else if (wardsData) {
      const f = wardsData.features.find((x) => String(x.properties.ward_code) === wardCode);
      if (f) {
        setFlyToTarget({
          lon: Number(f.properties.centroid_lon),
          lat: Number(f.properties.centroid_lat),
          zoom: 12.4,
          ts: Date.now(),
        });
      }
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-slate-50">
      <Header
        analysisMode={analysisMode}
        onChangeMode={handleChangeMode}
        basemapId={basemapId}
        onChangeBasemap={setBasemapId}
        onSelectSearchResult={handleSelectSearchResult}
        leftOpen={leftOpen}
        onToggleLeft={() => setLeftOpen((v) => !v)}
        rightOpen={rightOpen}
        onToggleRight={() => setRightOpen((v) => !v)}
        onResetExtent={() => setResetExtentSignal((n) => n + 1)}
      />

      {errorBanner && (
        <div className="bg-rose-600 text-white text-xs px-4 py-1.5 flex items-center justify-between">
          <span>{errorBanner}</span>
          <button onClick={() => setErrorBanner(null)} className="underline ml-3">
            Đóng
          </button>
        </div>
      )}

      <div className="flex-1 flex min-h-0 overflow-hidden">
        {leftOpen && (
          <LeftSidebar
            layers={layers}
            onToggleLayer={handleToggleLayer}
            layerOpacity={layerOpacity}
            onChangeOpacity={handleChangeOpacity}
            populationMetric={populationMetric}
            onChangePopulationMetric={setPopulationMetric}
            enabledRoadClasses={enabledRoadClasses}
            onToggleRoadClass={handleToggleRoadClass}
            filterOptions={filterOptions}
            selectedWardCode={selectedWardCode}
            onSelectWardCode={(code) => {
              if (!code) setSelectedWardCode('');
              else handleSelectWard(code);
            }}
            selectedPoiCategories={selectedPoiCategories}
            onTogglePoiCategory={handleTogglePoiCategory}
            selectedIndustry={selectedIndustry}
            onSelectIndustry={setSelectedIndustry}
            onResetFilters={handleResetFilters}
            counts={{
              wards: provinceStats?.kpis?.ward_count || 40,
              roads: provinceStats?.kpis?.total_roads || 0,
              pois: poisData?.meta?.total ?? provinceStats?.kpis?.total_pois ?? 0,
              companies: companiesData?.meta?.total ?? provinceStats?.kpis?.total_companies ?? 0,
            }}
          />
        )}

        <WeMapCanvas
          basemapId={basemapId}
          layers={layers}
          layerOpacity={layerOpacity}
          populationMetric={populationMetric}
          enabledRoadClasses={enabledRoadClasses}
          analysisMode={analysisMode}
          provinceData={provinceData}
          wardsData={wardsData}
          roadsData={roadsData}
          poisData={poisData}
          companiesData={companiesData}
          competitorsData={competitorData?.geojson || null}
          potentialData={potentialResult?.geojson || null}
          radiusBufferData={radiusResult?.buffer_geojson || null}
          radiusCenter={radiusCenter}
          selectedWardCode={selectedWardCode}
          onSelectWard={(code) => setSelectedWardCode(code)}
          onPickRadiusCenter={(lat, lon) => setRadiusCenter({ lat, lon })}
          onViewportChange={handleViewportChange}
          flyToTarget={flyToTarget}
          resetExtentSignal={resetExtentSignal}
        />

        {rightOpen && (
          <RightAnalytics
            activeTab={rightTab}
            onChangeTab={setRightTab}
            analysisMode={analysisMode}
            onChangeAnalysisMode={handleChangeMode}
            provinceStats={provinceStats}
            wardStats={wardStats}
            selectedWardCode={selectedWardCode}
            onClearSelectedWard={() => setSelectedWardCode('')}
            onSelectWardFromTable={handleSelectWard}
            businessType={businessType}
            onChangeBusinessType={setBusinessType}
            competitorData={competitorData}
            radiusM={radiusM}
            onChangeRadiusM={setRadiusM}
            radiusResult={radiusResult}
            radiusLoading={radiusLoading}
            potentialWeights={potentialWeights}
            onChangePotentialWeight={(k, v) =>
              setPotentialWeights((prev) => ({ ...prev, [k]: v }))
            }
            potentialResult={potentialResult}
            populationList={populationList}
            businessConcentration={businessConcentration}
            dataQuality={dataQuality}
          />
        )}
      </div>
    </div>
  );
}

export default App;
